/**
 * Screen sharing in calls (Expo app).
 *
 * Calls run the Agora Web SDK inside a WebView (AgoraWebEngine), and
 * Android's WebView has no getDisplayMedia, so the page cannot capture the
 * screen. On Android the screen goes out from react-native-agora's native
 * engine instead (already in the build, with Agora's screen-sharing
 * extension, which runs the MediaProjection foreground service): a second
 * Agora user in the same channel, uid `screenShareUidFor(myUid)`, that only
 * publishes the screen (no microphone, no camera, subscribes to nothing).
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
import { DeviceEventEmitter, NativeModules, Platform, TurboModuleRegistry } from 'react-native';
import { fetchAgoraToken } from './agoraJoin';

export const SCREEN_SHARE_UID_BASE = 2 ** 31;

export function screenShareUidFor(uid: number): number {
  return SCREEN_SHARE_UID_BASE + (Math.abs(Number(uid) || 0) % SCREEN_SHARE_UID_BASE);
}

export function isScreenShareUid(uid: unknown): boolean {
  return typeof uid === 'number' && uid >= SCREEN_SHARE_UID_BASE;
}

// ---------------------------------------------------------------------------
// Native capture (Android)

function hasNativeAgora(): boolean {
  try {
    const turbo = (TurboModuleRegistry as any)?.get?.('AgoraRtcNg');
    return !!(turbo || NativeModules.AgoraRtcNg);
  } catch (_) {
    return !!NativeModules.AgoraRtcNg;
  }
}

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
const CHANNEL_PROFILE_COMMUNICATION = 0;
const CLIENT_ROLE_BROADCASTER = 1;
const VIDEO_SOURCE_SCREEN = 2;
const LOCAL_VIDEO_STATE_STOPPED = 0;
const LOCAL_VIDEO_STATE_CAPTURING = 1;
const LOCAL_VIDEO_STATE_FAILED = 3;
const CONTENT_HINT_DETAILS = 2;
// LocalVideoStreamReason values that mean the person refused / stopped it.
const REASON_NO_PERMISSION = 22; // ScreenCaptureNoPermission
const REASON_DEVICE_NO_PERMISSION = 2; // DeviceNoPermission
const REASON_PAUSED = 28;
const REASON_RESUMED = 29;

let engine: any = null;
let handler: any = null;
let state: ScreenShareState = 'idle';
let session = 0;
let current: { channelName: string; uid: number } | null = null;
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

function releaseEngine() {
  const e = engine;
  engine = null;
  current = null;
  if (!e) return;
  try { e.stopScreenCapture?.(); } catch (_) {}
  try { e.leaveChannel?.(); } catch (_) {}
  try { if (handler) e.unregisterEventHandler?.(handler); } catch (_) {}
  handler = null;
  try { e.release?.(); } catch (_) {}
}

/** Stops my screen share (the Stop button, the call ending). */
export function stopScreenShare(reason = 'stopped'): void {
  session += 1;
  const was = state;
  releaseEngine();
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
  const uid = screenShareUidFor(myUid);
  try {
    const creds = await fetchAgoraToken(channelName, uid);
    if (stale()) return false;
    // Loaded only here: requiring react-native-agora where the native module
    // is missing (Expo Go) throws.
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const agora = require('react-native-agora');
    const create = agora.createAgoraRtcEngine || agora.default;
    const e = create();
    engine = e;
    current = { channelName, uid };
    const init = e.initialize({
      appId: creds.appId,
      channelProfile: CHANNEL_PROFILE_COMMUNICATION,
    });
    if (typeof init === 'number' && init < 0) throw new Error(`initialize failed (${init})`);
    handler = {
      onLocalVideoStateChanged: (source: number, videoState: number, reason: number) => {
        if (stale() || source !== VIDEO_SOURCE_SCREEN) return;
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
      },
      onRequestToken: () => {
        if (stale() || !current) return;
        const { channelName: ch, uid: u } = current;
        fetchAgoraToken(ch, u).then((next) => { if (!stale()) engine?.renewToken?.(next.token); }).catch(() => {});
      },
      onTokenPrivilegeWillExpire: () => {
        if (stale() || !current) return;
        const { channelName: ch, uid: u } = current;
        fetchAgoraToken(ch, u).then((next) => { if (!stale()) engine?.renewToken?.(next.token); }).catch(() => {});
      },
      onError: (err: number, msg: string) => {
        if (__DEV__) console.warn('[screenShare] native error', err, msg);
      },
    };
    e.registerEventHandler(handler);
    // The call's audio is the WebView's: keep this engine away from the
    // microphone and the audio session entirely.
    try { e.disableAudio?.(); } catch (_) {}
    e.enableVideo?.();
    const started = e.startScreenCapture({
      captureVideo: true,
      captureAudio: false,
      videoParams: {
        dimensions: { width: 720, height: 1280 },
        frameRate: 15,
        bitrate: 0,
        contentHint: CONTENT_HINT_DETAILS,
      },
    });
    if (typeof started === 'number' && started < 0) throw new Error(`startScreenCapture failed (${started})`);
    if (stale()) return false;
    const joined = e.joinChannel(creds.token, channelName, uid, {
      clientRoleType: CLIENT_ROLE_BROADCASTER,
      publishScreenCaptureVideo: true,
      publishScreenTrack: true,
      publishCameraTrack: false,
      publishMicrophoneTrack: false,
      publishScreenCaptureAudio: false,
      autoSubscribeAudio: false,
      autoSubscribeVideo: false,
    });
    if (typeof joined === 'number' && joined < 0) throw new Error(`joinChannel failed (${joined})`);
    return true;
  } catch (error: any) {
    if (stale()) return false;
    console.warn('[screenShare] start failed', error?.message || error);
    session += 1;
    releaseEngine();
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
