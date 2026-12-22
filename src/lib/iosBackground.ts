// iPhone builds without Apple push (sideloaded with a free Apple ID) only learn
// about messages and calls through the live connection to the server, so the
// app must keep running in the background. This file reaches the two native
// parts in modules/connect-ios-background:
//   ConnectKeepAlive  plays silence (mixed with other apps) while Connect is in
//                     the background, which iOS allows apps with the "audio"
//                     background mode to do, so the connection stays open.
//   ConnectCallKit    the iPhone's own incoming call screen. In a build signed
//                     with a paid Apple Developer account it also receives
//                     Apple call pushes, which ring after the app was closed
//                     (see iosVoipPush.ts).
// Both are missing in Expo Go, on Android and in builds made before them: every
// function here then does nothing.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform } from 'react-native';

type Subscription = { remove: () => void };

type KeepAliveModule = {
  setEnabled(enabled: boolean): void;
  setInCall(busy: boolean): void;
  getState(): Promise<{
    enabled: boolean;
    inBackground: boolean;
    playing: boolean;
    category: string;
    inCall: boolean;
    restarts: number;
  }>;
};

export type CallKitEndReason =
  | 'remote'
  | 'unanswered'
  | 'answeredElsewhere'
  | 'declinedElsewhere'
  | 'failed';

/** A call that arrived as an Apple call push, with what the push said about it. */
export type PushedCall = {
  id: string;
  state: 'ringing' | 'answered' | 'declined';
  type?: string;
  channelName?: string;
  callerId?: string;
  callerName?: string;
  callerProfilePic?: string;
  isAudio?: string;
  ringtoneId?: string;
  accountId?: string;
};

type CallKitModule = {
  isSupported(): boolean;
  // Missing in builds made before Apple call pushes.
  voipEnabled?: () => boolean;
  voipToken?: () => Promise<string>;
  pushedCalls?: () => Promise<PushedCall[]>;
  reportIncomingCall(id: string, callerName: string, hasVideo: boolean): Promise<boolean>;
  endCall(id: string, reason: CallKitEndReason): Promise<boolean>;
  reportConnected(id: string): Promise<boolean>;
  activeCallIds(): Promise<string[]>;
  addListener(event: 'onAnswer', listener: (e: { id: string }) => void): Subscription;
  addListener(event: 'onEnd', listener: (e: { id: string; answered: boolean }) => void): Subscription;
  addListener(event: 'onMute', listener: (e: { id: string; muted: boolean }) => void): Subscription;
  addListener(event: 'onReset', listener: (e: { ids: string[] }) => void): Subscription;
  addListener(event: 'onPushedCall', listener: (e: PushedCall) => void): Subscription;
  addListener(event: 'onPushedCallTimeout', listener: (e: { id: string }) => void): Subscription;
  addListener(event: 'onVoipToken', listener: (e: { token: string }) => void): Subscription;
};

// Loaded on first use, not at import: tests and Android never touch them.
let loaded = false;
let keepAliveNative: KeepAliveModule | null = null;
let callKitNative: CallKitModule | null = null;
let sideloadBuild = false;

function load(): void {
  if (loaded) return;
  loaded = true;
  if (Platform.OS !== 'ios') return;
  try {
    const Constants = require('expo-constants').default;
    sideloadBuild = Constants?.expoConfig?.extra?.sideload === true;
    // Expo Go has none of this app's native code.
    const expoGo = Constants?.appOwnership === 'expo' || Constants?.executionEnvironment === 'storeClient';
    if (expoGo) return;
    const { requireOptionalNativeModule } = require('expo-modules-core');
    keepAliveNative = requireOptionalNativeModule('ConnectKeepAlive');
    callKitNative = requireOptionalNativeModule('ConnectCallKit');
  } catch {
    keepAliveNative = null;
    callKitNative = null;
  }
}

/** An iPhone build that cannot receive Apple push notifications. */
export function isIosWithoutPush(): boolean {
  load();
  return sideloadBuild;
}

// ---------------------------------------------------------------- keep-alive

export function keepAliveAvailable(): boolean {
  load();
  return !!keepAliveNative && sideloadBuild;
}

/** Turns background running on or off (the "Stay connected" setting). */
export function setBackgroundKeepAlive(enabled: boolean): void {
  if (!keepAliveAvailable()) return;
  try {
    keepAliveNative!.setEnabled(enabled);
  } catch (error) {
    console.warn('[iosBackground] keep-alive could not change:', error);
  }
}

/** A Connect call started or ended: the call's audio must not be touched meanwhile. */
export function setBackgroundKeepAliveInCall(busy: boolean): void {
  if (!keepAliveAvailable()) return;
  try {
    keepAliveNative!.setInCall(busy);
  } catch {
    // An older build without it.
  }
}

// "Stay connected in the background" (Settings › Notifications, this iPhone
// only). On unless turned off; only while someone is signed in.
const STAY_CONNECTED_OFF_KEY = 'connect.iosStayConnected.off';

