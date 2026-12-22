import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { AppState, DeviceEventEmitter, StyleSheet, View } from 'react-native';
import { WebView, WebViewMessageEvent } from 'react-native-webview';
import { EXPRESSION_DETECTOR_HTML } from '../lib/expressionDetectorHtml';
import { isCallBusy } from '../lib/callSession';
import { FaceProfile, loadFaceProfile } from '../lib/faceProfile';

export type DetectedExpression = {
  label: string;
  expression: string;
  emoji: string;
  confidence: number;
  /** Not sure, only leaning to this mood ("Maybe happy" on the Emotion detector screen). */
  maybe: boolean;
  /** What a friend reads: "Smiling", "Maybe happy". */
  text: string;
  /** The emoji of the feeling on the face; '' when there is none (relaxed, just speaking). */
  reaction: string;
};

type Props = {
  /** Run the camera and detection; false releases the camera. */
  active: boolean;
  onExpression: (expression: DetectedExpression) => void;
  /** The model cannot run in this WebView; the caller should fall back. */
  onUnavailable?: (reason: string) => void;
  onCameraError?: (name: string, message: string) => void;
};

type PageEvent =
  | { type: 'loaded' }
  | { type: 'loading' }
  | { type: 'ready'; delegate?: string; width?: number; height?: number; loadMs?: number }
  | ({ type: 'expression' } & DetectedExpression)
  | { type: 'camera-error'; name?: string; message?: string }
  | { type: 'camera-ended' }
  | { type: 'unsupported'; message?: string }
  | { type: 'stats'; fps?: number; faceRatio?: number; delegate?: string };

// The camera can end on its own (another app took it); try again after a
// growing delay, a few times a minute at most.
export const CAMERA_RESTART_DELAYS_MS = [1500, 5000, 15000];
const CAMERA_RESTART_WINDOW_MS = 60000;
// The page (wasm heap, model, WebGL) is dropped once detection has been off
// this long: a call, another screen. A short app switch keeps it.
export const IDLE_UNMOUNT_MS = 60000;
// A WebView that could not run the model is not loaded again for every chat
// opened: the caller is told at once until this back-off has passed.
const UNAVAILABLE_RETRY_BASE_MS = 2 * 60000;
const UNAVAILABLE_RETRY_MAX_MS = 30 * 60000;

/*
 * Process-wide state.
 * - pauses: features that need the front camera while a chat is on screen
 *   (the photo camera opened from the chat) hold one.
 * - claims: only one detector runs at a time; the newest wanting one wins.
 * - unavailable: model back-off, shared by every chat.
 */
const pauses = new Set<symbol>();
const claims: object[] = [];
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((listener) => listener());
const unavailable = { failures: 0, until: 0, reason: '' };

/**
 * Releases the expression camera until the returned function is called,
 * e.g. around ImagePicker.launchCameraAsync from a chat. Safe to call twice.
 */
export function pauseExpressionDetector(reason = 'paused'): () => void {
  const token = Symbol(reason);
  pauses.add(token);
  notify();
  return () => {
    if (pauses.delete(token)) notify();
  };
}

/** Test helper: forget pauses, claims and the model back-off. */
export function __resetExpressionDetectorForTests() {
  pauses.clear();
  claims.length = 0;
  unavailable.failures = 0;
  unavailable.until = 0;
  unavailable.reason = '';
  notify();
}

const isCameraDenied = (name: string) => name === 'NotAllowedError' || name === 'SecurityError';
// iOS reports 'inactive' while Control Center, the app switcher or a call
// banner covers the app; the camera is interrupted then too.
const isForeground = (state: string | null | undefined) =>
  state !== 'background' && state !== 'inactive';

/**
 * Real-time facial expression detection on the phone (see
 * src/lib/expressionDetectorHtml.ts): the engine of the Emotion detector
 * screen, reporting the mood that screen would name. Renders a tiny, nearly transparent
 * WebView that owns the front camera while it runs.
 *
 * It runs only while `active` is true AND no call holds the
 * camera/microphone (callSession), the app is in the foreground, nothing
 * paused it, and no newer detector is running. iOS lets one WebView page
 * capture at a time, so a detector starting during a call would mute the
 * call's camera; that is why the call state is checked here as well as by
 * the screen.
 */
