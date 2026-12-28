import React, { type ComponentRef, forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { StyleSheet, View, ViewStyle } from 'react-native';
import { WebView, WebViewMessageEvent } from 'react-native-webview';
import { AGORA_LAN_HTML, AGORA_WEB_HTML } from '../lib/agoraWebHtml';
import { isLocalCall, onCallSignal, sendCallSignal } from '../lib/lan/line';
import { isSavingData, useDataSaver } from '../lib/dataSaver';
import { emitCaptionAudio } from '../lib/callCaptions';
import { writeChunk, type ChunkMessage } from '../lib/callRecordingFiles';
import { handlePageGone, handlePageRecordingState } from '../lib/callRecordingSession';
import { runInCallPage } from '../lib/callPageCommands';

export type AgoraJoinPayload = {
  appId: string;
  token: string;
  channelName: string;
  uid: number;
  isAudio: boolean;
  publishAudio?: boolean;
  /**
   * The caller joins while the call rings: camera published, microphone
   * open but held back until the other person joins (or a later join).
   */
  early?: boolean;
  /**
   * Who shows the other side's video: the page ('page', the default) or the
   * app's native engine ('native', Android video calls; the page then takes
   * none of their video and is see-through except for my camera).
   */
  remoteVideo?: 'native' | 'page';
};

export type AgoraEngineEvent =
  | { type: 'ready'; lan?: boolean }
  | { type: 'joined' }
  /** In the channel while the call still rings (the caller's early join). */
  | { type: 'early-joined' }
  /** Their video's first frame was decoded (call set-up timing). */
  | { type: 'first-frame'; uid: number }
  | { type: 'preview-ready' }
  | { type: 'left' }
  | { type: 'user-joined'; uid: number }
  | { type: 'user-published'; uid: number; mediaType: string }
  | { type: 'user-unpublished'; uid: number; mediaType?: string }
  | { type: 'user-left'; uid: number; reason?: string }
  | { type: 'local-rect'; shown: boolean; x: number; y: number; width: number; height: number }
  | { type: 'engine-reset' }
  | { type: 'network-quality'; uplink: number; downlink: number }
  | { type: 'connection-state'; state: string; reason?: string }
  | { type: 'token-will-expire' }
  | { type: 'audio-enabled' }
  /** In the channel, but the microphone would not start; the engine keeps retrying. */
  | { type: 'mic-unavailable'; message?: string }
  | { type: 'video-published' }
  /** The other side's shared screen started / stopped showing (a screen-share uid, see lib/screenShare). */
  | { type: 'screen-share'; on: boolean; uid?: number }
  /**
   * A call recording's state (see lib/agoraWebHtml's recordStart):
   * 'recording', 'stopping' (detail.reason), 'stopped' (detail: durationMs,
   * bytes, chunks, mimeType, ext, error) or 'failed' (detail.error).
   */
  | { type: 'rec-state'; id: string; state: 'recording' | 'stopping' | 'stopped' | 'failed'; detail?: any; again?: boolean }
  /** Diagnostics snapshot (only while the call screen has them turned on). */
  | { type: 'diag'; text: string }
  | { type: 'error'; message: string }
  | { type: 'log'; message: string };

export type AgoraWebEngineHandle = {
  join: (payload: AgoraJoinPayload) => void;
  /** channelName: the call it is for (a call on this Wi-Fi has its own page). */
  preview: (isAudio: boolean, channelName?: string) => void;
  leave: () => void;
  muteAudio: (muted: boolean) => void;
  enableAudio: () => void;
  resumeAudio: () => void;
  muteVideo: (muted: boolean) => void;
  switchCamera: () => void;
  republish?: () => void;
  renewToken: (token: string) => void;
  /** Drags my small camera view (gesture deltas from where the drag began). */
  dragLocal: (phase: 'start' | 'move' | 'end', dx?: number, dy?: number) => void;
  /** Any other page command (diagnostics: 'diag', 'renderMode'; live captions: 'captions'). */
  send: (cmd: { type: string; [key: string]: unknown }) => void;
};

// Loading the WebView and the Agora SDK takes a second or more; doing it
// while nobody is calling (shortly after the app opens) means an incoming or
// outgoing call connects straight away instead of waiting for it.
// Not in the first seconds, though: both engines (two web pages, each loading
// the SDK) used to start 3 s after sign-in, in the middle of the first scroll
// of the feed. The audio one waits a little, the video one longer; a call
// that comes sooner creates its engine at that moment, as before.
const PREWARM_AUDIO_DELAY_MS = 8000;
const PREWARM_VIDEO_DELAY_MS = 20000;

type Props = {
  visible: boolean;
  isAudio: boolean;
  /**
   * Audio sessions only: render the WebView fully visible (it sits behind the
   * call screen, which covers it). iOS can suspend microphone capture in a
   * WKWebView it does not consider visible; the working video call keeps its
   * WebView fully visible, so the audio call now does the same while its UI
   * is on screen.
   */
  foreground?: boolean;
  /** Load the engine ahead of the first call and keep it between calls. */
  prewarm?: boolean;
  /**
   * Audio sessions only: the page is showing video (the other side's shared
   * screen), so render it with Android's normal WebView drawing; a
   * software-layer WebView does not draw video.
   */
  showsVideo?: boolean;
  /** Diagnostics: force the Android WebView layer type. */
  layerOverride?: 'none' | 'hardware' | 'software';
  onEvent?: (event: AgoraEngineEvent) => void;
  style?: ViewStyle;
};

const AgoraWebEngine = forwardRef<AgoraWebEngineHandle, Props>(function AgoraWebEngine(
  { visible, isAudio, foreground = false, prewarm = false, showsVideo = false, layerOverride, onEvent, style },
  ref,
) {
  const webViewRef = useRef<WebView<{}>>(null);
  const holderRef = useRef<ComponentRef<typeof View>>(null);
  const readyRef = useRef(false);
  const pendingRef = useRef<any[]>([]);
  const onEventRef = useRef(onEvent);
  const [keptAlive, setKeptAlive] = useState(false);
  // Bumped to replace a WebView whose page process died.
  const [instance, setInstance] = useState(0);
  onEventRef.current = onEvent;

  // A call between two phones on one network without internet runs in its own
  // version of the page, without Agora. The call decides, before its first
  // command: from then on commands wait for the page that is coming.
  const [local, setLocal] = useState(false);
  const localRef = useRef(false);
  const choosePage = useCallback((channelName?: string) => {
    if (!channelName) return;
    const next = isLocalCall(channelName);
    if (next === localRef.current) return;
    localRef.current = next;
    readyRef.current = false;
    pendingRef.current = [];
    setLocal(next);
  }, []);

  useEffect(() => {
    if (visible) setKeptAlive(true);
  }, [visible]);

  useEffect(() => {
    if (!prewarm) return undefined;
    const timer = setTimeout(
      () => setKeptAlive(true),
      isAudio ? PREWARM_AUDIO_DELAY_MS : PREWARM_VIDEO_DELAY_MS,
    );
    return () => clearTimeout(timer);
  }, [prewarm, isAudio]);

  // The OS killed the page (memory pressure, or the app sat in the
  // background). The Agora session died with it: load a fresh page; its
  // "ready" event lets the call screen join again and resume the call.
  const onPageGone = useCallback(() => {
    readyRef.current = false;
    pendingRef.current = [];
    // A recording keeps what it had.
    handlePageGone();
    setInstance((n) => n + 1);
    onEventRef.current?.({ type: 'engine-reset' });
  }, []);

  const run = useCallback((cmd: Record<string, unknown>) => {
    const js = `window.__agoraHandle && window.__agoraHandle(${JSON.stringify(cmd)}); true;`;
    runInCallPage(holderRef.current, js, () => webViewRef.current?.injectJavaScript(js));
  }, []);

  const inject = useCallback((cmd: Record<string, unknown>) => {
    if (!readyRef.current) {
      pendingRef.current.push(cmd);
      return;
    }
    run(cmd);
  }, [run]);

  const flushPending = useCallback(() => {
    const queued = pendingRef.current;
    pendingRef.current = [];
    queued.forEach(run);
  }, [run]);

  useImperativeHandle(ref, () => ({
    join: (payload) => {
      choosePage(payload.channelName);
      inject({ type: 'join', lessData: !localRef.current && isSavingData(), ...payload });
    },
    preview: (audioOnly, channelName) => {
      choosePage(channelName);
      inject({ type: 'preview', isAudio: audioOnly, lessData: !localRef.current && isSavingData() });
    },
    leave: () => inject({ type: 'leave' }),
    muteAudio: (muted) => inject({ type: 'muteAudio', muted }),
    enableAudio: () => inject({ type: 'enableAudio' }),
    resumeAudio: () => inject({ type: 'resumeAudio' }),
    muteVideo: (muted) => inject({ type: 'muteVideo', muted }),
    switchCamera: () => inject({ type: 'switchCamera' }),
    republish: () => inject({ type: 'republish' }),
    renewToken: (token) => inject({ type: 'renewToken', token }),
    dragLocal: (phase, dx = 0, dy = 0) => inject({ type: 'dragLocal', phase, dx, dy }),
    send: (cmd) => inject(cmd),
  }), [inject, choosePage]);

  // What the other phone's page says. Lost while this page still loads: they
  // say hello again until they are answered.
  useEffect(() => {
    if (!local) return undefined;
    return onCallSignal((signal) => {
      if (readyRef.current) inject({ type: 'lanSignal', channelName: signal.channelName, data: signal.data, ip: signal.ip });
    });
  }, [local, inject]);

  // After the call: back to the usual page, loaded for the next one.
  useEffect(() => {
    if (visible || !local) return undefined;
    const timer = setTimeout(() => {
      localRef.current = false;
      readyRef.current = false;
      pendingRef.current = [];
      setLocal(false);
    }, 5000);
    return () => clearTimeout(timer);
  }, [visible, local]);

  // On or off mobile data during a call. A page still loading hears it with
  // the join or preview it waits for.
  const lessData = useDataSaver();
  useEffect(() => {
    if (readyRef.current && !localRef.current) inject({ type: 'lessData', lessData });
  }, [lessData, inject]);

  const onMessage = useCallback((event: WebViewMessageEvent) => {
    try {
      const data = JSON.parse(event.nativeEvent.data) as
        | AgoraEngineEvent
        | { type: 'caption-audio'; data?: string }
        | { type: 'lan-signal'; channelName?: string; data?: unknown }
        | ({ type: 'rec-chunk' } & ChunkMessage);
      // The other person's audio for live captions (several a second): straight
      // to lib/callCaptions, never through the call screen's event handler.
      if (data?.type === 'caption-audio') {
        emitCaptionAudio(data.data);
        return;
      }
      // For the other phone's page (a call on this Wi-Fi, without internet).
      if (data?.type === 'lan-signal') {
        if (localRef.current && data.channelName) sendCallSignal(data.channelName, data.data);
        return;
      }
      // A second of a call recording: into its file, then the page hears back
      // (it sends the next one only then, so memory stays flat).
      if ((data as any)?.type === 'rec-chunk') {
        const chunk = data as unknown as ChunkMessage;
        writeChunk(chunk).then(
          () => inject({ type: 'recordAck', id: chunk.id, seq: chunk.seq }),
          error => inject({ type: 'recordAck', id: chunk.id, seq: chunk.seq, error: String(error?.message || error) }),
        );
        return;
      }
      // A recording started or stopped: its file opens or closes here, so the
      // recording is saved whichever screen is showing.
      if (data?.type === 'rec-state') handlePageRecordingState(data);
      if (data?.type === 'ready') {
        // The page that is on its way out came up late.
        if (Boolean(data.lan) !== localRef.current) return;
        readyRef.current = true;
        flushPending();
      }
      onEventRef.current?.(data as AgoraEngineEvent);
    } catch (error) {
      console.warn('AgoraWebEngine: failed to parse message', error);
    }
  }, [flushPending, inject]);

  const mounted = visible || keptAlive;
  if (!mounted) {
    return null;
  }

  // Not in a call: keep the loaded page parked in a 1pt box.
  const idle = !visible;
  // In a call but not on screen (behind the app, or a minimized call): full
  // size but transparent, so iOS keeps the microphone/camera running.
  const hide = !idle && !foreground;

  return (
    <View
      ref={holderRef}
      style={[styles.wrap, style, hide && styles.hiddenAudio, idle && styles.idle]}
      // An audio WebView never takes touches, even when fully visible.
      pointerEvents={idle || hide || isAudio ? 'none' : 'auto'}
      collapsable={false}
    >
      <WebView
        key={`${local ? 'local-' : ''}${instance}`}
        ref={webViewRef}
        source={{ html: local ? AGORA_LAN_HTML : AGORA_WEB_HTML, baseUrl: 'https://download.agora.io/' }}
        originWhitelist={['*']}
        javaScriptEnabled
        domStorageEnabled
        cacheEnabled
        cacheMode="LOAD_DEFAULT"
        scrollEnabled={false}
        bounces={false}
        overScrollMode="never"
        allowsInlineMediaPlayback
        mediaPlaybackRequiresUserAction={false}
        mediaCapturePermissionGrantType="grant"
        allowsFullscreenVideo
        mixedContentMode="always"
        // Video: Android's normal WebView drawing ('none'), not an offscreen
        // hardware layer. In a hardware layer the whole page went black as
        // soon as the other side's (hardware-decoded) video started, although
        // my camera drew fine while ringing and the call kept its sound
        // (Android 2.3.4, call from iPhone web). A software layer cannot draw
        // video at all, so it is only for audio sessions.
        // layerOverride: diagnostics can force a layer type to compare renders.
        androidLayerType={layerOverride || (isAudio && !showsVideo ? 'software' : 'none')}
        style={styles.webview}
        onMessage={onMessage}
        onContentProcessDidTerminate={onPageGone}
        onRenderProcessGone={onPageGone}
        onError={(e) => onEventRef.current?.({ type: 'error', message: e.nativeEvent.description })}
        onHttpError={(e) => onEventRef.current?.({ type: 'error', message: `http ${e.nativeEvent.statusCode}` })}
      />
    </View>
  );
});

const styles = StyleSheet.create({
  wrap: {
    ...StyleSheet.absoluteFill,
    zIndex: 0,
  },
  hiddenAudio: {
    position: 'absolute',
    // Keep WKWebView attached to a full on-screen surface. iOS may suspend
    // microphone capture for a tiny or completely off-screen WebView.
    right: 0,
    bottom: 0,
    left: 0,
    top: 0,
    opacity: 0.01,
    overflow: 'hidden',
  },
  // No "right: undefined" or "bottom: undefined" here: React Native then never
  // puts wrap's edges back when a call starts, the page ends up 0 x 0 and shows
  // neither video (__tests__/callPageSize.test.tsx). With a width and a height,
  // those edges do nothing anyway.
  idle: {
    position: 'absolute',
    top: 0,
    left: 0,
    width: 1,
    height: 1,
    opacity: 0,
    overflow: 'hidden',
  },
  webview: {
    flex: 1,
    backgroundColor: 'transparent',
  },
});

export default AgoraWebEngine;
