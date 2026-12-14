import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, Linking, StyleSheet, Text, View } from 'react-native';
import { useCameraPermissions } from 'expo-camera';
import * as Speech from 'expo-speech';
import { Button } from 'react-native-paper';
import { WebView, WebViewMessageEvent } from 'react-native-webview';
import { authAPI } from '../lib/api';
import { FACE_CAPTURE_HTML } from '../lib/faceCaptureHtml';
import { useTheme } from '../contexts/ThemeContext';

/**
 * What onCapture reports back. `liveness_failed` / `no_face` codes are
 * retried once automatically; returning nothing counts as success.
 */
export type FaceCaptureResult = { success?: boolean; error?: string; code?: string } | void;

type FaceCaptureProps = {
  onCapture: (frames: string[]) => Promise<FaceCaptureResult> | FaceCaptureResult;
  /** "login" asks for a blink; "register" only for a steady face. */
  mode?: 'login' | 'register';
  disabled?: boolean;
  actionLabel?: string;
  /** Start the first scan by itself once the camera is ready. */
  autoScan?: boolean;
};

type Phase = 'permission' | 'starting' | 'ready' | 'capturing' | 'verifying' | 'success' | 'error' | 'denied';

type PageEvent =
  | { type: 'loaded' }
  | { type: 'camera-ready'; width: number; height: number }
  | { type: 'camera-error'; name: string; message: string }
  | { type: 'camera-ended' }
  | { type: 'progress'; value: number }
  | { type: 'cue'; mode: string }
  | { type: 'frames'; frames: string[] }
  | { type: 'interrupted'; reason?: string };

// Camera exposure settles for a moment after the stream starts.
const AUTO_SCAN_DELAY_MS = 700;
// A missed blink (or a face out of frame) is retried once on its own
// before the user has to tap anything.
const AUTO_RETRY_CODES = new Set(['liveness_failed', 'no_face']);
const MAX_AUTO_RETRIES = 1;
// A burst takes ~3.4 s; give up on a page that stopped answering.
const BURST_TIMEOUT_MS = 15000;
const BLINK_PROMPT_BN = 'একবার চোখ পিটপিট করুন';
const HOLD_PROMPT_BN = 'ক্যামেরার দিকে তাকিয়ে স্থির থাকুন';

const PHASE_TEXT: Record<Phase, string> = {
  permission: 'Allow camera access to continue.',
  starting: 'Starting camera…',
  ready: 'Center your face in the oval.',
  capturing: 'Look at the camera and blink once.',
  verifying: 'Verifying your face…',
  success: 'Face verified',
  error: '',
  denied: 'Camera access is required. Allow the camera and try again.',
};

