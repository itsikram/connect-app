/**
 * The native Agora engine (react-native-agora) in calls, Android only.
 *
 * Calls run in the WebView engine (AgoraWebEngine + lib/agoraWebHtml): it
 * opens the microphone and the camera, publishes them and plays the other
 * side's voice. On Android that WebView could not show the other side's
 * video: once their video played in the page, the whole WebView stopped
 * drawing on some phones (2.3.4 to 2.3.8: an empty call screen with my own
 * camera gone too, while both voices kept working). A hardware layer, no
 * layer, and drawing their video on a canvas all failed the same way.
 *
 * So in Android video calls this engine joins the call's channel as an extra,
 * silent user and draws the other side's camera and shared screen natively
 * (components/call/NativeRemoteVideo, under the see-through call page); the
 * page stops receiving their video ("native" remote video in agoraWebHtml).
 *
 * The same connection publishes my shared screen (lib/screenShare). Its uid
 * is my screen-share uid: the web app and the call page never count that uid
 * as the other person joining or leaving, and only show it as a screen while
 * it publishes video.
 *
 * It never touches the microphone or the camera: its audio is disabled, its
 * camera capture is off, and it publishes nothing but a shared screen.
 */
import { NativeModules, Platform, TurboModuleRegistry } from 'react-native';
import { fetchAgoraToken, prefetchAgoraJoin } from './agoraJoin';
import { loadAgoraNg } from './agoraNg';

export const SCREEN_SHARE_UID_BASE = 2 ** 31;

export function screenShareUidFor(uid: number): number {
  return SCREEN_SHARE_UID_BASE + (Math.abs(Number(uid) || 0) % SCREEN_SHARE_UID_BASE);
}

export function isScreenShareUid(uid: unknown): boolean {
  return typeof uid === 'number' && uid >= SCREEN_SHARE_UID_BASE;
}

/** react-native-agora's native module is in this build. */
export function hasNativeAgora(): boolean {
  try {
    const turbo = (TurboModuleRegistry as any)?.get?.('AgoraRtcNg');
    return !!(turbo || NativeModules.AgoraRtcNg);
  } catch (_) {
    return !!NativeModules.AgoraRtcNg;
  }
}

/** Android video calls show the other side's video with this engine. */
export function canShowRemoteVideoNatively(): boolean {
  return Platform.OS === 'android' && hasNativeAgora();
}

// Agora enum values used here (react-native-agora 4.x).
const CHANNEL_PROFILE_COMMUNICATION = 0;
const CLIENT_ROLE_BROADCASTER = 1;
const VIDEO_SOURCE_SCREEN = 2;
const CONNECTION_STATE_FAILED = 5;
export const REMOTE_VIDEO_UNKNOWN = -1;
export const REMOTE_VIDEO_STOPPED = 0;
export const REMOTE_VIDEO_STARTING = 1;
export const REMOTE_VIDEO_DECODING = 2;
export const REMOTE_VIDEO_FROZEN = 3;
export const REMOTE_VIDEO_FAILED = 4;

/** Their video is coming in (or just paused): keep its view on screen. */
export function remoteVideoShowing(state: number): boolean {
  return state === REMOTE_VIDEO_STARTING || state === REMOTE_VIDEO_DECODING || state === REMOTE_VIDEO_FROZEN;
}

// Joining normally takes a second or two.
const JOIN_TIMEOUT_MS = 20000;

/** Uids arrive as unsigned 32-bit numbers; never compare a negative one. */
function u32(uid: unknown): number {
  return (Number(uid) || 0) >>> 0;
}

function errorText(error: any): string {
  return String((error && (error.message || error.code)) || error || 'unknown error');
}

// ---------------------------------------------------------------------------
// State

/** What the calls want from this engine. */
type Want = { channelName: string; myUid: number; view: boolean; share: boolean };
let want: Want | null = null;

/** The connection as it is. */
type Live = {
  id: number;
  channelName: string;
  /** My camera uid (the WebView's user); its video is never received here. */
  myUid: number;
  /** This connection's uid: my screen-share uid. */
  uid: number;
  joined: boolean;
  /** Applied: receiving their video. */
  view: boolean;
  /** Applied: capturing and publishing my screen. */
  share: boolean;
};
let live: Live | null = null;
let liveSeq = 0;
let engine: any = null;
let handler: any = null;
let joinTimer: ReturnType<typeof setTimeout> | null = null;

