/**
 * Free proxies for the VPN Browser.
 *
 * Public proxy lists are downloaded, checked on this phone (only a few in a
 * hundred work) and handed to the native VpnProxy module, which sends the
 * browser's connections through them and moves on when one dies. While it is
 * active pages never fall back to the normal connection.
 *
 * The native part exists twice with the same functions and events: Android's
 * is android/.../vpn/VpnProxyModule.kt, the iPhone's (iOS 17 and newer) is the
 * Expo module in modules/connect-vpn-proxy.
 */
import { useSyncExternalStore } from 'react';
import { DeviceEventEmitter, NativeModules, Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { COUNTRY_NAMES } from '../data/countryNames';

export type VpnServer = {
  /** "http://host:port" or "socks5://host:port". */
  key: string;
  /** Address websites see. */
  ip: string;
  /** Two-letter country the traffic comes out in. */
  country: string;
  ms: number;
};

export type VpnLocation = { code: string; name: string; servers: number };

export type VpnStatus = 'unsupported' | 'off' | 'finding' | 'on' | 'failed';

export type VpnState = {
  status: VpnStatus;
  /** WebViews go through the proxy (also while looking for a new server). */
  active: boolean;
  /** Being turned off; WebViews are not on the normal connection yet. */
  stopping: boolean;
  server: VpnServer | null;
  checked: number;
  total: number;
  /** Chosen country code, or null for the fastest anywhere. */
  location: string | null;
  locations: VpnLocation[];
};

type Candidate = { key: string; country: string; name: string; timeout: number };

type VpnEvent =
  | ({ type: 'found'; runId: number } & VpnServer)
  | { type: 'progress'; runId: number; checked: number }
  | { type: 'switched'; key: string; remaining: number }
  | { type: 'dropped'; key: string; remaining: number }
  | { type: 'exhausted' };

type VpnNative = {
  isSupported: () => Promise<boolean>;
  findServers: (
    runId: number,
    keys: string[],
    options: { want: number; country: string | null; avoid: string | null },
  ) => Promise<number>;
  cancelFind: () => void;
  start: (keys: string[]) => Promise<null>;
  addServers: (keys: string[]) => void;
  nextServer: () => Promise<string | null>;
  stop: () => Promise<null>;
};

const LIST_URLS = {
  proxyScrape:
    'https://api.proxyscrape.com/v4/free-proxy-list/get?request=display_proxies&proxy_format=protocolipport&format=json&protocol=http,socks5&limit=1000',
  monosans: 'https://raw.githubusercontent.com/monosans/proxy-list/main/proxies.json',
};
const TRACE_URL = 'https://www.cloudflare.com/cdn-cgi/trace';

const ENABLED_KEY = '@vpn_browser_enabled';
const LOCATION_KEY = '@vpn_browser_location';
const GOOD_KEY = '@vpn_browser_good_servers';

const LIST_TIMEOUT_MS = 15000;
const LIST_MAX_AGE_MS = 10 * 60 * 1000;
const GOOD_MAX_AGE_MS = 24 * 60 * 60 * 1000;
const GOOD_LIMIT = 25;
/** Servers kept ready, so a dead one is replaced without waiting. */
const POOL_SIZE = 6;
const POOL_LOW = 2;
const RECONNECT_GAP_MS = 5000;
/** Time for the closed page to be gone before WebViews go direct again. */
const RELEASE_DELAY_MS = 250;

/** Missing in Expo Go and in iPhone builds made before the module. */
function loadIosNative(): VpnNative | undefined {
  if (Platform.OS !== 'ios') return undefined;
  try {
    const { requireOptionalNativeModule } = require('expo-modules-core');
    const module = requireOptionalNativeModule('ConnectVpnProxy');
    if (!module) return undefined;
    module.addListener('onVpnProxyEvent', onVpnEvent);
    return module;
  } catch {
    return undefined;
  }
}

const native: VpnNative | undefined = NativeModules.VpnProxy ?? loadIosNative();

let state: VpnState = {
  status: native ? 'off' : 'unsupported',
  active: false,
  stopping: false,
  server: null,
  checked: 0,
  total: 0,
  location: null,
  locations: [],
};
const listeners = new Set<() => void>();

function set(patch: Partial<VpnState>): void {
  state = { ...state, ...patch };
  listeners.forEach(listener => listener());
}

export function getVpnState(): VpnState {
  return state;
}

export function subscribeVpn(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useVpn(): VpnState {
  return useSyncExternalStore(subscribeVpn, getVpnState, getVpnState);
}

// --- Saved choices -------------------------------------------------------

/** On unless the user turned it off. */
export async function loadVpnPreferences(): Promise<{ enabled: boolean }> {
  try {
    const [enabled, location] = await Promise.all([
      AsyncStorage.getItem(ENABLED_KEY),
      AsyncStorage.getItem(LOCATION_KEY),
    ]);
    if (location && /^[A-Z]{2}$/.test(location)) set({ location });
    return { enabled: enabled !== '0' };
  } catch {
    return { enabled: true };
  }
}

export function saveVpnEnabled(enabled: boolean): void {
  AsyncStorage.setItem(ENABLED_KEY, enabled ? '1' : '0').catch(() => {});
}

type GoodServer = { key: string; country: string; at: number };

async function loadGood(): Promise<GoodServer[]> {
  try {
    const saved = JSON.parse((await AsyncStorage.getItem(GOOD_KEY)) || '[]');
    if (!Array.isArray(saved)) return [];
    return saved.filter(s => s?.key && Date.now() - s.at < GOOD_MAX_AGE_MS);
  } catch {
    return [];
  }
}

// One change at a time, or two servers found together would lose one.
let goodWrites: Promise<void> = Promise.resolve();

function updateGood(change: (servers: GoodServer[]) => GoodServer[]): void {
  goodWrites = goodWrites
    .then(async () => {
      const next = change(await loadGood()).slice(0, GOOD_LIMIT);
      await AsyncStorage.setItem(GOOD_KEY, JSON.stringify(next));
    })
    .catch(() => {});
}

const rememberGood = (server: VpnServer) =>
  updateGood(list => [
    { key: server.key, country: server.country, at: Date.now() },
    ...list.filter(s => s.key !== server.key),
  ]);

const forgetGood = (key: string) => updateGood(list => list.filter(s => s.key !== key));

// --- Public lists --------------------------------------------------------

const KEY_PATTERN = /^(http|socks5):\/\/[A-Za-z0-9.-]+:\d{1,5}$/;

export function parseProxyScrape(data: any): Candidate[] {
  return (Array.isArray(data?.proxies) ? data.proxies : [])
    .filter((p: any) => p?.ssl && p.alive !== false)
    .map((p: any) => ({
      key: `${p.protocol}://${p.ip}:${p.port}`,
      country: String(p.ip_data?.countryCode || ''),
      name: String(p.ip_data?.country || ''),
      timeout: Number(p.timeout) || 10000,
    }))
    .filter((c: Candidate) => KEY_PATTERN.test(c.key));
}

export function parseMonosans(data: any): Candidate[] {
  return (Array.isArray(data) ? data : [])
    .filter((p: any) => p && !p.username)
    .map((p: any) => ({
      key: `${p.protocol}://${p.host}:${p.port}`,
      country: String(p.geolocation?.country?.iso_code || ''),
      name: String(p.geolocation?.country?.names?.en || ''),
      timeout: (Number(p.timeout) || 10) * 1000,
    }))
    .filter((c: Candidate) => KEY_PATTERN.test(c.key));
}

async function fetchText(url: string, timeoutMs: number): Promise<string> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, { signal: controller.signal });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return await response.text();
  } finally {
    clearTimeout(timer);
  }
}