const FaceCapture = ({
  onCapture,
  mode = 'login',
  disabled = false,
  actionLabel = 'Scan my face',
  autoScan = true,
}: FaceCaptureProps) => {
  const isRegister = mode === 'register';
  const { colors: themeColors } = useTheme();
  const [permission, requestPermission] = useCameraPermissions();
  const webViewRef = useRef<WebView<{}>>(null);
  const mountedRef = useRef(true);
  const autoScannedRef = useRef(false);
  const permissionAskedRef = useRef(false);
  const cameraLiveRef = useRef(false);
  const busyRef = useRef(false);
  const burstRef = useRef<((frames: string[] | null) => void) | null>(null);
  // Parents pass a new callback each render; keep the scan flow stable.
  const onCaptureRef = useRef(onCapture);
  onCaptureRef.current = onCapture;
  const [phase, setPhase] = useState<Phase>('starting');
  const phaseRef = useRef<Phase>('starting');
  const [message, setMessage] = useState('');
  const [progress, setProgress] = useState(0);
  // Bumped to load a fresh page when the WebView's process died.
  const [pageKey, setPageKey] = useState(0);
  phaseRef.current = phase;

  const send = useCallback((command: Record<string, unknown>) => {
    webViewRef.current?.injectJavaScript(
      `window.__faceHandle && window.__faceHandle(${JSON.stringify(command)}); true;`,
    );
  }, []);

  // Ask the server to load its face models while the user frames their face,
  // so the scan's answer does not wait on that. Only an optimisation.
  useEffect(() => {
    authAPI.faceWarmup().catch(() => {});
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      burstRef.current?.(null);
      Speech.stop();
    };
  }, []);

  // The panel only opens after the user asked for face login, so ask for
  // the camera right away instead of needing another tap.
  useEffect(() => {
    if (!permission) return;
    if (permission.granted) {
      if (phaseRef.current === 'permission' || phaseRef.current === 'denied') setPhase('starting');
      return;
    }
    if (permission.canAskAgain && !permissionAskedRef.current) {
      permissionAskedRef.current = true;
      setPhase('permission');
      requestPermission()
        .then((result) => {
          if (mountedRef.current && !result.granted) setPhase('denied');
        })
        .catch(() => mountedRef.current && setPhase('denied'));
      return;
    }
    setPhase('denied');
  }, [permission, requestPermission]);

  // Release the camera while the app is in the background.
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'background') {
        cameraLiveRef.current = false;
        send({ type: 'stop' });
        if (phaseRef.current === 'ready') setPhase('starting');
      } else if (state === 'active') {
        const current = phaseRef.current;
        if (!cameraLiveRef.current && current !== 'success' && current !== 'denied' && current !== 'permission') {
          send({ type: 'start' });
        }
      }
    });
    return () => subscription.remove();
  }, [send]);

  // Keep the page's ring and overlay in step with this panel.
  useEffect(() => {
    if (phase === 'ready' || phase === 'verifying' || phase === 'success' || phase === 'error') {
      send({ type: 'phase', phase });
    }
  }, [phase, send]);

  const onMessage = useCallback((event: WebViewMessageEvent) => {
    let data: PageEvent;
    try {
      data = JSON.parse(event.nativeEvent.data);
    } catch {
      return;
    }
    switch (data?.type) {
      case 'camera-ready':
        cameraLiveRef.current = true;
        if (phaseRef.current === 'starting') setPhase('ready');
        break;
      case 'camera-error':
        cameraLiveRef.current = false;
        burstRef.current?.(null);
        if (data.name === 'NotAllowedError' || data.name === 'SecurityError') {
          setPhase('denied');
        } else {
          setPhase('error');
          setMessage('Could not start the camera. Close other apps using it and try again.');
        }
        break;
      case 'camera-ended':
        cameraLiveRef.current = false;
        burstRef.current?.(null);
        if (phaseRef.current === 'ready') setPhase('starting');
        if (AppState.currentState === 'active' && phaseRef.current !== 'success') send({ type: 'start' });
        break;
      case 'progress':
        setProgress(Math.max(0, Math.min(100, Number(data.value) || 0)));
        break;
      case 'cue':
        Speech.stop();
        Speech.speak(isRegister ? HOLD_PROMPT_BN : BLINK_PROMPT_BN, { language: 'bn-BD', rate: 1.05 });
        break;
      case 'frames':
        burstRef.current?.(Array.isArray(data.frames) ? data.frames : null);
        break;
      case 'interrupted':
        burstRef.current?.(null);
        break;
      default:
        break;
    }
  }, [isRegister, send]);

  /** One burst of frames, or null when the camera stopped mid-way. */
  const recordBurst = useCallback(
    () =>
      new Promise<string[] | null>((resolve) => {
        let timer: ReturnType<typeof setTimeout> | undefined;
        const finish = (frames: string[] | null) => {
          if (timer) clearTimeout(timer);
          if (burstRef.current === finish) burstRef.current = null;
          resolve(frames);
        };
        timer = setTimeout(() => finish(null), BURST_TIMEOUT_MS);
        burstRef.current = finish;
        setProgress(0);
        setPhase('capturing');
        send({ type: 'capture', mode });
      }),
    [mode, send],
  );

  const capture = useCallback(async () => {
    if (busyRef.current) return;
    const current = phaseRef.current;
    if (current !== 'ready' && current !== 'error') return;
    if (!cameraLiveRef.current) {
      setMessage('');
      setPhase('starting');
      send({ type: 'start' });
      return;
    }
    busyRef.current = true;
    setMessage('');
    try {
      let result: FaceCaptureResult;
      for (let attempt = 0; attempt <= MAX_AUTO_RETRIES; attempt += 1) {
        const frames = await recordBurst();
        if (!mountedRef.current) return;
        if (!frames || frames.length === 0) {
          setPhase('error');
          setMessage('Capture was interrupted. Please try again.');
          return;
        }
        setPhase('verifying');
        try {
          result = await onCaptureRef.current(frames);
        } catch (error: any) {
          result = {
            success: false,
            error: error?.message || 'Face verification failed. Please try again.',
          };
        }
        if (!mountedRef.current) return;
        const retry =
          !!result &&
          result.success === false &&
          AUTO_RETRY_CODES.has(result.code || '') &&
          attempt < MAX_AUTO_RETRIES &&
          cameraLiveRef.current;
        if (!retry) break;
        setMessage(
          result && result.code === 'no_face'
            ? 'Move your face into the oval…'
            : "Didn't catch a blink — once more, blink when you see the eye.",
        );
      }

      if (result && result.success === false) {
        setPhase('error');
        setMessage(result.error || "We couldn't verify your face. Face the light and try again.");
        return;
      }
      setPhase('success');
      setMessage('');
      cameraLiveRef.current = false;
      send({ type: 'stop' });
    } finally {
      busyRef.current = false;
    }
  }, [recordBurst, send]);

  // Start the first scan by itself once the camera is ready: the user
  // already asked for face login by opening this panel.
  useEffect(() => {
    if (!autoScan || disabled || phase !== 'ready' || autoScannedRef.current) return undefined;
    const timer = setTimeout(() => {
      autoScannedRef.current = true;
      capture();
    }, AUTO_SCAN_DELAY_MS);
    return () => clearTimeout(timer);
  }, [autoScan, capture, disabled, phase]);

  const onPageGone = useCallback(() => {
    cameraLiveRef.current = false;
    burstRef.current?.(null);
    if (phaseRef.current !== 'success') setPhase('starting');
    setPageKey((key) => key + 1);
  }, []);

  const allowCamera = useCallback(async () => {
    if (permission?.canAskAgain === false) {
      Linking.openSettings().catch(() => {});
      return;
    }
    const result = await requestPermission();
    if (!mountedRef.current) return;
    setPhase(result.granted ? 'starting' : 'denied');
  }, [permission?.canAskAgain, requestPermission]);

  const busy = phase === 'capturing' || phase === 'verifying';
  const showCamera = !!permission?.granted && phase !== 'denied' && phase !== 'permission';
  const statusText =
    message || (isRegister && phase === 'capturing' ? 'Look at the camera and hold still.' : PHASE_TEXT[phase]);
  const statusColor =
    phase === 'error' || phase === 'denied'
      ? themeColors.status.error
      : phase === 'success'
        ? themeColors.status.success
        : themeColors.text.primary;

  return (
    <View style={styles.container}>
      <View style={styles.stage}>
        {showCamera ? (
          <WebView
            key={pageKey}
            ref={webViewRef}
            source={{ html: FACE_CAPTURE_HTML, baseUrl: 'https://localhost/' }}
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
        ) : null}
      </View>

      <Text style={[styles.status, { color: statusColor }]} accessibilityLiveRegion="polite">
        {statusText}
      </Text>
      <Text style={[styles.note, { color: themeColors.text.secondary }]}>
        Live camera only. Photos, screen recordings and video files are rejected.
      </Text>

      {phase === 'denied' || phase === 'permission' ? (
        <Button mode="outlined" onPress={allowCamera} disabled={disabled || phase === 'permission'}>
          {permission?.canAskAgain === false ? 'Open camera settings' : 'Allow camera'}
        </Button>
      ) : phase !== 'success' ? (
        <Button
          mode="contained"
          onPress={capture}
          disabled={disabled || busy || phase === 'starting'}
          loading={phase === 'verifying'}
        >
          {phase === 'capturing'
            ? `Scanning… ${progress}%`
            : phase === 'verifying'
              ? 'Verifying…'
              : phase === 'starting'
                ? 'Starting camera…'
                : phase === 'error'
                  ? 'Try again'
                  : actionLabel}
        </Button>
      ) : null}
    </View>
  );
};

const styles = StyleSheet.create({
  container: { width: 280, gap: 10, marginBottom: 16, alignSelf: 'center' },
  stage: {
    width: 280,
    aspectRatio: 3 / 4,
    borderRadius: 20,
    overflow: 'hidden',
    backgroundColor: '#0b0f17',
  },
  webview: { flex: 1, backgroundColor: '#0b0f17' },
  status: { fontSize: 14, lineHeight: 20, fontWeight: '600', textAlign: 'center', minHeight: 20 },
  note: { fontSize: 12, lineHeight: 16, textAlign: 'center', opacity: 0.85 },
});

export default FaceCapture;