type Remote = { uid: number; state: number; frames: boolean; size: string; seq: number };
const remotes = new Map<number, Remote>();
let remoteSeq = 0;

/** Why showing their video natively gave up in this call (the page shows it instead). */
let viewFailure: string | null = null;
let viewFailedChannel: string | null = null;

const eventLog: string[] = [];

function log(text: string) {
  const t = new Date();
  const stamp = `${String(t.getMinutes()).padStart(2, '0')}:${String(t.getSeconds()).padStart(2, '0')}`;
  eventLog.push(`${stamp} ${text}`);
  if (eventLog.length > 12) eventLog.splice(0, eventLog.length - 12);
  // In release builds too: a handful of lines per call, read with logcat.
  console.log('[nativeCallEngine]', text);
}

// ---------------------------------------------------------------------------
// What the call screen sees

export type NativeRemoteVideo = {
  /** The call this engine shows video for (null: not in use for video). */
  channelName: string | null;
  joined: boolean;
  /** Gave up in the call `failedChannel`: the page shows their video instead. */
  failed: string | null;
  failedChannel: string | null;
  /** Their camera: uid and RemoteVideoState (REMOTE_VIDEO_UNKNOWN before any). */
  cameraUid: number | null;
  cameraState: number;
  /** A frame of their camera was decoded during this call. */
  cameraFrames: boolean;
  /** Their shared screen, the same way. */
  screenUid: number | null;
  screenState: number;
  /** Recent engine events, for the call diagnostics. */
  log: string[];
};

function pickRemote(test: (uid: number) => boolean): Remote | null {
  let best: Remote | null = null;
  remotes.forEach((r) => {
    if (!test(r.uid)) return;
    // Prefer one with video coming in; otherwise the latest to show up.
    const score = (x: Remote) => (remoteVideoShowing(x.state) ? 1e9 : 0) + x.seq;
    if (!best || score(r) > score(best)) best = r;
  });
  return best;
}

function snapshot(): NativeRemoteVideo {
  const viewing = !!want?.view;
  const channelName = viewing ? want!.channelName : null;
  const mine = live;
  const camera = viewing && mine
    ? pickRemote((uid) => !isScreenShareUid(uid) && uid !== mine.myUid)
    : null;
  const screen = viewing && mine
    ? pickRemote((uid) => isScreenShareUid(uid) && uid !== mine.uid)
    : null;
  return {
    channelName,
    joined: !!(viewing && mine?.joined && mine.view),
    failed: viewFailure,
    failedChannel: viewFailure ? viewFailedChannel : null,
    cameraUid: camera ? camera.uid : null,
    cameraState: camera ? camera.state : REMOTE_VIDEO_UNKNOWN,
    cameraFrames: !!camera?.frames,
    screenUid: screen ? screen.uid : null,
    screenState: screen ? screen.state : REMOTE_VIDEO_UNKNOWN,
    log: eventLog.slice(),
  };
}

type Listener = (state: NativeRemoteVideo) => void;
const listeners = new Set<Listener>();

function notify() {
  const s = snapshot();
  listeners.forEach((l) => {
    try {
      l(s);
    } catch (_) {}
  });
}

export function getNativeRemoteVideo(): NativeRemoteVideo {
  return snapshot();
}

