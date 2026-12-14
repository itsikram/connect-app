import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AppState,
  DeviceEventEmitter,
  Linking,
  SafeAreaView,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { useIsFocused } from '@react-navigation/native';
import { useCameraPermissions } from 'expo-camera';
import { WebView, WebViewMessageEvent } from 'react-native-webview';
import Icon from 'react-native-vector-icons/MaterialIcons';
import { useTheme } from '../contexts/ThemeContext';
import ScreenHeader from '../components/ScreenHeader';
import { EXPRESSION_LAB_HTML } from '../lib/expressionLabHtml';
import { isCallBusy } from '../lib/callSession';
import { glassFill, glassHairline } from '../theme/glass';
import GlassBackground from '../components/glass/GlassBackground';

/**
 * Menu → Expression test: runs the on-device expression detection a chat
 * uses (same model, same classifier) on the front camera, visibly, and shows
 * the label a friend would get, every emotion score against its threshold,
 * the face measurements behind them, speech detection, frame rate and the
 * time per frame, plus a log of label changes. Matches the website's
 * Settings → Expression test. Nothing is sent to anyone from here.
 */

type FrameInfo = {
  label: string | null;
  expression: string;
  emoji: string | null;
  confidence: number;
  face: boolean;
  reliable: boolean;
  emotion: string | null;
  scores: Record<string, number>;
  features: Record<string, number>;
  speaking: boolean;
  laughing: boolean;
  jawTransitions: number;
  jawAmplitude: number;
  candidate: string | null;
  candidateExpression: string;
  pendingMs: number;
  fps: number;
  ms: number;
  delegate: string | null;
};

type HistoryItem = {
  at: number;
  since: number | null;
  label: string;
  expression: string;
  emoji: string;
  confidence: number;
};

type Phase = 'idle' | 'starting' | 'running' | 'error';

// Shown from these scores (web/src/utils/expressionClassifier.js ENTER).
export const EMOTION_THRESHOLDS: Record<string, number> = {
  Smiling: 0.32,
  Surprised: 0.42,
  Fear: 0.45,
  Angry: 0.42,
  Sad: 0.32,
  Disgust: 0.42,
};
const EMOJI: Record<string, string> = {
  Smiling: '😄',
  Laughing: '😂',
  Speaking: '🗣️',
  Surprised: '😲',
  Fear: '😨',
  Angry: '😠',
  Sad: '😢',
  Disgust: '🤢',
  Neutral: '😐',
};
const FEATURES: [string, string][] = [
  ['smile', 'Smile'],
  ['jawOpen', 'Jaw open'],
  ['browInnerUp', 'Inner brows up'],
  ['browOuterUp', 'Outer brows up'],
  ['browDown', 'Brows down'],
  ['eyeWide', 'Eyes wide'],
  ['eyeSquint', 'Eyes squint'],
  ['frown', 'Mouth corners down'],
  ['sneer', 'Nose sneer'],
  ['press', 'Lips pressed'],
  ['stretch', 'Mouth stretch'],
  ['upperUp', 'Upper lip up'],
];
const HISTORY_SIZE = 25;

const pct = (value: number | undefined) =>
  `${Math.round(Math.max(0, Math.min(1, Number(value) || 0)) * 100)}%`;
const clockText = (ms: number) => {
  const d = new Date(ms);
  const two = (n: number) => String(n).padStart(2, '0');
  return `${two(d.getHours())}:${two(d.getMinutes())}:${two(d.getSeconds())}`;
};

const Bar = ({
  label,
  value,
  threshold,
  active,
}: {
  label: string;
  value: number;
  threshold?: number;
  active?: boolean;
}) => {
  const { colors } = useTheme();
  const width = Math.max(0, Math.min(1, value || 0)) * 100;
  return (
    <View style={styles.barRow} accessibilityLabel={`${label} ${pct(value)}`}>
      <Text
        style={[
          styles.barLabel,
          { color: active ? colors.text.primary : colors.text.secondary },
          active && styles.bold,
        ]}
        numberOfLines={1}
      >
        {label}
      </Text>
      <View style={[styles.barTrack, { backgroundColor: colors.border.primary }]}>
        <View
          style={[
            styles.barFill,
            {
              width: `${width}%`,
              backgroundColor: active ? colors.primary : colors.text.secondary,
            },
          ]}
        />
        {threshold ? (
          <View
            style={[
              styles.barMark,
              { left: `${threshold * 100}%`, backgroundColor: colors.text.primary },
            ]}
          />
        ) : null}
      </View>
      <Text style={[styles.barValue, { color: colors.text.secondary }]}>{pct(value)}</Text>
    </View>
  );
};