const ExpressionDetector = ({ active, onExpression, onUnavailable, onCameraError }: Props) => {
  const webViewRef = useRef<WebView<{}>>(null);
  const pageLoadedRef = useRef(false);
  const restartTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const restartsRef = useRef<number[]>([]);
  const cameraDeniedRef = useRef(false);
  const callbacksRef = useRef({ onExpression, onUnavailable, onCameraError });
  callbacksRef.current = { onExpression, onUnavailable, onCameraError };
  // Bumped to load a fresh page when the WebView's process died.
  const [pageKey, setPageKey] = useState(0);

  const [callBusy, setCallBusy] = useState(() => isCallBusy());
  useEffect(() => {
    const subscription = DeviceEventEmitter.addListener(
      'communication-session-active',
      (busy: boolean) => setCallBusy(Boolean(busy) || isCallBusy()),
    );
    setCallBusy(isCallBusy());
    return () => subscription.remove();
  }, []);

  const [appActive, setAppActive] = useState(() => isForeground(AppState.currentState));
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) =>
      setAppActive(isForeground(state)),
    );
    return () => subscription?.remove?.();
  }, []);

  const [, setVersion] = useState(0);
  useEffect(() => {
    const listener = () => setVersion((v) => v + 1);
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  }, []);

  const wanted = active && !callBusy && appActive && pauses.size === 0;

  // One detector at a time: the newest one that wants the camera owns it.
  const claimRef = useRef<object>({});
  useEffect(() => {
    const claim = claimRef.current;
    const at = claims.indexOf(claim);
    if (wanted) {
      if (at < 0 || at !== claims.length - 1) {
        if (at >= 0) claims.splice(at, 1);
        claims.push(claim);
        notify();
      }
    } else if (at >= 0) {
      claims.splice(at, 1);
      notify();
    }
  }, [wanted]);
  useEffect(
    () => () => {
      const at = claims.indexOf(claimRef.current);
      if (at >= 0) {
        claims.splice(at, 1);
        notify();
      }
    },
    [],
  );
  const owner = claims.length > 0 && claims[claims.length - 1] === claimRef.current;
  const backedOff = Date.now() < unavailable.until;
  const running = wanted && owner && !backedOff;

  const unavailableReportedRef = useRef(false);
  const reportUnavailable = useCallback((reason: string) => {
    if (unavailableReportedRef.current) return;
    unavailableReportedRef.current = true;
    callbacksRef.current.onUnavailable?.(reason);
  }, []);

  // Within the model back-off, tell the caller at once (no page load).
  useEffect(() => {
    if (active && backedOff) reportUnavailable(unavailable.reason || 'unavailable');
  }, [active, backedOff, reportUnavailable]);

  // The page is loaded when detection first runs and dropped after a while
  // without it.
  const [mounted, setMounted] = useState(running);
  useEffect(() => {
    if (running) {
      setMounted(true);
      return undefined;
    }
    const timer = setTimeout(() => setMounted(false), IDLE_UNMOUNT_MS);
    return () => clearTimeout(timer);
  }, [running]);

  const send = useCallback((message: { type: 'start' | 'stop' } | { type: 'profile'; profile: FaceProfile | null }) => {
    webViewRef.current?.injectJavaScript(
      `window.__exprHandle && window.__exprHandle(${JSON.stringify(message)}); true;`,
    );
  }, []);

  // What the page knows about this person's own faces; it starts with nothing.
  const sentProfileAtRef = useRef(0);
  const start = useCallback(() => {
    send({ type: 'start' });
    // Read again each time: it may have been taught, or forgotten, meanwhile.
    loadFaceProfile().then((profile) => {
      const at = profile?.at || 0;
      if (at === sentProfileAtRef.current || !pageLoadedRef.current) return;
      sentProfileAtRef.current = at;
      send({ type: 'profile', profile });
    });
  }, [send]);

  const runningRef = useRef(running);
  runningRef.current = running;

  const clearRestart = () => {
    if (restartTimerRef.current) clearTimeout(restartTimerRef.current);
    restartTimerRef.current = null;
  };

  useEffect(() => {
    if (running) restartsRef.current = [];
    else clearRestart();
    if (!pageLoadedRef.current) return;
    if (running && cameraDeniedRef.current) return;
    if (running) start();
    else send({ type: 'stop' });
  }, [running, send, start]);

  // Layout cleanup: runs while the WebView ref is still attached, so the
  // page releases the camera before the view goes away.
  useLayoutEffect(
    () => () => {
      clearRestart();
      send({ type: 'stop' });
    },
    [send],
  );

  const onMessage = useCallback(
    (event: WebViewMessageEvent) => {
      let data: PageEvent;
      try {
        data = JSON.parse(event.nativeEvent.data);
      } catch {
        return;
      }
      switch (data?.type) {
        case 'loaded':
          pageLoadedRef.current = true;
          sentProfileAtRef.current = 0;
          if (runningRef.current && !cameraDeniedRef.current) start();
          break;
        case 'ready':
          unavailable.failures = 0;
          unavailable.until = 0;
          console.log('[ExpressionDetector] ✅ On-device detection running', {
            delegate: data.delegate,
            width: data.width,
            height: data.height,
            loadMs: data.loadMs,
          });
          break;
        case 'expression':
          if (!runningRef.current) break;
          callbacksRef.current.onExpression({
            label: String(data.label || 'Neutral'),
            expression: String(data.expression || 'none'),
            emoji: String(data.emoji || ''),
            confidence: Number(data.confidence) || 0,
            maybe: data.maybe === true,
            text: String(data.text || data.label || 'Neutral'),
            reaction: String(data.reaction || ''),
          });
          break;
        case 'stats':
          if (__DEV__) console.log('[ExpressionDetector] 📊', data);
          break;
        case 'camera-error': {
          const name = String(data.name || '');
          console.warn('[ExpressionDetector] Camera error:', name, data.message);
          // Denied: stay off for this chat instead of asking again and again.
          if (isCameraDenied(name)) cameraDeniedRef.current = true;
          callbacksRef.current.onCameraError?.(name, String(data.message || ''));
          break;
        }
        case 'camera-ended': {
          clearRestart();
          const now = Date.now();
          const recent = restartsRef.current.filter((at) => now - at < CAMERA_RESTART_WINDOW_MS);
          restartsRef.current = recent;
          if (recent.length >= CAMERA_RESTART_DELAYS_MS.length) {
            console.warn('[ExpressionDetector] Camera keeps ending; leaving it off for now');
            break;
          }
          recent.push(now);
          restartTimerRef.current = setTimeout(() => {
            restartTimerRef.current = null;
            if (runningRef.current && !cameraDeniedRef.current) start();
          }, CAMERA_RESTART_DELAYS_MS[recent.length - 1]);
          break;
        }
        case 'unsupported': {
          const reason = String(data.message || 'unsupported');
          console.warn('[ExpressionDetector] On-device detection unavailable:', reason);
          unavailable.failures += 1;
          unavailable.reason = reason;
          unavailable.until =
            Date.now() +
            Math.min(
              UNAVAILABLE_RETRY_MAX_MS,
              UNAVAILABLE_RETRY_BASE_MS * 2 ** (unavailable.failures - 1),
            );
          reportUnavailable(reason);
          setVersion((v) => v + 1);
          break;
        }
        default:
          break;
      }
    },
    [start, reportUnavailable],
  );

  const onPageGone = useCallback(() => {
    pageLoadedRef.current = false;
    setPageKey((key) => key + 1);
  }, []);

  useEffect(() => {
    if (!mounted) pageLoadedRef.current = false;
  }, [mounted]);

  if (!mounted) return null;

  return (
    <View style={styles.container} pointerEvents="none" accessible={false} importantForAccessibility="no-hide-descendants">
      <WebView
        key={pageKey}
        ref={webViewRef}
        source={{ html: EXPRESSION_DETECTOR_HTML, baseUrl: 'https://localhost/' }}
        originWhitelist={['*']}
        javaScriptEnabled
        scrollEnabled={false}
        bounces={false}
        overScrollMode="never"
        allowsInlineMediaPlayback
        mediaPlaybackRequiresUserAction={false}
        mediaCapturePermissionGrantType="grant"
        androidLayerType="hardware"
        style={styles.webview}
        onMessage={onMessage}
        onContentProcessDidTerminate={onPageGone}
        onRenderProcessGone={onPageGone}
      />
    </View>
  );
};

const styles = StyleSheet.create({
  // Tiny and almost transparent, but on screen: a WebView (and its video)
  // that is fully hidden may stop receiving frames.
  container: {
    position: 'absolute',
    left: 0,
    top: 0,
    width: 96,
    height: 72,
    opacity: 0.01,
    overflow: 'hidden',
    zIndex: 0,
  },
  webview: { width: 96, height: 72, backgroundColor: 'transparent' },
});

export default ExpressionDetector;