/** Quickest reported first: those work about twice as often as the rest. */
export function mergeCandidates(lists: Candidate[][]): Candidate[] {
  const byKey = new Map<string, Candidate>();
  lists.flat().forEach(c => {
    if (!byKey.has(c.key)) byKey.set(c.key, c);
  });
  return [...byKey.values()].sort((a, b) => a.timeout - b.timeout);
}

export function locationsOf(candidates: Candidate[]): VpnLocation[] {
  const byCode = new Map<string, VpnLocation>();
  candidates.forEach(({ country, name }) => {
    if (!/^[A-Z]{2}$/.test(country)) return;
    const entry = byCode.get(country);
    if (!entry) {
      byCode.set(country, { code: country, name: name || COUNTRY_NAMES[country] || country, servers: 1 });
    }
    else {
      entry.servers += 1;
      // The lists differ on "The Netherlands" / "Netherlands".
      if (name && (entry.name === country || name.length < entry.name.length)) entry.name = name;
    }
  });
  return [...byCode.values()].sort((a, b) => b.servers - a.servers);
}

let listCache: { at: number; candidates: Candidate[] } | null = null;

async function loadCandidates(): Promise<Candidate[]> {
  if (listCache && Date.now() - listCache.at < LIST_MAX_AGE_MS) return listCache.candidates;
  const lists = await Promise.all([
    fetchText(LIST_URLS.proxyScrape, LIST_TIMEOUT_MS)
      .then(text => parseProxyScrape(JSON.parse(text)))
      .catch(() => [] as Candidate[]),
    fetchText(LIST_URLS.monosans, LIST_TIMEOUT_MS)
      .then(text => parseMonosans(JSON.parse(text)))
      .catch(() => [] as Candidate[]),
  ]);
  const candidates = mergeCandidates(lists);
  if (candidates.length === 0) return listCache?.candidates ?? [];
  listCache = { at: Date.now(), candidates };
  set({ locations: locationsOf(candidates) });
  return candidates;
}