const ExpressionTestScreen = () => {
  const { colors, isDarkMode } = useTheme();
  const isFocused = useIsFocused();
  const [permission, requestPermission] = useCameraPermissions();
  const webViewRef = useRef<WebView<{}>>(null);
  const pageLoadedRef = useRef(false);
  const lastChangeAtRef = useRef(0);

  const [wantRunning, setWantRunning] = useState(false);
  const [phase, setPhase] = useState<Phase>('idle');
  const [problem, setProblem] = useState<string | null>(null);
  const [frame, setFrame] = useState<FrameInfo | null>(null);
  const [loadMs, setLoadMs] = useState<number | null>(null);
  const [history, setHistory] = useState<HistoryItem[]>([]);

  // 'inactive' on iOS: Control Center, the app switcher or a call banner.
  const isForeground = (state: string | null | undefined) =>
    state !== 'background' && state !== 'inactive';
  const [appActive, setAppActive] = useState(() => isForeground(AppState.currentState));
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) =>
      setAppActive(isForeground(state)),
    );
    return () => subscription.remove();
  }, []);

  const [callBusy, setCallBusy] = useState(() => isCallBusy());
  useEffect(() => {
    const subscription = DeviceEventEmitter.addListener(
      'communication-session-active',
      (busy: boolean) => setCallBusy(Boolean(busy) || isCallBusy()),
    );
    return () => subscription.remove();
  }, []);

  // The camera runs only while this screen is in front and no call holds it.
  const running = wantRunning && isFocused && appActive && !callBusy && !!permission?.granted;

  const send = useCallback((type: 'start' | 'stop') => {
    webViewRef.current?.injectJavaScript(
      `window.__labHandle && window.__labHandle(${JSON.stringify({ type })}); true;`,
    );
  }, []);

  useEffect(() => {
    if (!pageLoadedRef.current) return;
    if (running) {
      setPhase('starting');
      send('start');
    } else {
      send('stop');
      setPhase((current) => (current === 'error' ? current : 'idle'));
    }
  }, [running, send]);

  // Leaving the screen ends the test.
  useEffect(() => {
    if (!isFocused) setWantRunning(false);
  }, [isFocused]);

  const startTest = useCallback(async () => {
    setProblem(null);
    if (!permission?.granted) {
      const result = await requestPermission();
      if (!result.granted) {
        setProblem(
          result.canAskAgain
            ? 'Camera access is needed for the test.'
            : 'Camera access is turned off for Connect. Allow it in the phone settings.',
        );
        setPhase('error');
        return;
      }
    }
    setFrame(null);
    setHistory([]);
    setLoadMs(null);
    lastChangeAtRef.current = 0;
    setWantRunning(true);
  }, [permission?.granted, requestPermission]);

  const stopTest = useCallback(() => setWantRunning(false), []);

  const onMessage = useCallback(
    (event: WebViewMessageEvent) => {
      let data: any;
      try {
        data = JSON.parse(event.nativeEvent.data);
      } catch {
        return;
      }
      switch (data?.type) {
        case 'loaded':
          pageLoadedRef.current = true;
          if (running) {
            setPhase('starting');
            send('start');
          }
          break;
        case 'ready':
          setLoadMs(Number(data.loadMs) || null);
          setPhase('running');
          break;
        case 'frame':
          setFrame(data as FrameInfo);
          break;
        case 'expression': {
          const now = Date.now();
          const since = lastChangeAtRef.current ? now - lastChangeAtRef.current : null;
          lastChangeAtRef.current = now;
          setHistory((items) =>
            [
              {
                at: now,
                since,
                label: String(data.label),
                expression: String(data.expression || 'none'),
                emoji: String(data.emoji || EMOJI[data.label] || ''),
                confidence: Number(data.confidence) || 0,
              },
              ...items,
            ].slice(0, HISTORY_SIZE),
          );
          break;
        }
        case 'camera-error':
          setWantRunning(false);
          setProblem(
            data.name === 'NotAllowedError' || data.name === 'SecurityError'
              ? 'The camera was not allowed for this test.'
              : `The camera could not start (${data.message || data.name}). Close other apps using it and try again.`,
          );
          setPhase('error');
          break;
        case 'camera-ended':
          setWantRunning(false);
          setProblem('The camera stopped (another app may have taken it).');
          setPhase('error');
          break;
        case 'unsupported':
          setWantRunning(false);
          setProblem(
            `The face model cannot run here: ${data.message || 'unknown error'}. Chats then use the slower face service instead.`,
          );
          setPhase('error');
          break;
        default:
          break;
      }
    },
    [running, send],
  );

  const onPageGone = useCallback(() => {
    pageLoadedRef.current = false;
    setWantRunning(false);
    setPhase('idle');
  }, []);

  const live = phase === 'running' && running;
  const faceState = !frame
    ? 'Waiting for the first frame…'
    : !frame.face
    ? 'No face in view'
    : !frame.reliable
    ? 'Head turned too far — frame skipped'
    : 'Face found';
  const waiting =
    frame && frame.reliable && frame.candidate &&
    (frame.candidate !== frame.label || frame.candidateExpression !== frame.expression)
      ? `${frame.candidate}${
          frame.candidateExpression && frame.candidateExpression !== 'none'
            ? ` • ${frame.candidateExpression}`
            : ''
        } (${frame.pendingMs} ms)`
      : null;
  const panel = { backgroundColor: glassFill(colors.surface.primary), borderColor: glassHairline(colors) };

  return (
    <GlassBackground>
    <SafeAreaView style={[styles.container, { backgroundColor: 'transparent' }]}>
      <StatusBar barStyle={isDarkMode ? 'light-content' : 'dark-content'} />
      <ScreenHeader title="Expression test" />
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <Text style={[styles.intro, { color: colors.text.secondary }]}>
          Check the real-time expression detection your friends see in chats. It runs on this
          phone only; nothing is sent from this screen.
        </Text>

        <View style={[styles.preview, { borderColor: live ? colors.primary : glassHairline(colors) }]}>
          <WebView
            ref={webViewRef}
            source={{ html: EXPRESSION_LAB_HTML, baseUrl: 'https://localhost/' }}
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
          {!live ? (
            <View style={styles.previewCover} pointerEvents="none">
              {phase === 'starting' ? (
                <Text style={styles.previewText}>Starting camera and loading the face model…</Text>
              ) : (
                <Icon name="tag-faces" size={56} color="rgba(255,255,255,0.3)" />
              )}
            </View>
          ) : null}
        </View>

        <View style={styles.actions}>
          {wantRunning ? (
            <TouchableOpacity
              style={[styles.button, { borderColor: glassHairline(colors) }]}
              onPress={stopTest}
              accessibilityRole="button"
            >
              <Icon name="stop" size={18} color={colors.text.primary} />
              <Text style={[styles.buttonText, { color: colors.text.primary }]}>Stop test</Text>
            </TouchableOpacity>
          ) : (
            <TouchableOpacity
              style={[
                styles.button,
                styles.primaryButton,
                { backgroundColor: colors.primary, opacity: callBusy ? 0.5 : 1 },
              ]}
              onPress={startTest}
              disabled={callBusy}
              accessibilityRole="button"
            >
              <Icon name="play-arrow" size={18} color={colors.onPrimary} />
              <Text style={[styles.buttonText, { color: colors.onPrimary }]}>Start test</Text>
            </TouchableOpacity>
          )}
          {problem && permission && !permission.granted && !permission.canAskAgain ? (
            <TouchableOpacity
              style={[styles.button, { borderColor: glassHairline(colors) }]}
              onPress={() => Linking.openSettings()}
              accessibilityRole="button"
            >
              <Text style={[styles.buttonText, { color: colors.text.primary }]}>Open settings</Text>
            </TouchableOpacity>
          ) : null}
        </View>

        {callBusy ? (
          <Text style={[styles.banner, { color: colors.status.warning, borderColor: colors.status.warning }]}>
            A call is using the camera. Try again after it ends.
          </Text>
        ) : null}
        {problem ? (
          <Text style={[styles.banner, { color: colors.status.error, borderColor: colors.status.error }]}>
            {problem}
          </Text>
        ) : null}

        <View style={[styles.panel, styles.current, panel]} accessibilityLiveRegion="polite">
          <Text style={styles.currentEmoji}>
            {frame?.label ? frame.emoji || EMOJI[frame.label] : '·'}
          </Text>
          <View style={styles.flex}>
            <Text style={[styles.currentLabel, { color: colors.text.primary }]}>
              {frame?.label || (live ? 'Looking for a face…' : 'Not running')}
              {frame?.expression && frame.expression !== 'none' ? (
                <Text style={{ color: colors.text.secondary }}>{` • ${frame.expression}`}</Text>
              ) : null}
            </Text>
            <Text style={[styles.meta, { color: colors.text.secondary }]}>
              {live ? faceState : 'Press Start test'}
              {frame?.label ? ` · confidence ${pct(frame.confidence)}` : ''}
            </Text>
            {waiting ? (
              <Text style={[styles.meta, { color: colors.text.secondary }]}>Next: {waiting}</Text>
            ) : null}
          </View>
        </View>

        <View style={styles.stats}>
          {[
            ['Frames / s', live && frame ? frame.fps.toFixed(1) : '—'],
            ['Time / frame', live && frame ? `${frame.ms} ms` : '—'],
            ['Runs on', live && frame?.delegate ? frame.delegate : '—'],
            ['Model ready in', loadMs ? `${(loadMs / 1000).toFixed(1)} s` : '—'],
          ].map(([label, value]) => (
            <View key={label} style={[styles.stat, panel]}>
              <Text style={[styles.statLabel, { color: colors.text.secondary }]}>{label}</Text>
              <Text style={[styles.statValue, { color: colors.text.primary }]}>{value}</Text>
            </View>
          ))}
        </View>

        <View style={[styles.panel, panel]}>
          <Text style={[styles.sectionTitle, { color: colors.text.primary }]}>
            Emotion scores{' '}
            <Text style={[styles.sectionHint, { color: colors.text.secondary }]}>
              marker = needed to show
            </Text>
          </Text>
          {Object.keys(EMOTION_THRESHOLDS).map((name) => (
            <Bar
              key={name}
              label={`${EMOJI[name]} ${name}`}
              value={frame?.scores?.[name] || 0}
              threshold={EMOTION_THRESHOLDS[name]}
              active={frame?.emotion === name}
            />
          ))}
        </View>

        <View style={[styles.panel, panel]}>
          <Text style={[styles.sectionTitle, { color: colors.text.primary }]}>Speech and laughter</Text>
          <View style={styles.flags}>
            {[
              ['🗣️ Speaking', frame?.speaking],
              ['😂 Laughing', frame?.laughing],
            ].map(([label, on]) => (
              <Text
                key={String(label)}
                style={[
                  styles.flag,
                  {
                    borderColor: on ? colors.primary : glassHairline(colors),
                    color: on ? colors.text.primary : colors.text.secondary,
                  },
                  on ? styles.bold : null,
                ]}
              >
                {label}
              </Text>
            ))}
          </View>
          <Text style={[styles.meta, { color: colors.text.secondary }]}>
            Jaw moves in 1.5 s: {frame?.jawTransitions ?? 0} · range {pct(frame?.jawAmplitude)}
          </Text>
        </View>

        <View style={[styles.panel, panel]}>
          <Text style={[styles.sectionTitle, { color: colors.text.primary }]}>
            Face measurements{' '}
            <Text style={[styles.sectionHint, { color: colors.text.secondary }]}>
              after the resting face is taken away
            </Text>
          </Text>
          {FEATURES.map(([key, label]) => (
            <Bar key={key} label={label} value={frame?.features?.[key] || 0} />
          ))}
        </View>

        <View style={[styles.panel, panel]}>
          <Text style={[styles.sectionTitle, { color: colors.text.primary }]}>Label changes</Text>
          {history.length ? (
            history.map((item) => (
              <View key={item.at} style={[styles.historyRow, { borderColor: glassHairline(colors) }]}>
                <Text style={[styles.historyTime, { color: colors.text.secondary }]}>{clockText(item.at)}</Text>
                <Text style={[styles.historyLabel, { color: colors.text.primary }]} numberOfLines={1}>
                  {item.emoji} {item.label}
                  {item.expression !== 'none' ? ` • ${item.expression}` : ''}
                </Text>
                <Text style={[styles.historySince, { color: colors.text.secondary }]}>
                  {item.since !== null ? `+${(item.since / 1000).toFixed(1)} s` : 'first'}
                </Text>
              </View>
            ))
          ) : (
            <Text style={[styles.meta, { color: colors.text.secondary }]}>
              Make a face: smile, raise your brows, talk. Each change appears here.
            </Text>
          )}
        </View>
      </ScrollView>
    </SafeAreaView>
    </GlassBackground>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1 },
  content: { padding: 16, paddingBottom: 40, gap: 12 },
  intro: { fontSize: 14, lineHeight: 20 },
  preview: {
    width: '100%',
    aspectRatio: 3 / 4,
    maxHeight: 420,
    alignSelf: 'center',
    borderRadius: 16,
    borderWidth: 1,
    overflow: 'hidden',
    backgroundColor: '#0b0f17',
  },
  webview: { flex: 1, backgroundColor: '#0b0f17' },
  previewCover: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#0b0f17',
    padding: 16,
  },
  previewText: { color: '#cbd5e1', textAlign: 'center', fontSize: 14 },
  actions: { flexDirection: 'row', gap: 8, flexWrap: 'wrap' },
  button: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 16,
    minHeight: 44,
    borderRadius: 12,
    borderWidth: 1,
  },
  primaryButton: { borderWidth: 0 },
  buttonText: { fontSize: 15, fontWeight: '600' },
  banner: { borderWidth: 1, borderRadius: 12, padding: 10, fontSize: 13, lineHeight: 18 },
  panel: { borderWidth: 1, borderRadius: 14, padding: 14, gap: 6 },
  current: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  currentEmoji: { fontSize: 40, minWidth: 48, textAlign: 'center' },
  currentLabel: { fontSize: 22, fontWeight: '700' },
  meta: { fontSize: 13, lineHeight: 18 },
  flex: { flex: 1 },
  bold: { fontWeight: '700' },
  stats: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  stat: { flexBasis: '47%', flexGrow: 1, borderWidth: 1, borderRadius: 12, padding: 10 },
  statLabel: { fontSize: 11, fontWeight: '600', textTransform: 'uppercase', letterSpacing: 0.3 },
  statValue: { fontSize: 17, fontWeight: '700', marginTop: 2, fontVariant: ['tabular-nums'] },
  sectionTitle: { fontSize: 15, fontWeight: '700', marginBottom: 4 },
  sectionHint: { fontSize: 12, fontWeight: '400' },
  barRow: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 22 },
  barLabel: { width: 128, fontSize: 13 },
  barTrack: { flex: 1, height: 8, borderRadius: 4, overflow: 'visible' },
  barFill: { position: 'absolute', left: 0, top: 0, bottom: 0, borderRadius: 4 },
  barMark: { position: 'absolute', top: -3, bottom: -3, width: 2, marginLeft: -1, opacity: 0.6 },
  barValue: { width: 40, textAlign: 'right', fontSize: 12, fontVariant: ['tabular-nums'] },
  flags: { flexDirection: 'row', gap: 8, flexWrap: 'wrap' },
  flag: { borderWidth: 1, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 4, fontSize: 13 },
  historyRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 7,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  historyTime: { width: 70, fontSize: 12, fontVariant: ['tabular-nums'] },
  historyLabel: { flex: 1, fontSize: 14 },
  historySince: { width: 56, textAlign: 'right', fontSize: 12, fontVariant: ['tabular-nums'] },
});

export default ExpressionTestScreen;
