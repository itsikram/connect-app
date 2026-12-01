import React, { useCallback, useEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { WebView, WebViewMessageEvent } from 'react-native-webview';
import { EXPRESSION_DETECTOR_HTML } from '../lib/expressionDetectorHtml';

export type DetectedExpression = {
  label: string;
  expression: string;
  emoji: string;
  confidence: number;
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
  | { type: 'ready'; delegate?: string; width?: number; height?: number }
  | ({ type: 'expression' } & DetectedExpression)
  | { type: 'camera-error'; name?: string; message?: string }
  | { type: 'camera-ended' }
  | { type: 'unsupported'; message?: string }
  | { type: 'stats'; fps?: number; faceRatio?: number; delegate?: string };

// The camera can end on its own (another app took it); try again after this.
const CAMERA_RESTART_DELAY_MS = 1500;

/**
 * Real-time facial expression detection on the phone (see
 * src/lib/expressionDetectorHtml.ts). Renders a tiny, nearly transparent
 * WebView that owns the front camera while `active` is true.
 */
const ExpressionDetector = ({ active, onExpression, onUnavailable, onCameraError }: Props) => {
  const webViewRef = useRef<WebView<{}>>(null);
  const pageLoadedRef = useRef(false);
  const activeRef = useRef(active);
  activeRef.current = active;
  const restartTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const callbacksRef = useRef({ onExpression, onUnavailable, onCameraError });
  callbacksRef.current = { onExpression, onUnavailable, onCameraError };
  // Bumped to load a fresh page when the WebView's process died.
  const [pageKey, setPageKey] = useState(0);

  const send = useCallback((type: 'start' | 'stop') => {
    webViewRef.current?.injectJavaScript(
      `window.__exprHandle && window.__exprHandle(${JSON.stringify({ type })}); true;`,
    );
  }, []);

  useEffect(() => {
    if (!pageLoadedRef.current) return;
    send(active ? 'start' : 'stop');
  }, [active, send]);

  useEffect(
    () => () => {
      if (restartTimerRef.current) clearTimeout(restartTimerRef.current);
      // Release the camera even if the WebView outlives this render briefly.
      send('stop');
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
          if (activeRef.current) send('start');
          break;
        case 'ready':
          console.log('[ExpressionDetector] ✅ On-device detection running', {
            delegate: data.delegate,
            width: data.width,
            height: data.height,
          });
          break;
        case 'expression':
          callbacksRef.current.onExpression({
            label: String(data.label || 'Neutral'),
            expression: String(data.expression || 'none'),
            emoji: String(data.emoji || ''),
            confidence: Number(data.confidence) || 0,
          });
          break;
        case 'stats':
          console.log('[ExpressionDetector] 📊', data);
          break;
        case 'camera-error':
          console.warn('[ExpressionDetector] Camera error:', data.name, data.message);
          callbacksRef.current.onCameraError?.(String(data.name || ''), String(data.message || ''));
          break;
        case 'camera-ended':
          if (restartTimerRef.current) clearTimeout(restartTimerRef.current);
          restartTimerRef.current = setTimeout(() => {
            restartTimerRef.current = null;
            if (activeRef.current) send('start');
          }, CAMERA_RESTART_DELAY_MS);
          break;
        case 'unsupported':
          console.warn('[ExpressionDetector] On-device detection unavailable:', data.message);
          callbacksRef.current.onUnavailable?.(String(data.message || 'unsupported'));
          break;
        default:
          break;
      }
    },
    [send],
  );

  const onPageGone = useCallback(() => {
    pageLoadedRef.current = false;
    setPageKey((key) => key + 1);
  }, []);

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