export function onNativeRemoteVideo(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

// ---------------------------------------------------------------------------
// Screen capture (lib/screenShare drives it)

let shareParams: any = null;
type CaptureListener = (videoState: number, reason: number) => void;
let captureListener: CaptureListener | null = null;

/** LocalVideoStreamState changes of my screen capture. */
export function setScreenCaptureListener(listener: CaptureListener | null): void {
  captureListener = listener;
}

// ---------------------------------------------------------------------------
// Bringing the connection to what is wanted, one step at a time

let queue: Promise<void> = Promise.resolve();

function schedule(): Promise<void> {
  queue = queue.then(reconcile).catch((error) => {
    log(`reconcile failed: ${errorText(error)}`);
  });
  return queue;
}

function channelOptions(view: boolean, share: boolean) {
  return {
    clientRoleType: CLIENT_ROLE_BROADCASTER,
    publishCameraTrack: false,
    publishMicrophoneTrack: false,
    publishScreenCaptureVideo: share,
    publishScreenTrack: share,
    publishScreenCaptureAudio: false,
    autoSubscribeAudio: false,
    autoSubscribeVideo: view,
  };
}

async function reconcile(): Promise<void> {
  const w = want;
  if (!w || (!w.view && !w.share)) {
    teardown();
    return;
  }
  if (live && (live.channelName !== w.channelName || live.myUid !== w.myUid)) teardown();
  if (!live) {
    await connect(w);
    return;
  }
  apply();
}

function clearJoinTimer() {
  if (joinTimer) clearTimeout(joinTimer);
  joinTimer = null;
}

function teardown() {
  clearJoinTimer();
  const e = engine;
  const h = handler;
  const wasSharing = !!live?.share;
  const had = !!live || !!e;
  engine = null;
  handler = null;
  live = null;
  remotes.clear();
  if (e) {
    try { e.stopScreenCapture?.(); } catch (_) {}
    try { e.leaveChannel?.(); } catch (_) {}
    try { if (h) e.unregisterEventHandler?.(h); } catch (_) {}
    try { e.release?.(); } catch (_) {}
  }
  if (had) log('left');
  if (wasSharing) {
    // lib/screenShare tidies up its state as for a stop from the system.
    const l = captureListener;
    setTimeout(() => { try { l?.(0, -1); } catch (_) {} }, 0);
  }
  notify();
}

/** Showing their video natively failed for this call: hand it to the page. */
function failView(reason: string) {
  log(`failed: ${reason}`);
  if (want?.view) {
    viewFailure = reason;
    viewFailedChannel = want.channelName;
    want.view = false;
  }
  // A shared screen goes down with the connection (lib/screenShare is told).
  if (want) want.share = false;
  teardown();
}

/** Never open the camera here (the call page owns it) and never receive my own camera back. */
function prepareViewing(e: any, l: Live) {
  try { e.enableLocalVideo?.(false); } catch (_) {}
  try { e.setSubscribeVideoBlocklist?.([l.myUid], 1); } catch (_) {}
}

function startCapture(e: any): boolean {
  try {
    const started = e.startScreenCapture(shareParams);
    if (typeof started === 'number' && started < 0) throw new Error(`startScreenCapture failed (${started})`);
    return true;
  } catch (error) {
    log(`screen capture failed: ${errorText(error)}`);
    if (want) want.share = false;
    return false;
  }
}

async function connect(w: Want): Promise<void> {
  const id = ++liveSeq;
  const uid = screenShareUidFor(w.myUid);
  live = { id, channelName: w.channelName, myUid: u32(w.myUid), uid, joined: false, view: false, share: false };
  remotes.clear();
  notify();
  let creds;
  try {
    // Usually fetched while the call rang (prepareNativeRemoteVideo).
    creds = await prefetchAgoraJoin(w.channelName, uid);
  } catch (error) {
    if (live?.id !== id) return;
    failView(`token: ${errorText(error)}`);
    return;
  }
  if (live?.id !== id) return;
  const cur = want;
  if (!cur || (!cur.view && !cur.share) || cur.channelName !== w.channelName) {
    // Not wanted any more (the call ended while the token came).
    teardown();
    return;
  }
  try {
    // Set up while the call rang, when it was (prepareNativeRemoteVideo).
    const e = takeWarmEngine(creds.appId) || createEngine(creds.appId);
    engine = e;
    handler = makeHandler(id);
    e.registerEventHandler(handler);
    const l = live;
    if (cur.view) prepareViewing(e, l);
    // My screen starts before joining, as screen sharing always did.
    const share = cur.share ? startCapture(e) : false;
    const view = cur.view;
    const joined = e.joinChannel(creds.token, w.channelName, uid, channelOptions(view, share));
    if (typeof joined === 'number' && joined < 0) throw new Error(`joinChannel failed (${joined})`);
    l.view = view;
    l.share = share;
    log(`joining as ${uid}${view ? ' (video)' : ''}${share ? ' (screen)' : ''}`);
    clearJoinTimer();
    joinTimer = setTimeout(() => {
      joinTimer = null;
      if (live?.id === id && !live.joined) failView('join timed out');
    }, JOIN_TIMEOUT_MS);
    notify();
  } catch (error) {
    if (live?.id !== id) return;
    failView(errorText(error));
  }
}

/**
 * Creates and initializes the engine (react-native-agora allows one per app)
 * with audio and camera capture off: the call page owns both.
 */
function createEngine(appId: string): any {
  // Loaded only here: react-native-agora is missing in Expo Go and on web.
  const agora = loadAgoraNg();
  if (!agora) throw new Error('react-native-agora unavailable');
  const create = agora.createAgoraRtcEngine || agora.default;
  const e = create();
  const init = e.initialize({ appId, channelProfile: CHANNEL_PROFILE_COMMUNICATION });
  if (typeof init === 'number' && init < 0) throw new Error(`initialize failed (${init})`);
  // The call's audio is the WebView's: keep this engine away from the
  // microphone and the audio session entirely.
  try { e.disableAudio?.(); } catch (_) {}
  // The camera is the call page's: capture stays off from the start.
  try { e.enableLocalVideo?.(false); } catch (_) {}
  e.enableVideo?.();
  return e;
}

/**
 * An engine created while a call rang, not joined yet: answering then only
 * has to join (creating it takes a few hundred ms on slower phones).
 */
let warm: { engine: any; appId: string; channelName: string } | null = null;
let warmSeq = 0;

function takeWarmEngine(appId: string): any {
  const w = warm;
  warm = null;
  if (!w) return null;
  if (w.appId === appId) return w.engine;
  try { w.engine.release?.(); } catch (_) {}
  return null;
}

function releaseWarmEngine() {
  const w = warm;
  warm = null;
  // Never the engine of a live connection (the SDK has one instance).
  if (w && w.engine !== engine) {
    try { w.engine.release?.(); } catch (_) {}
  }
}

/**
 * A video call is ringing (either side): fetch this engine's token and set
 * the engine up now, so their video shows sooner once the call connects.
 * Joins nothing.
 */
export function prepareNativeRemoteVideo({ channelName, myUid }: { channelName: string; myUid: number }): void {
  if (!canShowRemoteVideoNatively() || !channelName) return;
  const seq = ++warmSeq;
  prefetchAgoraJoin(channelName, screenShareUidFor(myUid))
    .then((creds) => {
      // Superseded, already connecting, or already set up.
      if (seq !== warmSeq || engine || live || warm) return;
      try {
        warm = { engine: createEngine(creds.appId), appId: creds.appId, channelName };
        log('engine ready');
      } catch (error) {
        log(`engine setup failed: ${errorText(error)}`);
      }
    })
    .catch(() => {});
}

/** The call that rang is over without the engine being used: free it. */
export function discardPreparedNativeRemoteVideo(channelName?: string | null): void {
  warmSeq++;
  if (!warm || (channelName && warm.channelName !== channelName)) return;
  releaseWarmEngine();
}

/** The connection exists: turn viewing / my screen on or off on it. */
function apply() {
  const e = engine;
  const l = live;
  const w = want;
  if (!e || !l || !w) return;
  let changed = false;
  if (w.view && !l.view) {
    prepareViewing(e, l);
    l.view = true;
    changed = true;
  } else if (!w.view && l.view) {
    l.view = false;
    remotes.clear();
    changed = true;
  }
  if (w.share && !l.share) {
    l.share = startCapture(e);
    changed = changed || l.share;
  } else if (!w.share && l.share) {
    try { e.stopScreenCapture?.(); } catch (_) {}
    l.share = false;
    changed = true;
  }
  if (changed && l.joined) {
    try {
      e.updateChannelMediaOptions(channelOptions(l.view, l.share));
    } catch (error) {
      log(`update options failed: ${errorText(error)}`);
    }
  }
  notify();
}

function renewToken(id: number) {
  const l = live;
  if (!l || l.id !== id) return;
  fetchAgoraToken(l.channelName, l.uid)
    .then((next) => {
      if (live?.id === id) engine?.renewToken?.(next.token);
    })
    .catch(() => {});
}

function trackRemote(uid: number): Remote {
  let r = remotes.get(uid);
  if (!r) {
    r = { uid, state: REMOTE_VIDEO_UNKNOWN, frames: false, size: '', seq: ++remoteSeq };
    remotes.set(uid, r);
  }
  return r;
}

function makeHandler(id: number) {
  const current = () => (live && live.id === id ? live : null);
  return {
    onJoinChannelSuccess: () => {
      const l = current();
      if (!l) return;
      l.joined = true;
      clearJoinTimer();
      log('joined');
      // Viewing / sharing may have changed while it joined.
      try { engine?.updateChannelMediaOptions(channelOptions(l.view, l.share)); } catch (_) {}
      notify();
    },
    onRejoinChannelSuccess: () => {
      const l = current();
      if (!l) return;
      l.joined = true;
      log('rejoined');
      notify();
    },
    onUserJoined: (_c: unknown, remoteUid: number) => {
      const l = current();
      if (!l) return;
      const uid = u32(remoteUid);
      if (uid === l.myUid) {
        // My own camera (the call page): never received here.
        try { engine?.muteRemoteVideoStream?.(uid, true); } catch (_) {}
        return;
      }
      trackRemote(uid);
      log(`user ${uid} joined`);
      notify();
    },
    onUserOffline: (_c: unknown, remoteUid: number, reason: number) => {
      const l = current();
      if (!l) return;
      const uid = u32(remoteUid);
      if (!remotes.delete(uid)) return;
      log(`user ${uid} left (${reason})`);
      notify();
    },
    onRemoteVideoStateChanged: (_c: unknown, remoteUid: number, state: number, reason: number) => {
      const l = current();
      if (!l) return;
      const uid = u32(remoteUid);
      if (uid === l.myUid) return;
      const r = trackRemote(uid);
      r.state = state;
      if (state === REMOTE_VIDEO_DECODING) r.frames = true;
      log(`video ${uid} state ${state} reason ${reason}`);
      notify();
    },
    onFirstRemoteVideoFrame: (_c: unknown, remoteUid: number, width: number, height: number) => {
      const l = current();
      if (!l) return;
      const uid = u32(remoteUid);
      if (uid === l.myUid) return;
      const r = trackRemote(uid);
      r.frames = true;
      r.size = `${width}x${height}`;
      log(`first frame ${uid} ${r.size}`);
      notify();
    },
    onConnectionStateChanged: (_c: unknown, state: number, reason: number) => {
      const l = current();
      if (!l) return;
      log(`connection ${state} reason ${reason}`);
      if (state === CONNECTION_STATE_FAILED) failView(`connection failed (${reason})`);
    },
    onTokenPrivilegeWillExpire: () => renewToken(id),
    onRequestToken: () => renewToken(id),
    onLocalVideoStateChanged: (source: number, videoState: number, reason: number) => {
      if (!current() || source !== VIDEO_SOURCE_SCREEN) return;
      try { captureListener?.(videoState, reason); } catch (_) {}
    },
    onError: (err: number, msg: string) => {
      if (!current()) return;
      log(`error ${err}${msg ? ` ${msg}` : ''}`);
    },
  };
}

// ---------------------------------------------------------------------------
// The video call screen

/**
 * Starts showing the other side's video for this call (Android). Returns
 * false where it cannot (the page shows their video then).
 */
export function startNativeRemoteVideo({ channelName, myUid }: { channelName: string; myUid: number }): boolean {
  if (!canShowRemoteVideoNatively() || !channelName) return false;
  if (viewFailedChannel !== channelName) {
    viewFailure = null;
    viewFailedChannel = null;
  } else if (viewFailure) {
    // It already failed in this call; the page shows their video.
    return false;
  }
  if (want && want.channelName === channelName && u32(want.myUid) === u32(myUid)) {
    want.view = true;
  } else {
    want = { channelName, myUid, view: true, share: false };
  }
  schedule();
  return true;
}

/** The call ended (or the page took over): stop receiving their video. */
export function stopNativeRemoteVideo(channelName?: string | null): void {
  if (!want || (channelName && want.channelName !== channelName)) return;
  want.view = false;
  schedule();
}

/** The call is over: forget a failure, so the next call tries again. */
export function resetNativeRemoteVideo(): void {
  viewFailure = null;
  viewFailedChannel = null;
  notify();
}

// ---------------------------------------------------------------------------
// Screen sharing (lib/screenShare)

/**
 * Captures and publishes my screen into the call's channel. Resolves true
 * once the capture was started (Android shows its own consent dialog; the
 * capture listener reports the outcome).
 */
export async function startNativeScreenShare({ channelName, myUid, params }: { channelName: string; myUid: number; params: any }): Promise<boolean> {
  shareParams = params;
  if (want && want.channelName === channelName && u32(want.myUid) === u32(myUid)) {
    want.share = true;
  } else {
    want = { channelName, myUid, view: false, share: true };
  }
  await schedule();
  return !!(live && live.share && want?.share);
}

export function stopNativeScreenShare(): void {
  if (!want) return;
  want.share = false;
  schedule();
}