/** "Fastest" skips servers in the user's own country: those change little. */
let homeCountry: Promise<string | null> | null = null;
function loadHomeCountry(): Promise<string | null> {
  homeCountry ??= fetchText(TRACE_URL, 4000)
    .then(text => /^loc=([A-Z]{2})$/m.exec(text)?.[1] ?? null)
    .catch(() => {
      homeCountry = null;
      return null;
    });
  return homeCountry;
}

export function flagOf(code: string): string {
  if (!/^[A-Z]{2}$/.test(code)) return '🌐';
  return String.fromCodePoint(...[...code].map(letter => 0x1f1a5 + letter.charCodeAt(0)));
}

export function countryName(code: string): string {
  // A server can come out in a country no list mentions.
  return state.locations.find(l => l.code === code)?.name ?? COUNTRY_NAMES[code] ?? code;
}

// --- Connection ----------------------------------------------------------

/** Changes whenever the current work is replaced; older work then stops. */
let run = 0;
let searching = false;
let releaseTimer: ReturnType<typeof setTimeout> | null = null;
let lastConnectAt = 0;
/** Servers found this session, for their country when one takes over. */
const known = new Map<string, VpnServer>();
/** Servers the user moved away from; not offered again this session. */
const skipped = new Set<string>();
let onFound: ((server: VpnServer) => void) | null = null;

DeviceEventEmitter.addListener('vpnProxyEvent', onVpnEvent);

function onVpnEvent(event: VpnEvent): void {
  switch (event.type) {
    case 'found':
      if (event.runId !== run) return;
      onFound?.({ key: event.key, ip: event.ip, country: event.country, ms: event.ms });
      break;
    case 'progress':
      if (event.runId === run && state.status === 'finding') set({ checked: event.checked });
      break;
    case 'switched':
      if (state.status !== 'on') return;
      set({ server: known.get(event.key) ?? state.server });
      if (event.remaining < POOL_LOW) topUp();
      break;
    case 'dropped':
      forgetGood(event.key);
      if (state.status === 'on' && event.remaining < POOL_LOW) topUp();
      break;
    case 'exhausted':
      // Every ready server is dead (or the phone was offline): start over.
      if (state.status === 'on' && Date.now() - lastConnectAt > RECONNECT_GAP_MS) {
        connectVpn({ restart: true });
      }
      break;
  }
}

async function search(id: number, want: number, found: (server: VpnServer) => void): Promise<void> {
  const { location } = state;
  const [candidates, good, home] = await Promise.all([
    loadCandidates(),
    loadGood(),
    location ? Promise.resolve(null) : loadHomeCountry(),
  ]);
  if (id !== run || !native) return;
  const keys = new Set<string>();
  // Servers that worked last time first.
  good.filter(s => !location || s.country === location).forEach(s => keys.add(s.key));
  candidates.filter(c => !location || c.country === location).forEach(c => keys.add(c.key));
  skipped.forEach(key => keys.delete(key));
  if (state.status === 'finding') set({ total: keys.size });
  if (keys.size === 0) return;
  searching = true;
  onFound = found;
  try {
    await native.findServers(id, [...keys], { want, country: location, avoid: home });
  } finally {
    if (id === run) searching = false;
  }
}

