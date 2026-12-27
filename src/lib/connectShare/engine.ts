import AsyncStorage from '@react-native-async-storage/async-storage';
import NetInfo from '@react-native-community/netinfo';
import { Alert, Platform, Vibration } from 'react-native';
import socketService from '../../services/socketService';
import { holdBackground } from '../backgroundWork';
import config from '../config';
import { resolveApiBaseUrl } from '../serverUrl';
import { cleanOutbox } from './outbox';
import { native, nearbySupported, onNativeEvent, type NativeEvent, type NativeNetwork, type NfcState, type PickedFile } from './native';
import {
  APP_FILE_MIME,
  LAN_PEER_TTL_MS,
  MAX_INCOMING,
  NFC_PEER_TTL_MS,
  firstName,
  isAppFile,
  isFinished,
  isVouched,
  makeTicket,
  mergeNearby,
  newKey,
  newTid,
  offeredFiles,
  orderAddresses,
  parseTicket,
  plainText,
  randomText,
  summarizeFiles,
  type Incoming,
  type LanPeer,
  type NearbyDevice,
  type NfcPeer,
  type Person,
  type ProbeResult,
  type ServerDevice,
  type ShareFile,
  type Transfer,
  type TransferFile,
  type TransferStatus,
} from './model';

/**
 * Connect Share's live state, outside React so a transfer and an incoming
 * offer survive leaving the screen. ConnectShareHost (mounted once in
 * App.tsx) starts it; the screen opens and closes "receive mode".
 *
 * Nearby: the Android module runs a receiver on the local network; phones
 * are found by the server (same network), a Wi-Fi broadcast and NFC; the
 * files go phone to phone. When the two are not on the same network the
 * screen asks to join one (needNetwork) and goes on by itself once they are.
 * Live: to an online connect anywhere, relayed by the server.
 */

export type Visibility = 'everyone' | 'connects' | 'hidden';

export type Notice = {
  id: number;
  text: string;
  tone: 'info' | 'success' | 'error';
  tid?: string;
};

export type NeedNetwork = {
  target: NearbyDevice;
  files: ShareFile[];
  nfc: boolean;
  since: number;
  /** I am the sender (asked to join their network) or the phone that was tapped. */
  role: 'sender' | 'receiver';
};

export type ShareState = {
  ready: boolean;
  supported: boolean;
  active: boolean;
  me: Person | null;
  deviceName: string;
  network: NativeNetwork | null;
  nfc: NfcState;
  visibility: Visibility;
  receiverPort: number;
  nearby: NearbyDevice[];
  selection: ShareFile[];
  transfers: Transfer[];
  history: Transfer[];
  incoming: Incoming[];
  needNetwork: NeedNetwork | null;
  tapped: { from: Person & { deviceName?: string }; at: number; failed: boolean } | null;
  notice: Notice | null;
  socketOnline: boolean;
};

const HISTORY_LIMIT = 60;
const VISIBILITY_KEY = 'connect_share_visibility_v1';
const historyKey = (profileId: string) => `connect_share_history_v1_${profileId}`;

let state: ShareState = {
  ready: false,
  supported: nearbySupported,
  active: false,
  me: null,
  deviceName: Platform.OS === 'android' ? 'Android phone' : Platform.OS === 'ios' ? 'iPhone' : 'Phone',
  network: null,
  nfc: { supported: false, enabled: false, hce: false, reader: false },
  visibility: 'everyone',
  receiverPort: 0,
  nearby: [],
  selection: [],
  transfers: [],
  history: [],
  incoming: [],
  needNetwork: null,
  tapped: null,
  notice: null,
  socketOnline: false,
};

const listeners = new Set<() => void>();

function set(patch: Partial<ShareState>) {
  state = { ...state, ...patch };
  listeners.forEach((fn) => {
    try {
      fn();
    } catch {
      /* a listener's own problem */
    }
  });
}

