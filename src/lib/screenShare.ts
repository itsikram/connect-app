/**
 * Screen sharing in calls (Expo app).
 *
 * Calls run the Agora Web SDK inside a WebView (AgoraWebEngine), and
 * Android's WebView has no getDisplayMedia, so the page cannot capture the
 * screen. On Android the screen goes out from react-native-agora's native
 * engine instead (lib/nativeCallEngine, with Agora's screen-sharing
 * extension, which runs the MediaProjection foreground service): a second
 * Agora user in the same channel, uid `screenShareUidFor(myUid)`, that only
 * publishes the screen (no microphone, no camera). In video calls that user
 * is already in the channel, showing the other side's video, and the screen
 * is published on that same connection.
 *
 * Every uid at or above 2^31 is a screen share (camera uids are 31-bit
 * hashes, see agoraUid.ts); the web app uses the same rule. The engine page
 * shows such a user as the big picture and never reports it as the other
 * person joining/leaving.
 *
 * NOTE: the native path can only be verified on a real device through an
 * EAS build (react-native-agora is not in Expo Go, and local Gradle builds
 * are impractical on this machine).
 */
import { DeviceEventEmitter, Platform } from 'react-native';
import {
  hasNativeAgora,
  setScreenCaptureListener,
  startNativeScreenShare,
  stopNativeScreenShare,
} from './nativeCallEngine';

export { SCREEN_SHARE_UID_BASE, isScreenShareUid, screenShareUidFor } from './nativeCallEngine';

// ---------------------------------------------------------------------------
// Native capture (Android)

/** Whether this device can share its screen (Android 5+ builds with the native Agora module). */
export function canShareScreen(): boolean {
  if (Platform.OS !== 'android') return false;
  if (typeof Platform.Version === 'number' && Platform.Version < 21) return false;
  return hasNativeAgora();
}

export const SCREEN_SHARE_UNSUPPORTED_MESSAGE =
  Platform.OS === 'ios'
    ? "Screen sharing from iPhone isn't available yet. You can still see screens others share."
    : "Screen sharing isn't available in this version of the app. Update Connect to share your screen; you can still see screens others share.";

export type ScreenShareState = 'idle' | 'starting' | 'sharing';

type Listener = (state: ScreenShareState, info?: { reason?: string }) => void;

// Agora enum values used below (react-native-agora 4.x).
const LOCAL_VIDEO_STATE_STOPPED = 0;
const LOCAL_VIDEO_STATE_CAPTURING = 1;
const LOCAL_VIDEO_STATE_FAILED = 3;
const CONTENT_HINT_DETAILS = 2;
// LocalVideoStreamReason values that mean the person refused / stopped it.
const REASON_NO_PERMISSION = 22; // ScreenCaptureNoPermission
const REASON_DEVICE_NO_PERMISSION = 2; // DeviceNoPermission
const REASON_PAUSED = 28;
const REASON_RESUMED = 29;

const CAPTURE_PARAMS = {
  captureVideo: true,
  captureAudio: false,
  videoParams: {
    dimensions: { width: 720, height: 1280 },
    frameRate: 15,
    bitrate: 0,
    contentHint: CONTENT_HINT_DETAILS,
  },
};

let state: ScreenShareState = 'idle';
let session = 0;
const listeners = new Set<Listener>();

function setState(next: ScreenShareState, info?: { reason?: string }) {
  state = next;
  listeners.forEach((l) => {
    try {
      l(next, info);
    } catch (_) {}
  });
}

export function getScreenShareState(): ScreenShareState {
  return state;
}