export async function getStayConnected(): Promise<boolean> {
  try {
    return (await AsyncStorage.getItem(STAY_CONNECTED_OFF_KEY)) !== '1';
  } catch {
    return true;
  }
}

export async function setStayConnected(on: boolean, signedIn = true): Promise<void> {
  try {
    if (on) await AsyncStorage.removeItem(STAY_CONNECTED_OFF_KEY);
    else await AsyncStorage.setItem(STAY_CONNECTED_OFF_KEY, '1');
  } catch {
    // Still applied below for this run of the app.
  }
  setBackgroundKeepAlive(on && signedIn);
}

/** Called when the signed-in account changes (App.tsx). */
export async function applyStayConnected(signedIn: boolean): Promise<void> {
  if (!keepAliveAvailable()) return;
  setBackgroundKeepAlive(signedIn && (await getStayConnected()));
}

export async function getBackgroundKeepAliveState() {
  load();
  if (!keepAliveNative) return null;
  try {
    return await keepAliveNative.getState();
  } catch {
    return null;
  }
}

// ------------------------------------------------------------------- CallKit

export function callKitAvailable(): boolean {
  load();
  if (!callKitNative) return false;
  try {
    return callKitNative.isSupported();
  } catch {
    return false;
  }
}

/** Shows the iPhone's incoming call screen. Resolves false if iOS refused it (Do Not Disturb, blocked). */
export async function showCallKitIncomingCall(
  callId: string,
  callerName: string,
  hasVideo: boolean,
): Promise<boolean> {
  if (!callKitAvailable() || !callId) return false;
  try {
    return await callKitNative!.reportIncomingCall(callId, callerName || 'Connect', hasVideo);
  } catch (error) {
    console.warn('[iosBackground] CallKit refused the call:', error);
    return false;
  }
}

/** Closes the iPhone call screen for this call, if it shows one. */
export async function endCallKitCall(callId: string | undefined, reason: CallKitEndReason = 'remote'): Promise<void> {
  load();
  if (!callKitNative || !callId) return;
  try {
    await callKitNative.endCall(callId, reason);
  } catch (error) {
    console.warn('[iosBackground] CallKit end failed:', error);
  }
}

export async function reportCallKitConnected(callId: string | undefined): Promise<void> {
  load();
  if (!callKitNative || !callId) return;
  try {
    await callKitNative.reportConnected(callId);
  } catch {
    // Not a CallKit call.
  }
}

export function onCallKitAnswer(listener: (callId: string) => void): Subscription | null {
  load();
  return callKitNative ? callKitNative.addListener('onAnswer', (e) => listener(e.id)) : null;
}

export function onCallKitEnd(listener: (callId: string, answered: boolean) => void): Subscription | null {
  load();
  return callKitNative ? callKitNative.addListener('onEnd', (e) => listener(e.id, e.answered)) : null;
}

export function onCallKitMute(listener: (callId: string, muted: boolean) => void): Subscription | null {
  load();
  return callKitNative ? callKitNative.addListener('onMute', (e) => listener(e.id, e.muted)) : null;
}

// ------------------------------------------------------- Apple call pushes

/** A build that gets Apple call pushes: a call rings even after the app was closed. */
export function voipPushEnabled(): boolean {
  load();
  if (!callKitNative || sideloadBuild || typeof callKitNative.voipEnabled !== 'function') return false;
  try {
    return callKitNative.voipEnabled() === true;
  } catch {
    return false;
  }
}

/** This iPhone's address for call pushes (hex), or null while Apple has not given one. */
export async function readVoipPushToken(): Promise<string | null> {
  if (!voipPushEnabled() || typeof callKitNative!.voipToken !== 'function') return null;
  try {
    const token = await callKitNative!.voipToken();
    return token ? String(token) : null;
  } catch {
    return null;
  }
}

/** Told when Apple gives this iPhone a new address for call pushes ('' = taken back). */
export function onVoipPushToken(listener: (token: string) => void): Subscription | null {
  if (!voipPushEnabled()) return null;
  return callKitNative!.addListener('onVoipToken', (e) => listener(String(e?.token || '')));
}

/**
 * Calls that arrived as a push and what happened to them before JavaScript
 * was running. Declined ones are handed over once.
 */
export async function takePushedCalls(): Promise<PushedCall[]> {
  if (!voipPushEnabled() || typeof callKitNative!.pushedCalls !== 'function') return [];
  try {
    const calls = await callKitNative!.pushedCalls();
    return Array.isArray(calls) ? calls : [];
  } catch {
    return [];
  }
}

export function onPushedCall(listener: (call: PushedCall) => void): Subscription | null {
  if (!voipPushEnabled()) return null;
  return callKitNative!.addListener('onPushedCall', listener);
}

/** A call from a push rang out without an answer and without word from the server. */
export function onPushedCallTimeout(listener: (callId: string) => void): Subscription | null {
  if (!voipPushEnabled()) return null;
  return callKitNative!.addListener('onPushedCallTimeout', (e) => listener(e.id));
}