export const getShareState = () => state;
export function subscribeShare(fn: () => void) {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

// ------------------------------------------------------------ internal state

let receiverKey = '';
/** Open Connect Share screens; receive mode runs while there is one and someone is signed in. */
let screenUsers = 0;
/** Bumped at every start and end of receive mode, so a slow start that was overtaken stops. */
let screenGen = 0;
let serverDevices: ServerDevice[] = [];
/** By key and address: two phones may claim the same key. */
const lanPeers = new Map<string, LanPeer>();
const MAX_LAN_PEERS = 50;
/** Who tapped this phone with NFC, and when (by profile). */
const tappedBy = new Map<string, number>();
const nfcPeers = new Map<string, NfcPeer>();
const probes = new Map<string, ProbeResult>();
const probing = new Set<string>();
const pendingSends = new Map<string, { files: ShareFile[] }>();
const peerProgressAt = new Map<string, number>();
let timers: ReturnType<typeof setInterval>[] = [];
let screenTimers: ReturnType<typeof setInterval>[] = [];
let detach: (() => void)[] = [];
let noticeSeq = 0;
let netTimer: ReturnType<typeof setTimeout> | null = null;
let lastIps = '';

const secureText = (length: number) => native.randomText?.(length) || randomText(length);

function notify(text: string, tone: Notice['tone'] = 'info', tid?: string) {
  noticeSeq += 1;
  set({ notice: { id: noticeSeq, text, tone, tid } });
}

export function dismissNotice(id?: number) {
  if (!state.notice || (id && state.notice.id !== id)) return;
  set({ notice: null });
}

function emit(event: string, data: unknown, ack?: (...args: any[]) => void) {
  try {
    socketService.emit(event, data, ack);
  } catch {
    /* offline: nearby sharing still works */
  }
}

function ask<T = any>(event: string, data: unknown, ms = 6000): Promise<T | null> {
  return new Promise((resolve) => {
    if (!socketService.isSocketConnected()) return resolve(null);
    const timer = setTimeout(() => resolve(null), ms);
    emit(event, data, (reply: T) => {
      clearTimeout(timer);
      resolve(reply ?? null);
    });
  });
}

async function liveEndpoint(): Promise<{ base: string; token: string } | null> {
  try {
    await resolveApiBaseUrl();
  } catch {
    /* keep the current one */
  }
  const token = await AsyncStorage.getItem('authToken');
  const base = String(config.SOCKET_BASE_URL || '').replace(/\/+$/, '');
  return token && base ? { base, token } : null;
}

// ------------------------------------------------------------------- start

/** Called by ConnectShareHost with the signed-in profile (null on sign out). */
export function startConnectShare(me: Person | null) {
  if (state.me?.profileId === me?.profileId) {
    if (me) set({ me });
    return;
  }
  stopConnectShare();
  if (!me) return;
  set({ me, ready: true, history: [], transfers: [], incoming: [], selection: [], nearby: [] });
  cleanOutbox();

  const socketEvents: [string, (...args: any[]) => void][] = [
    ['share:nearby', onServerNearby],
    ['share:incoming', onLiveIncoming],
    ['share:answered', onLiveAnswered],
    ['share:closed', onLiveClosed],
    ['share:progress', onLiveProgress],
    ['connect', onSocketConnect],
  ];
  socketEvents.forEach(([event, fn]) => socketService.on(event, fn));
  detach.push(() => socketEvents.forEach(([event, fn]) => socketService.off(event, fn)));
  detach.push(onNativeEvent(onNative));
  detach.push(NetInfo.addEventListener(() => onNetworkChange()));
  timers.push(
    setInterval(() => {
      // Only when it changed: set() always tells every listener, and the
      // host at the app's root then rendered again every 2.5 s all session.
      const socketOnline = socketService.isSocketConnected();
      if (socketOnline !== state.socketOnline) set({ socketOnline });
    }, 2500),
  );

  AsyncStorage.getItem(historyKey(me.profileId))
    .then((raw) => {
      if (raw && state.me?.profileId === me.profileId) set({ history: JSON.parse(raw) });
    })
    .catch(() => {});
  AsyncStorage.getItem(VISIBILITY_KEY)
    .then((raw) => {
      if (raw === 'everyone' || raw === 'connects' || raw === 'hidden') set({ visibility: raw });
    })
    .catch(() => {});
  native
    .info()
    .then((info) => {
      if (info) set({ deviceName: info.deviceName || state.deviceName, network: info.network, nfc: info.nfc });
    })
    .catch(() => {})
    .finally(() => {
      // The screen may be open already (another account, or it opened first).
      if (screenUsers > 0 && !state.active && state.me?.profileId === me.profileId) beginScreen();
    });
}

export function stopConnectShare() {
  if (state.active) endScreen();
  state.transfers.filter((t) => !isFinished(t.status)).forEach((t) => native.cancel(t.tid));
  detach.forEach((fn) => fn());
  detach = [];
  timers.forEach(clearInterval);
  timers = [];
  serverDevices = [];
  lanPeers.clear();
  nfcPeers.clear();
  tappedBy.clear();
  probes.clear();
  set({ me: null, ready: false, nearby: [], incoming: [], transfers: [], selection: [], needNetwork: null, tapped: null });
}

// -------------------------------------------------------- receive ("screen")

/** The Connect Share screen is open: be findable and ready to receive. */
export async function openShareScreen() {
  screenUsers += 1;
  if (screenUsers > 1 || !state.me) return;
  await beginScreen();
}

async function beginScreen() {
  const gen = ++screenGen;
  set({ active: true });
  receiverKey = newKey(16, secureText);
  await refreshDevice();
  lastIps = (state.network?.ips || []).map((a) => a.ip).join(',');
  const me = state.me;
  if (nearbySupported && me) {
    try {
      const port = await native.startReceiver(
        { pid: me.profileId, name: me.name, pic: me.profilePic || '', device: state.deviceName },
        receiverKey,
      );
      set({ receiverPort: port || 0 });
    } catch {
      set({ receiverPort: 0 });
    }
  }
  if (!state.active || gen !== screenGen) return; // closed (or restarted) while starting
  applyPresence();
  screenTimers.push(setInterval(hello, 30000));
  screenTimers.push(setInterval(discoveryTick, 2500));
  updateReader();
}

export function closeShareScreen() {
  screenUsers = Math.max(0, screenUsers - 1);
  if (screenUsers > 0 || !state.active) return;
  endScreen();
}

function endScreen() {
  screenGen += 1;
  set({ active: false, nearby: [], needNetwork: null, tapped: null });
  emit('share:bye', {});
  native.setBeacon(null, false);
  native.setNfcTicket(null);
  native.setNfcReader(false, null);
  // Keep the receiver for files still coming in; stopReceiverWhenIdle ends it.
  if (!state.transfers.some((t) => t.direction === 'receive' && t.via === 'lan' && !isFinished(t.status))) {
    native.stopReceiver();
    set({ receiverPort: 0 });
  }
  serverDevices = [];
  lanPeers.clear();
  probes.clear();
  screenTimers.forEach(clearInterval);
  screenTimers = [];
}

function stopReceiverWhenIdle() {
  if (state.active) return;
  if (state.transfers.some((t) => t.direction === 'receive' && t.via === 'lan' && !isFinished(t.status))) return;
  native.stopReceiver();
  set({ receiverPort: 0 });
}

async function refreshDevice() {
  if (!nearbySupported) return;
  try {
    const [network, nfc] = await Promise.all([native.network(), native.nfc()]);
    set({ network, nfc });
  } catch {
    /* keep the last known */
  }
}

function lanPayload() {
  const ips = state.network?.ips || [];
  if (!state.receiverPort || !ips.length) return null;
  return { ips: ips.map(({ ip, prefix }) => ({ ip, prefix })), port: state.receiverPort, key: receiverKey };
}

function hello() {
  if (!state.active || !state.me) return;
  emit('share:hello', {
    deviceName: state.deviceName,
    platform: Platform.OS,
    visibility: state.visibility,
    lan: lanPayload(),
    nfc: state.nfc.hce,
  });
}

/** Tell the server, the Wi-Fi and NFC who we are, as visibility allows. */
function applyPresence() {
  if (!state.active || !state.me) return;
  const me = state.me;
  hello();
  const ips = (state.network?.ips || []).map((a) => a.ip);
  if (state.receiverPort && ips.length) {
    native.setBeacon(
      state.visibility === 'everyone'
        ? {
            pid: me.profileId,
            name: me.name,
            pic: me.profilePic || '',
            device: state.deviceName,
            port: state.receiverPort,
            key: receiverKey,
          }
        : null,
      true,
    );
    // A tap is a clear "this phone": NFC answers whatever the visibility.
    native.setNfcTicket(
      makeTicket({ profileId: me.profileId, name: me.name, deviceName: state.deviceName, ips, port: state.receiverPort, key: receiverKey }),
    );
  } else {
    native.setBeacon(null, true);
    native.setNfcTicket(null);
  }
}

export async function setVisibility(visibility: Visibility) {
  set({ visibility });
  AsyncStorage.setItem(VISIBILITY_KEY, visibility).catch(() => {});
  applyPresence();
}

function onSocketConnect() {
  set({ socketOnline: true });
  hello();
}

function onNetworkChange() {
  if (netTimer) clearTimeout(netTimer);
  netTimer = setTimeout(async () => {
    netTimer = null;
    await refreshDevice();
    const ips = (state.network?.ips || []).map((a) => a.ip).join(',');
    if (ips !== lastIps) {
      lastIps = ips;
      probes.clear();
      lanPeers.clear();
      applyPresence();
      rebuildNearby();
    }
    if (state.needNetwork) resolveNeedNetwork();
  }, 800);
}

// --------------------------------------------------------- nearby devices

function onServerNearby(data: any) {
  if (!state.active) return;
  const list = Array.isArray(data?.devices) ? data.devices : [];
  serverDevices = list
    .filter((d: any) => d && typeof d.profileId === 'string')
    .map((d: any) => ({
      profileId: d.profileId,
      name: d.name || 'Someone',
      profilePic: d.profilePic || '',
      username: d.username || '',
      verified: Boolean(d.verified),
      deviceId: String(d.deviceId || ''),
      deviceName: d.deviceName || 'Phone',
      platform: d.platform || '',
      own: Boolean(d.own),
      connect: Boolean(d.connect),
      sameSubnet: Boolean(d.sameSubnet),
      lan: d.lan && Array.isArray(d.lan.ips) ? { ips: d.lan.ips.map(String), port: Number(d.lan.port), key: String(d.lan.key) } : null,
    }));
  rebuildNearby();
}

function rebuildNearby() {
  if (!state.me) return;
  const nearby = mergeNearby({
    myProfileId: state.me.profileId,
    server: serverDevices,
    lan: [...lanPeers.values()],
    nfc: [...nfcPeers.values()],
    probes,
  });
  set({ nearby });
}

function discoveryTick() {
  if (!state.active) return;
  rebuildNearby();
  const now = Date.now();
  const mine = state.network?.ips || [];
  for (const device of state.nearby) {
    if (!device.lan || probing.has(device.key) || probing.size >= 3) continue;
    const last = probes.get(device.key);
    const age = last ? now - last.at : Infinity;
    if (last && ((last.reach === 'yes' && age < 20000) || (last.reach === 'no' && age < 6000))) continue;
    probing.add(device.key);
    const ips = orderAddresses(device.lan.ips, mine);
    native
      .probe(ips, device.lan.port, device.lan.key, 1500)
      .then((found) => {
        probes.set(device.key, found ? { reach: 'yes', ip: found.ip, at: Date.now() } : { reach: 'no', at: Date.now() });
      })
      .catch(() => probes.set(device.key, { reach: 'no', at: Date.now() }))
      .finally(() => {
        probing.delete(device.key);
        rebuildNearby();
      });
  }
}

// ---------------------------------------------------------------- picking

const fileId = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;

export function addFiles(files: PickedFile[]) {
  if (!files.length) return;
  const known = new Set(state.selection.map((f) => f.uri));
  const added = files
    .filter((f) => f && f.uri && !known.has(f.uri))
    .map((f) => ({ id: fileId(), uri: f.uri, name: f.name || 'file', size: Math.max(0, Number(f.size) || 0), mime: f.mime || 'application/octet-stream' }));
  if (!added.length) return;
  set({ selection: [...state.selection, ...added] });
  updateReader();
}

export async function pickFiles(kind: 'media' | 'files') {
  try {
    addFiles(await native.pick(kind));
  } catch {
    notify('Could not open the file picker', 'error');
  }
}

/** Files handed over by another app ("Share with Connect"). */
export async function addSharedFiles(files: PickedFile[]) {
  const readable: PickedFile[] = [];
  for (const file of files) {
    // Not every app says how big its file is.
    const size = file.size > 0 ? file.size : await native.describe([file.uri]).then((list) => list[0]?.size, () => undefined);
    if (size !== undefined) readable.push({ ...file, size });
  }
  addFiles(readable);
  const lost = files.length - readable.length;
  if (lost) notify(lost === 1 ? 'One file could not be read' : `${lost} files could not be read`, 'error');
}

export function removeFile(id: string) {
  set({ selection: state.selection.filter((f) => f.id !== id) });
  updateReader();
}

export function clearSelection() {
  set({ selection: [] });
  updateReader();
}

/** Reader mode (tap to send) while there is something to send. */
function updateReader() {
  if (!nearbySupported) return;
  const want = state.active && state.selection.length > 0 && state.nfc.enabled;
  const me = state.me;
  const hello = me ? JSON.stringify({ p: me.profileId, n: firstName(me.name), d: state.deviceName.slice(0, 24) }) : null;
  native
    .setNfcReader(want, want ? hello : null)
    .then((on) => set({ nfc: { ...state.nfc, reader: Boolean(on) } }))
    .catch(() => {});
}

export async function recheckNfc() {
  await refreshDevice();
  updateReader();
}

// ------------------------------------------------------------- transfers

function upsert(transfer: Transfer) {
  const others = state.transfers.filter((t) => t.tid !== transfer.tid);
  set({ transfers: [transfer, ...others].slice(0, 40) });
}

function patch(tid: string, change: Partial<Transfer>) {
  const current = state.transfers.find((t) => t.tid === tid);
  if (!current) return null;
  const next = { ...current, ...change };
  upsert(next);
  return next;
}

function finish(tid: string, status: TransferStatus, extra: Partial<Transfer> = {}) {
  const current = state.transfers.find((t) => t.tid === tid);
  if (!current || isFinished(current.status)) return;
  const done = { ...current, ...extra, status, endedAt: Date.now(), speed: 0 };
  if (status === 'done') done.bytes = done.total;
  upsert(done);
  const history = [done, ...state.history.filter((t) => t.tid !== tid)].slice(0, HISTORY_LIMIT);
  set({ history });
  if (state.me) AsyncStorage.setItem(historyKey(state.me.profileId), JSON.stringify(history)).catch(() => {});
  const who = firstName(done.peer.name);
  if (status === 'done') {
    Vibration.vibrate(40);
    notify(
      done.direction === 'send' ? `Sent to ${who}` : `Received ${summarizeFiles(done.files)} from ${who}`,
      'success',
      done.direction === 'receive' ? tid : undefined,
    );
  } else if (status === 'declined') {
    notify(`${who} declined`, 'info');
  } else if (status === 'failed') {
    notify(done.error === 'unreachable' ? `Can't reach ${who}'s phone on this network` : 'The transfer stopped', 'error');
  }
  pendingSends.delete(tid);
  stopReceiverWhenIdle();
}

const transferFiles = (files: ShareFile[]): TransferFile[] =>
  files.map((f) => ({ name: f.name, size: f.size, mime: f.mime, uri: f.uri, done: 0 }));
const fileMeta = (files: { name: string; size: number; mime: string }[]) =>
  files.map(({ name, size, mime }) => ({ name, size, mime }));

/** Send the picked files to a nearby phone, over the local network. */
export async function sendNearby(device: NearbyDevice, options: { nfc?: boolean } = {}) {
  const me = state.me;
  if (!me) return;
  const files = state.selection;
  if (!files.length) {
    notify('Pick something to send first', 'info');
    return;
  }
  const ip = await reachable(device);
  if (!ip) {
    needClaimedAt = 0;
    set({ needNetwork: { target: device, files, nfc: Boolean(options.nfc), since: Date.now(), role: 'sender' } });
    return;
  }
  startLanSend(device, ip, files, Boolean(options.nfc));
}

async function reachable(device: NearbyDevice): Promise<string | null> {
  if (!device.lan) return null;
  if (device.reach === 'yes' && device.ip) return device.ip;
  const found = await native.probe(orderAddresses(device.lan.ips, state.network?.ips || []), device.lan.port, device.lan.key, 2000);
  probes.set(device.key, found ? { reach: 'yes', ip: found.ip, at: Date.now() } : { reach: 'no', at: Date.now() });
  rebuildNearby();
  return found?.ip || null;
}

function startLanSend(device: NearbyDevice, ip: string, files: ShareFile[], nfc: boolean) {
  const me = state.me;
  if (!me || !device.lan) return;
  const tid = newTid(secureText);
  const transfer: Transfer = {
    tid,
    direction: 'send',
    via: 'lan',
    peer: { profileId: device.profileId, name: device.name, profilePic: device.profilePic, deviceName: device.deviceName },
    files: transferFiles(files),
    total: files.reduce((n, f) => n + f.size, 0),
    bytes: 0,
    speed: 0,
    status: 'waiting',
    nfc,
    startedAt: Date.now(),
  };
  upsert(transfer);
  pendingSends.set(tid, { files });
  // Lets the other phone check with the server that this really is us.
  if (device.profileId) {
    emit('share:offer', { tid, to: device.profileId, toDevice: device.deviceId, via: 'lan', files: fileMeta(files) });
  }
  native
    .sendLan({
      tid,
      ip,
      port: device.lan.port,
      key: device.lan.key,
      from: { pid: me.profileId, name: me.name, pic: me.profilePic || '', device: state.deviceName },
      files: files.map(({ uri, name, size, mime }) => ({ uri, name, size, mime })),
      nfc,
      peerName: device.name,
    })
    .then((status) => finish(tid, status))
    .catch(() => finish(tid, 'failed'));
}

/** Live: to a connect who is online anywhere, through the server. */
export async function sendLive(person: Person, files: ShareFile[] = state.selection) {
  const me = state.me;
  if (!me) return;
  if (!files.length) {
    notify('Pick something to send first', 'info');
    return;
  }
  if (!nearbySupported) {
    notify('Sharing needs the latest Connect app', 'info');
    return;
  }
  if (!socketService.isSocketConnected()) {
    notify('You are offline. Live sharing needs the internet.', 'error');
    return;
  }
  const tid = newTid(secureText);
  upsert({
    tid,
    direction: 'send',
    via: 'live',
    peer: { profileId: person.profileId, name: person.name, profilePic: person.profilePic },
    files: transferFiles(files),
    total: files.reduce((n, f) => n + f.size, 0),
    bytes: 0,
    speed: 0,
    status: 'waiting',
    startedAt: Date.now(),
  });
  pendingSends.set(tid, { files });
  const reply = await ask<{ ok: boolean; code?: string }>('share:offer', { tid, to: person.profileId, via: 'live', files: fileMeta(files) });
  if (!reply?.ok) {
    finish(tid, 'failed', { error: reply?.code || 'offline' });
  }
}

function onLiveAnswered(data: any) {
  const tid = String(data?.tid || '');
  const transfer = state.transfers.find((t) => t.tid === tid && t.direction === 'send' && t.via === 'live');
  if (!transfer || transfer.status !== 'waiting') return;
  if (!data?.accept) {
    finish(tid, 'declined');
    return;
  }
  const files = pendingSends.get(tid)?.files || [];
  patch(tid, { status: 'transferring', peer: { ...transfer.peer, deviceName: data?.deviceName || transfer.peer.deviceName } });
  liveEndpoint().then((endpoint) => {
    if (!endpoint) {
      emit('share:cancel', { tid });
      finish(tid, 'failed', { error: 'offline' });
      return;
    }
    native
      .sendLive({ tid, ...endpoint, files: files.map(({ uri, name, size, mime }) => ({ uri, name, size, mime })), peerName: transfer.peer.name })
      .then((status) => {
        if (status === 'done') {
          // On the server; done once the other phone says it has everything.
          const current = state.transfers.find((t) => t.tid === tid);
          if (current && !isFinished(current.status)) patch(tid, { status: 'delivering' });
        } else {
          emit('share:cancel', { tid });
          finish(tid, status);
        }
      })
      .catch(() => {
        emit('share:cancel', { tid });
        finish(tid, 'failed');
      });
  });
}

function onLiveProgress(data: any) {
  const tid = String(data?.tid || '');
  const transfer = state.transfers.find((t) => t.tid === tid && t.direction === 'send');
  if (!transfer || isFinished(transfer.status)) return;
  const bytes = Math.max(0, Number(data?.bytes) || 0);
  patch(tid, { bytes: Math.min(transfer.total, bytes) });
}

function onLiveClosed(data: any) {
  const tid = String(data?.tid || '');
  const reason = String(data?.reason || '');
  if (state.incoming.some((i) => i.tid === tid)) {
    set({ incoming: state.incoming.filter((i) => i.tid !== tid) });
  }
  const transfer = state.transfers.find((t) => t.tid === tid);
  if (!transfer || isFinished(transfer.status) || reason === 'answered-elsewhere') return;
  const byMe = data?.by && state.me && String(data.by) === state.me.profileId;
  if (reason === 'done') return finish(tid, 'done');
  native.cancel(tid);
  if (reason === 'declined') return finish(tid, 'declined');
  if (reason === 'expired') return finish(tid, 'expired');
  if (reason === 'cancelled') return finish(tid, 'cancelled', { byPeer: !byMe });
  finish(tid, 'failed', { error: reason === 'timeout' ? 'offline' : reason });
}

// --------------------------------------------------------------- incoming

/** False when too many offers are waiting already. */
function addIncoming(incoming: Incoming): boolean {
  if (state.incoming.filter((i) => i.tid !== incoming.tid).length >= MAX_INCOMING) return false;
  set({ incoming: [...state.incoming.filter((i) => i.tid !== incoming.tid), incoming] });
  Vibration.vibrate([0, 30, 60, 30]);
  return true;
}

const sum = (files: TransferFile[]) => files.reduce((n, f) => n + f.size, 0);

function onLiveIncoming(data: any) {
  const tid = String(data?.tid || '');
  if (!tid || state.transfers.some((t) => t.tid === tid)) return;
  const files = offeredFiles(data?.files);
  if (!files) return;
  const added = addIncoming({
    tid,
    via: 'live',
    from: {
      profileId: String(data?.from?.profileId || ''),
      name: plainText(data?.from?.name, 80) || 'Someone',
      profilePic: plainText(data?.from?.profilePic, 600),
      verified: Boolean(data?.from?.verified),
      deviceName: plainText(data?.from?.deviceName, 48),
    },
    files,
    total: sum(files),
    verified: true,
    at: Date.now(),
  });
  if (!added) emit('share:answer', { tid, accept: false });
}

/** The server's word is about a share, not about the phone that asked: check that they belong together. */
function sameShare(incoming: Incoming, reply: any): boolean {
  if (!Array.isArray(reply.files)) return true; // a server that does not say
  return (
    reply.files.length === incoming.files.length &&
    reply.files.every((f: any, i: number) => (Number(f?.size) || 0) === incoming.files[i].size)
  );
}

async function verifyOffer(tid: string, attempt = 0): Promise<void> {
  const reply = await ask<{ ok: boolean; from?: any; files?: any[] }>('share:verify', { tid }, 4000);
  const incoming = state.incoming.find((i) => i.tid === tid);
  if (!incoming) return;
  const senderId = String(reply?.from?.profileId || '');
  // Where the server says that person's phones are. A share repeated by
  // another phone comes from another address.
  const theirs = serverDevices.filter((d) => d.lan && d.profileId === senderId);
  const fromTheirs = theirs.find((d) => d.lan!.ips.includes(incoming.ip || ''));
  if (reply?.ok && senderId && sameShare(incoming, reply) && (fromTheirs || !theirs.length)) {
    const from = { ...incoming.from, ...reply.from, profileId: senderId };
    set({ incoming: state.incoming.map((i) => (i.tid === tid ? { ...i, from, verified: true } : i)) });
    // My own other phone: no question to answer.
    if (state.me && senderId === state.me.profileId && fromTheirs?.own) acceptIncoming(tid);
    return;
  }
  // The local network can be quicker than the server: ask once more.
  if (attempt === 0 && socketService.isSocketConnected()) {
    setTimeout(() => verifyOffer(tid, 1), 2000);
    return;
  }
  set({ incoming: state.incoming.map((i) => (i.tid === tid ? { ...i, verified: false } : i)) });
}

export async function acceptIncoming(tid: string) {
  const incoming = state.incoming.find((i) => i.tid === tid);
  if (!incoming) return;
  set({ incoming: state.incoming.filter((i) => i.tid !== tid), tapped: null });
  const transfer: Transfer = {
    tid,
    direction: 'receive',
    via: incoming.via,
    peer: incoming.from,
    files: incoming.files.map((f) => ({ ...f, uri: null, done: 0 })),
    total: incoming.total,
    bytes: 0,
    speed: 0,
    status: 'transferring',
    nfc: incoming.nfc,
    startedAt: Date.now(),
  };
  if (incoming.via === 'lan') {
    const ok = await native.answerOffer(tid, true);
    if (!ok) {
      notify('That share is no longer waiting', 'info');
      return;
    }
    upsert(transfer);
    return;
  }
  const reply = await ask<{ ok: boolean; code?: string }>('share:answer', { tid, accept: true });
  if (!reply?.ok) {
    notify(reply?.code === 'answered' ? 'Already accepted on your other device' : 'That share is no longer waiting', 'info');
    return;
  }
  upsert(transfer);
  const endpoint = await liveEndpoint();
  if (!endpoint) {
    emit('share:cancel', { tid });
    finish(tid, 'failed', { error: 'offline' });
    return;
  }
  native
    .receiveLive({ tid, ...endpoint, files: fileMeta(incoming.files), peerName: incoming.from.name })
    .then((status) => {
      if (status === 'done') emit('share:done', { tid });
      else emit('share:cancel', { tid });
      finish(tid, status);
    })
    .catch(() => {
      emit('share:cancel', { tid });
      finish(tid, 'failed');
    });
}

export function declineIncoming(tid: string) {
  const incoming = state.incoming.find((i) => i.tid === tid);
  if (!incoming) return;
  set({ incoming: state.incoming.filter((i) => i.tid !== tid) });
  if (incoming.via === 'lan') native.answerOffer(tid, false, 'declined');
  else emit('share:answer', { tid, accept: false });
}

export function cancelTransfer(tid: string) {
  const transfer = state.transfers.find((t) => t.tid === tid);
  if (!transfer || isFinished(transfer.status)) return;
  native.cancel(tid);
  if (transfer.via === 'live') emit('share:cancel', { tid });
  // Live sends still waiting for an answer have nothing native to stop.
  if (transfer.via === 'live' && transfer.status === 'waiting') finish(tid, 'cancelled');
  if (transfer.status === 'delivering') finish(tid, 'cancelled');
}

export function clearFinished() {
  set({ transfers: state.transfers.filter((t) => !isFinished(t.status)) });
}

export function clearHistory() {
  set({ history: [] });
  if (state.me) AsyncStorage.removeItem(historyKey(state.me.profileId)).catch(() => {});
}

export async function openReceived(file: TransferFile) {
  if (!file.uri) return;
  if (!isAppFile(file.name, file.mime)) return openNow(file.uri, file.mime);
  const { uri } = file;
  Alert.alert('Install an app?', `${file.name} is an app, not a picture or a document. Install apps only from people you trust.`, [
    { text: 'Cancel', style: 'cancel' },
    { text: 'Open', onPress: () => openNow(uri, APP_FILE_MIME) },
  ]);
}

async function openNow(uri: string, mime: string) {
  const ok = await native.openFile(uri, mime);
  if (!ok) notify('No app on this phone can open that file', 'info');
}

// -------------------------------------------------------- native events

function onNative(event: NativeEvent) {
  switch (event.type) {
    case 'peer':
      return onLanPeer(event);
    case 'offer':
      return onLanOffer(event);
    case 'accepted':
      patch(String(event.tid), { status: 'transferring' });
      return;
    case 'progress':
      return onProgress(event);
    case 'file':
      return onFileSaved(event);
    case 'end':
      return onEnd(event);
    case 'nfcTicket':
      return onNfcTicket(event.ticket);
    case 'nfcTapped':
      return onNfcTapped(event.from);
    case 'nfcError':
      return onNfcError(String(event.code || ''));
    default:
  }
}

function onLanPeer(event: NativeEvent) {
  const key = plainText(event.key, 65);
  const ip = plainText(event.ip, 64);
  const port = Number(event.port);
  if (!state.active || !key || key.length > 64 || !ip || !Number.isInteger(port) || port < 1 || port > 65535) return;
  const now = Date.now();
  const id = `${key}@${ip}:${port}`;
  const known = lanPeers.has(id);
  if (!known && lanPeers.size >= MAX_LAN_PEERS) {
    Array.from(lanPeers).forEach(([old, peer]) => {
      if (now - peer.seenAt > LAN_PEER_TTL_MS) lanPeers.delete(old);
    });
    if (lanPeers.size >= MAX_LAN_PEERS) return;
  }
  lanPeers.set(id, {
    profileId: plainText(event.profileId, 64),
    name: plainText(event.name, 80) || 'Someone',
    profilePic: plainText(event.profilePic, 600),
    ip,
    port,
    key,
    deviceName: plainText(event.deviceName, 48) || 'Phone',
    platform: plainText(event.platform, 16),
    instance: plainText(event.instance, 32),
    seenAt: now,
  });
  if (!known) rebuildNearby();
}

function onLanOffer(event: NativeEvent) {
  const tid = String(event.tid || '');
  if (!tid) return;
  const from = event.from || {};
  const files = offeredFiles(event.files);
  const profileId = plainText(from.profileId, 64);
  // The offer says so itself when it came by a tap; only this phone's own reader knows.
  const tappedAt = tappedBy.get(profileId);
  const nfc = Boolean(profileId && tappedAt && Date.now() - tappedAt < NFC_PEER_TTL_MS);
  const added =
    files &&
    addIncoming({
      tid,
      via: 'lan',
      from: {
        profileId,
        name: plainText(from.name, 80) || 'Someone',
        profilePic: plainText(from.profilePic, 600),
        deviceName: plainText(from.deviceName, 48),
      },
      files,
      total: sum(files),
      nfc,
      verified: null,
      ip: plainText(event.ip, 64),
      at: Date.now(),
    });
  if (!added) {
    native.answerOffer(tid, false, 'busy');
    return;
  }
  if (nfc) tappedBy.delete(profileId);
  verifyOffer(tid);
}

function onProgress(event: NativeEvent) {
  const tid = String(event.tid || '');
  const transfer = state.transfers.find((t) => t.tid === tid);
  if (!transfer || isFinished(transfer.status)) return;
  const bytes = Number(event.bytes) || 0;
  const change: Partial<Transfer> = { speed: Number(event.speed) || 0 };
  // A live send shows what the other phone has, which the server reports.
  if (!(transfer.via === 'live' && transfer.direction === 'send')) change.bytes = bytes;
  else if (transfer.bytes === 0) change.bytes = Math.min(bytes, transfer.total);
  if (event.state === 'transferring' && transfer.status === 'waiting') change.status = 'transferring';
  patch(tid, change);
  if (transfer.via === 'live' && transfer.direction === 'receive') {
    const now = Date.now();
    if (now - (peerProgressAt.get(tid) || 0) > 1000) {
      peerProgressAt.set(tid, now);
      emit('share:progress', { tid, bytes });
    }
  }
}

function onFileSaved(event: NativeEvent) {
  const tid = String(event.tid || '');
  const transfer = state.transfers.find((t) => t.tid === tid);
  if (!transfer) return;
  const index = Number(event.index);
  const files = transfer.files.map((f, i) => (i === index ? { ...f, uri: String(event.uri || ''), done: f.size } : f));
  patch(tid, { files });
}

function onEnd(event: NativeEvent) {
  const tid = String(event.tid || '');
  const status = String(event.status || 'failed') as TransferStatus;
  // An offer that ended before it was answered (sender gave up, timed out).
  if (state.incoming.some((i) => i.tid === tid)) {
    set({ incoming: state.incoming.filter((i) => i.tid !== tid) });
    if (status === 'cancelled') notify('The sender stopped sharing', 'info');
    return;
  }
  const transfer = state.transfers.find((t) => t.tid === tid);
  if (!transfer || isFinished(transfer.status)) return;
  // Live sends finish on the server's "done" (see sendLive).
  if (transfer.via === 'live' && transfer.direction === 'send' && status === 'done') {
    patch(tid, { status: 'delivering' });
    return;
  }
  const files = Array.isArray(event.files)
    ? transfer.files.map((f, i) => ({ ...f, uri: event.files[i]?.uri || f.uri }))
    : transfer.files;
  finish(tid, status, { error: event.error ? String(event.error) : undefined, byPeer: Boolean(event.byPeer), files });
}

// -------------------------------------------------------------------- NFC

async function onNfcTicket(ticket: unknown) {
  const peer = parseTicket(ticket);
  if (!peer || !state.active) return;
  Vibration.vibrate(60);
  nfcPeers.set(peer.lan.key, peer);
  rebuildNearby();
  const tappedPhone = () => state.nearby.find((d) => d.lan?.key === peer.lan.key && d.sources.includes('nfc'));
  let device = tappedPhone();
  if (peer.profileId) {
    const reply = await ask<{ ok: boolean; card?: any }>('share:lookup', { profileId: peer.profileId }, 3000);
    if (reply?.ok && reply.card) {
      nfcPeers.set(peer.lan.key, { ...peer, name: reply.card.name || peer.name, profilePic: reply.card.profilePic || '' });
      rebuildNearby();
      device = tappedPhone() || device;
    }
  }
  if (!device) return;
  if (!state.selection.length) {
    notify(`Tapped ${firstName(device.name)}'s phone. Pick files to send.`, 'info');
    return;
  }
  sendNearby(device, { nfc: true });
}

function onNfcTapped(from: any) {
  if (!state.active || !from) return;
  Vibration.vibrate(60);
  const tapped = {
    from: { profileId: plainText(from.p, 64), name: plainText(from.n, 80) || 'Someone', deviceName: plainText(from.d, 48) },
    at: Date.now(),
    failed: false,
  };
  if (tapped.from.profileId) tappedBy.set(tapped.from.profileId, tapped.at);
  set({ tapped });
  // No offer within a few seconds: their phone could not reach this one.
  setTimeout(() => {
    if (state.tapped?.at !== tapped.at) return;
    const offered = state.incoming.some((i) => i.from.profileId === tapped.from.profileId);
    const started = state.transfers.some((t) => t.peer.profileId === tapped.from.profileId && t.startedAt >= tapped.at);
    set({ tapped: offered || started ? null : { ...tapped, failed: true } });
  }, 9000);
}

export function dismissTapped() {
  set({ tapped: null });
}

function onNfcError(code: string) {
  if (!state.active) return;
  if (code === 'not_ready') notify('Ask them to open Connect Share on their phone', 'info');
  else if (code === 'lost') notify('Hold the phones together a moment longer', 'info');
}

// -------------------------------------------------- same network, please

/** How long the server gets to confirm a phone that turned up on this network. */
const NEED_CLAIM_WAIT_MS = 6000;
let needClaimedAt = 0;

/** Tried every few seconds while the "join the same network" sheet is up. */
async function resolveNeedNetwork() {
  const need = state.needNetwork;
  if (!need) return;
  rebuildNearby();
  // Their latest addresses: they may have joined a new network meanwhile.
  const addresses = need.target.lan?.ips || [];
  const samePhone = (d: NearbyDevice) =>
    isVouched(d) || Boolean(d.lan && d.lan.port === need.target.lan?.port && d.lan.ips.some((one) => addresses.includes(one)));
  const fresh =
    state.nearby.find((d) => d.key === need.target.key && samePhone(d)) ||
    state.nearby.find((d) => d.profileId && d.profileId === need.target.profileId && d.lan && isVouched(d)) ||
    need.target;
  const ip = await reachable(fresh);
  if (state.needNetwork !== need) return;
  if (!ip) {
    // Without internet the server cannot confirm a phone's new address. Files
    // do not go to a phone that only says who it is: the person taps Send.
    const claimed = state.nearby.find(
      (d) =>
        d.reach === 'yes' &&
        !samePhone(d) &&
        (d.lan?.key === need.target.lan?.key || (d.profileId && d.profileId === need.target.profileId)),
    );
    if (!claimed) needClaimedAt = 0;
    else if (!needClaimedAt) needClaimedAt = Date.now();
    else if (Date.now() - needClaimedAt >= NEED_CLAIM_WAIT_MS) {
      needClaimedAt = 0;
      set({ needNetwork: null });
      notify(`${firstName(claimed.name)} is on this network now, but not verified. Tap Send if you know it is their phone.`, 'info');
    }
    return;
  }
  set({ needNetwork: null });
  notify(`Connected to ${firstName(fresh.name)} over Wi-Fi`, 'success');
  if (need.role === 'sender') startLanSend(fresh, ip, need.files, need.nfc);
}

let needTimer: ReturnType<typeof setInterval> | null = null;
subscribeShare(() => {
  if (state.needNetwork && !needTimer) {
    needTimer = setInterval(resolveNeedNetwork, 3000);
  } else if (!state.needNetwork && needTimer) {
    clearInterval(needTimer);
    needTimer = null;
  }
});

// ---------------------------------------------------------- off the screen

/** The server gives up after 90 s without a word; so do we, a little later. */
const LIVE_SILENCE_MS = 150000;
let backgroundHold: (() => void) | null = null;
let silenceTimer: ReturnType<typeof setInterval> | null = null;
const liveSeen = new Map<string, { mark: string; at: number }>();

/**
 * A live share that only the server can end (waiting for an answer, or for
 * the other phone to have everything) and that has heard nothing for too
 * long: the word was lost, so it ends here instead of waiting for ever.
 */
function endSilentLive() {
  const now = Date.now();
  const open = new Set<string>();
  for (const transfer of state.transfers) {
    if (transfer.via !== 'live' || (transfer.status !== 'waiting' && transfer.status !== 'delivering')) continue;
    open.add(transfer.tid);
    const mark = `${transfer.status}:${transfer.bytes}`;
    const seen = liveSeen.get(transfer.tid);
    if (!seen || seen.mark !== mark) {
      liveSeen.set(transfer.tid, { mark, at: now });
      continue;
    }
    if (now - seen.at < LIVE_SILENCE_MS) continue;
    emit('share:cancel', { tid: transfer.tid });
    finish(transfer.tid, transfer.status === 'waiting' ? 'expired' : 'failed', { error: 'offline' });
  }
  Array.from(liveSeen.keys()).forEach((tid) => {
    if (!open.has(tid)) liveSeen.delete(tid);
  });
}

// While a share is not finished the app keeps working off the screen: the
// answer of the other person, and the server's word that all has arrived,
// come in through this code, also when another app is open.
subscribeShare(() => {
  const busy = state.transfers.some((t) => !isFinished(t.status));
  if (busy && !backgroundHold) {
    backgroundHold = holdBackground('share');
    native.setBusy?.(true);
    silenceTimer = setInterval(endSilentLive, 15000);
  } else if (!busy && backgroundHold) {
    backgroundHold();
    backgroundHold = null;
    native.setBusy?.(false);
    if (silenceTimer) clearInterval(silenceTimer);
    silenceTimer = null;
    liveSeen.clear();
  }
});

export function dismissNeedNetwork() {
  set({ needNetwork: null });
}

/** From the "same network" sheet: a connect can get the files live instead. */
export function sendNeedNetworkLive() {
  const need = state.needNetwork;
  if (!need) return;
  set({ needNetwork: null });
  sendLive(need.target, need.files);
}

export const shareNative = native;