export function onScreenShareState(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

// What the native engine reports about my screen capture.
setScreenCaptureListener((videoState, reason) => {
  if (state === 'idle') return;
  if (videoState === LOCAL_VIDEO_STATE_CAPTURING) {
    if (reason !== REASON_PAUSED && reason !== REASON_RESUMED && state !== 'sharing') setState('sharing');
    return;
  }
  if (videoState === LOCAL_VIDEO_STATE_FAILED || videoState === LOCAL_VIDEO_STATE_STOPPED) {
    const refused = reason === REASON_NO_PERMISSION || reason === REASON_DEVICE_NO_PERMISSION;
    // Refused the system dialog, or stopped from the notification /
    // quick settings: tidy up.
    stopScreenShare(refused ? 'cancelled' : videoState === LOCAL_VIDEO_STATE_FAILED ? 'failed' : 'stopped');
  }
});

/** Stops my screen share (the Stop button, the call ending). */
export function stopScreenShare(reason = 'stopped'): void {
  session += 1;
  const was = state;
  stopNativeScreenShare();
  if (was !== 'idle') setState('idle', { reason });
}

/**
 * Starts sharing my screen into `channelName` (the call's channel). Android
 * shows its own "Start recording or casting?" dialog; cancelling it ends in
 * state 'idle' with reason 'cancelled'.
 */
export async function startScreenShare({ channelName, myUid }: { channelName: string; myUid: number }): Promise<boolean> {
  if (!canShareScreen()) {
    setState('idle', { reason: 'unsupported' });
    return false;
  }
  if (state !== 'idle') return state === 'sharing';
  const mySession = ++session;
  const stale = () => mySession !== session;
  setState('starting');
  try {
    const started = await startNativeScreenShare({ channelName, myUid, params: CAPTURE_PARAMS });
    if (stale()) return false;
    if (!started) throw new Error('screen capture did not start');
    return true;
  } catch (error: any) {
    if (stale()) return false;
    console.warn('[screenShare] start failed', error?.message || error);
    session += 1;
    stopNativeScreenShare();
    setState('idle', { reason: 'failed' });
    return false;
  }
}

// ---------------------------------------------------------------------------
// Coordination between the call screens, the chat menu and the request popup.

export type ScreenShareCallEntry = {
  kind: 'audio' | 'video';
  peerId: string;
  channelName: string;
  /** Share into this call (now, or as soon as it connects). */
  share: () => void;
};

const activeCalls = new Map<string, ScreenShareCallEntry>();

export function registerScreenShareCall(entry: ScreenShareCallEntry): () => void {
  activeCalls.set(entry.kind, entry);
  return () => {
    if (activeCalls.get(entry.kind) === entry) activeCalls.delete(entry.kind);
  };
}

export function findScreenShareCallWith(peerId?: string | null): ScreenShareCallEntry | null {
  if (!peerId) return null;
  for (const entry of activeCalls.values()) {
    if (String(entry.peerId) === String(peerId)) return entry;
  }
  return null;
}

// "Share screen" pressed for someone I am not in a call with: the call is
// started and shares once it is registered and connected.
let pendingShare: { peerId: string; until: number } | null = null;

export function setPendingShare(peerId: string): void {
  pendingShare = { peerId: String(peerId), until: Date.now() + 90 * 1000 };
}

export function takePendingShare(peerId?: string | null): boolean {
  if (!pendingShare || !peerId || pendingShare.peerId !== String(peerId)) return false;
  const ok = pendingShare.until > Date.now();
  pendingShare = null;
  return ok;
}

// I asked someone to share and they accepted: answer their call for me.
const expectedCalls = new Map<string, number>();

export function expectScreenShareCall(peerId: string, ms = 2 * 60 * 1000): void {
  expectedCalls.set(String(peerId), Date.now() + ms);
}

export function consumeExpectedScreenShareCall(peerId?: string | null): boolean {
  if (!peerId) return false;
  const key = String(peerId);
  const until = expectedCalls.get(key);
  expectedCalls.delete(key);
  return !!until && until > Date.now();
}

export const SCREEN_SHARE_EVENTS = {
  /** { peerId, peerName?, peerPic?, channelName? } — ask peer to share their screen. */
  REQUEST: 'connect:screen-share-request',
  /** { peerId, peerName?, peerPic? } — share my screen with peer. */
  SHARE_WITH: 'connect:screen-share-with',
} as const;

export type ScreenShareRequestDetail = {
  peerId: string;
  peerName?: string;
  peerPic?: string;
  channelName?: string | null;
};

export function requestScreenShare(detail: ScreenShareRequestDetail): void {
  if (!detail?.peerId) return;
  DeviceEventEmitter.emit(SCREEN_SHARE_EVENTS.REQUEST, detail);
}

export function shareScreenWith(detail: ScreenShareRequestDetail): void {
  if (!detail?.peerId) return;
  DeviceEventEmitter.emit(SCREEN_SHARE_EVENTS.SHARE_WITH, detail);
}