/** Resolves once looking ends: true when a server is in use. */
function settled(): Promise<boolean> {
  return new Promise(resolve => {
    const check = () => {
      if (state.status === 'finding') return;
      unsubscribe();
      resolve(state.status === 'on');
    };
    const unsubscribe = subscribeVpn(check);
    check();
  });
}

/**
 * Finds a working server and sends the WebViews through it. Resolves as soon
 * as the first one is in use; spares are still collected after that.
 */
export function connectVpn({ restart = false } = {}): Promise<boolean> {
  if (releaseTimer) clearTimeout(releaseTimer);
  releaseTimer = null;
  if (native && (restart || (state.status !== 'on' && state.status !== 'finding'))) {
    run += 1;
    lastConnectAt = Date.now();
    searching = false;
    native.cancelFind();
    set({ status: 'finding', server: null, checked: 0, total: 0 });
    findFirstServer(run, native);
  }
  return settled();
}

async function findFirstServer(id: number, native: VpnNative): Promise<void> {
  try {
    if (!(await native.isSupported())) {
      if (id === run) set({ status: 'unsupported' });
      return;
    }
    const starts: Promise<void>[] = [];
    await search(id, POOL_SIZE, server => {
      known.set(server.key, server);
      rememberGood(server);
      if (starts.length > 0) {
        // A spare; ready once the first one is in use.
        starts.push(
          starts[0].then(() => {
            if (id === run && state.status === 'on') native.addServers([server.key]);
          }),
        );
        return;
      }
      starts.push(
        native.start([server.key]).then(
          () => {
            if (id === run) set({ status: 'on', active: true, server });
          },
          error => {
            console.warn('VPN browser could not start', error);
            if (id === run) set({ status: 'failed' });
          },
        ),
      );
    });
    if (starts.length === 0 && id === run) set({ status: 'failed' });
  } catch (error) {
    console.warn('VPN browser could not connect', error);
    if (id === run) set({ status: 'failed' });
  }
}

/** Looks for spare servers while the current one keeps working. */
async function topUp(): Promise<void> {
  if (searching || !native) return;
  searching = true;
  const id = run;
  try {
    await search(id, POOL_SIZE - POOL_LOW, server => {
      known.set(server.key, server);
      rememberGood(server);
      native.addServers([server.key]);
    });
  } catch {
    // The next dropped server asks again.
  } finally {
    if (id === run) searching = false;
  }
}

/** Moves to another server. `broken`: the current one misbehaved. */
export async function nextVpnServer({ broken = false } = {}): Promise<boolean> {
  if (!native || state.status === 'finding') return settled();
  if (state.status !== 'on') return connectVpn({ restart: true });
  const previous = state.server;
  if (previous) {
    skipped.add(previous.key);
    if (broken) forgetGood(previous.key);
  }
  const id = run;
  const key = await native.nextServer();
  if (id !== run) return settled();
  const server = key ? known.get(key) : undefined;
  if (!server) return connectVpn({ restart: true });
  set({ server });
  topUp();
  return true;
}

/** Country code, or null for the fastest anywhere. */
export function setVpnLocation(location: string | null): void {
  if (location === state.location) return;
  set({ location });
  if (location) AsyncStorage.setItem(LOCATION_KEY, location).catch(() => {});
  else AsyncStorage.removeItem(LOCATION_KEY).catch(() => {});
}

/** WebViews use the normal connection again. */
export async function disconnectVpn(): Promise<void> {
  if (releaseTimer) clearTimeout(releaseTimer);
  releaseTimer = null;
  run += 1;
  searching = false;
  skipped.clear();
  if (!native || state.status === 'unsupported' || state.status === 'off') return;
  set({ status: 'off', active: false, stopping: true, server: null });
  try {
    await native.stop();
  } catch (error) {
    console.warn('VPN browser could not stop', error);
  }
  set({ stopping: false });
}

/**
 * The browser screen closed. The proxy covers every WebView in the app, so it
 * must not stay on, but only goes once the page is gone; otherwise its last
 * requests would leave from the phone's own address.
 */
export function releaseVpn(): void {
  if (releaseTimer) clearTimeout(releaseTimer);
  releaseTimer = setTimeout(() => {
    releaseTimer = null;
    disconnectVpn();
  }, RELEASE_DELAY_MS);
}
