// Apple call pushes ("VoIP" pushes) for iPhone builds signed with a paid Apple
// Developer account. They are the only way iOS rings an iPhone for a call
// after the app was closed: iOS starts the app in the background and the
// native side shows the iPhone's call screen at once
// (modules/connect-ios-background/ios/ConnectVoipPush.swift). What the user
// does on that screen reaches the app in iosCallScreen.ts.
//
// This file gives the server the iPhone's address for those pushes. It goes
// into the same list as the ordinary push addresses (notification/token/
// register), marked with a prefix so the server sends only call pushes to it:
//
//   apnsvoip:<address in hex>;<this phone's ordinary push address>
//
// The second part lets the server leave out the ordinary "incoming call"
// notification for this phone, which would show beside the call screen.
//
// Builds for Sideloadly (no Apple push), Android and Expo Go: every function
// here does nothing.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { onVoipPushToken, readVoipPushToken, voipPushEnabled } from './iosBackground';

export const VOIP_TOKEN_PREFIX = 'apnsvoip:';

/** What was last registered with the server for this phone, exactly as sent. */
export const VOIP_TOKEN_STORAGE_KEY = 'voipPushToken';

// Apple answers within a second or two of the app's start.
const TOKEN_WAIT_MS = 6000;

type Send = (token: string) => Promise<unknown>;

export function voipDeviceToken(hex: string, pairedPushToken?: string | null): string {
  const paired = String(pairedPushToken || '').trim();
  return `${VOIP_TOKEN_PREFIX}${hex}${paired ? `;${paired}` : ''}`;
}

export function isVoipDeviceToken(token: string | null | undefined): boolean {
  return String(token || '').startsWith(VOIP_TOKEN_PREFIX);
}

async function waitForToken(waitMs: number): Promise<string | null> {
  const now = await readVoipPushToken();
  if (now || waitMs <= 0) return now;
  return new Promise((resolve) => {
    let done = false;
    let sub: { remove: () => void } | null = null;
    const finish = (value: string | null) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      sub?.remove();
      resolve(value);
    };
    const timer = setTimeout(() => finish(null), waitMs);
    sub = onVoipPushToken((token) => {
      if (token) finish(token);
    });
  });
}

/** The address to register, or null in a build without Apple call pushes. */
export async function getVoipDeviceToken(
  pairedPushToken?: string | null,
  waitMs = TOKEN_WAIT_MS,
): Promise<string | null> {
  if (!voipPushEnabled()) return null;
  const hex = await waitForToken(waitMs);
  return hex ? voipDeviceToken(hex, pairedPushToken) : null;
}

export async function storedVoipDeviceToken(): Promise<string | null> {
  try {
    return await AsyncStorage.getItem(VOIP_TOKEN_STORAGE_KEY);
  } catch {
    return null;
  }
}

/**
 * Registers this iPhone for call pushes. `register` and `unregister` send one
 * address to the server as the signed-in account. Resolves with what was
 * registered, or null when there is nothing to register.
 */
export async function registerVoipToken(
  register: Send,
  unregister: Send,
  pairedPushToken?: string | null,
): Promise<string | null> {
  const next = await getVoipDeviceToken(pairedPushToken);
  if (!next) return null;
  const previous = await storedVoipDeviceToken();
  if (previous && previous !== next) {
    await unregister(previous).catch(() => {});
  }
  await register(next);
  await AsyncStorage.setItem(VOIP_TOKEN_STORAGE_KEY, next).catch(() => {});
  return next;
}

/** Signing out: this account's calls no longer ring here. Never throws. */
export async function unregisterVoipToken(unregister: Send): Promise<void> {
  const stored = await storedVoipDeviceToken();
  if (!stored) return;
  await unregister(stored).catch(() => {});
}

let watching = false;

/** Apple can change the address while the app runs: `onChange` registers again. */
export function watchVoipTokenChanges(onChange: () => void): void {
  if (watching || !voipPushEnabled()) return;
  watching = true;
  onVoipPushToken((token) => {
    if (token) onChange();
  });
}
