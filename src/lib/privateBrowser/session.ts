import { NativeModules, Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  androidUserAgent,
  DEVICES,
  Identity,
  iphoneUserAgent,
  isIdentity,
  newIdentity,
} from './identity';
import { pageScript } from './pageScript';

/**
 * Opens and wipes the Private Browser's identities.
 *
 * Android: a WebView profile per identity (android/.../privatebrowser).
 * iPhone: a private website store per page, which iOS forgets when the page
 * closes, so an identity there lasts as long as the page.
 */

type AndroidNative = {
  describe: () => Promise<{ supported: boolean; chromeVersion: string }>;
  prepare: (id: string, config: Record<string, string>) => Promise<null>;
  erase: (keep: string | null) => Promise<null>;
};

export type PrivateSession = {
  identity: Identity;
  userAgent: string;
  /** iPhone only; Android adds its script before the page exists. */
  script?: string;
};

export type OpenResult = { session: PrivateSession } | { problem: 'app' | 'webview' };

const IDENTITY_KEY = '@private_browser_identity';
const KEEP_KEY = '@private_browser_keep';
/** Time for the closed page to be gone before its data is wiped. */
const CLOSE_DELAY_MS = 250;

const android: AndroidNative | undefined = NativeModules.PrivateBrowser;

// Opening and wiping run one after the other, in the order they were asked.
let queue: Promise<unknown> = Promise.resolve();
function inTurn<T>(work: () => Promise<T>): Promise<T> {
  const result = queue.then(work, work);
  queue = result.catch(() => {});
  return result;
}

const pause = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms));

/** Keep the same identity (and its sign-ins) until "New identity". */
export async function loadKeepIdentity(): Promise<boolean> {
  if (Platform.OS !== 'android') return false;
  return (await AsyncStorage.getItem(KEEP_KEY).catch(() => null)) === '1';
}

export function saveKeepIdentity(keep: boolean): Promise<void> {
  return AsyncStorage.setItem(KEEP_KEY, keep ? '1' : '0').catch(() => {});
}

async function savedIdentity(): Promise<Identity | null> {
  try {
    const saved = JSON.parse((await AsyncStorage.getItem(IDENTITY_KEY)) ?? 'null');
    return isIdentity(saved) ? saved : null;
  } catch {
    return null;
  }
}

/** The VPN Browser's module on the iPhone; missing in Expo Go. */
function iphoneModule(): any {
  try {
    return require('expo-modules-core').requireOptionalNativeModule('ConnectVpnProxy');
  } catch {
    return null;
  }
}

async function openIphone(identity: Identity): Promise<OpenResult> {
  const module = iphoneModule();
  if (module) {
    // Older apps send every private page to the VPN.
    if (typeof module.setDirectStores !== 'function') return { problem: 'app' };
    await module.setDirectStores(true);
  }
  return {
    session: {
      identity,
      userAgent: iphoneUserAgent(String(Platform.Version)),
      script: pageScript(identity, false),
    },
  };
}

async function openAndroid(identity: Identity): Promise<OpenResult> {
  if (!android) return { problem: 'app' };
  const { supported, chromeVersion } = await android.describe();
  if (!supported) return { problem: 'webview' };
  const userAgent = androidUserAgent(chromeVersion);
  const device = DEVICES[identity.device];
  // Everything from other identities goes before this one opens.
  await android.erase(identity.id);
  await android.prepare(identity.id, {
    userAgent,
    script: pageScript(identity, true),
    model: device.model,
    platformVersion: device.platformVersion,
    chromeVersion,
  });
  return { session: { identity, userAgent } };
}

/** `fresh`: a new identity even when the last one is kept. */
export function openPrivateSession(fresh: boolean): Promise<OpenResult> {
  return inTurn(async () => {
    await pause(CLOSE_DELAY_MS);
    const last = await savedIdentity();
    const reuse = !fresh && last && (await loadKeepIdentity());
    const identity = reuse ? last : newIdentity(last);
    // Saved first: if this fails the old identity is not opened again.
    await AsyncStorage.setItem(IDENTITY_KEY, JSON.stringify(identity));
    return Platform.OS === 'ios' ? openIphone(identity) : openAndroid(identity);
  });
}

/** The browser was closed: forget everything unless the identity is kept. */
export function closePrivateSession(): Promise<void> {
  return inTurn(async () => {
    await pause(CLOSE_DELAY_MS);
    if (Platform.OS === 'ios') {
      await iphoneModule()?.setDirectStores?.(false);
      return;
    }
    if (!android || (await loadKeepIdentity())) return;
    await android.erase(null);
  }).catch(() => {});
}
