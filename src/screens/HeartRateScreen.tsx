import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AppState,
  DeviceEventEmitter,
  Linking,
  Platform,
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
import AsyncStorage from '@react-native-async-storage/async-storage';
import Icon from 'react-native-vector-icons/MaterialIcons';
import { useTabBarScroll } from '../contexts/HeaderVisibilityContext';
import { useTheme } from '../contexts/ThemeContext';
import ScreenHeader from '../components/ScreenHeader';
import { HEART_RATE_HTML } from '../lib/heartRateHtml';
import { isCallBusy } from '../lib/callSession';
import { mirrorHealth } from '../lib/healthWidget';

/**
 * Menu → Heart rate: measures pulse (BPM) with the camera, two ways:
 * - Fingertip: a fingertip over the back camera with the flash on (most
 *   accurate).
 * - Face: the front camera reads the skin colour of the forehead and cheeks
 *   (for when the flash can't be used, e.g. iPhone WebViews).
 * The camera page (lib/heartRateHtml.ts) runs the same estimator as the
 * website's /heart-rate. Readings stay on the phone.
 */

export type HeartRateMode = 'finger' | 'face';

// Must match PULSE_MODES in the estimator (web/src/utils/pulseEstimator.js).
export const MEASURE_SECONDS: Record<HeartRateMode, number> = { finger: 20, face: 30 };
const HISTORY_KEY = 'heartRateHistory';
const MODE_KEY = 'heartRateMode';
const HISTORY_SIZE = 10;
const ACCENT = '#057A97';
// iPhone WebViews can't turn on the flash, so the face works better there.
const DEFAULT_MODE: HeartRateMode = Platform.OS === 'ios' ? 'face' : 'finger';

type Phase = 'idle' | 'starting' | 'measuring' | 'done' | 'error';
type Reading = { bpm: number; quality: number; at: number; mode?: HeartRateMode };
type Tracking = 'loading' | 'landmarks' | 'guide' | null;
type Hint = 'dark' | 'bright' | 'still' | null;

/** Why a scan ended without a reading (the camera page's `reason`), and what to do. */
export const noReadingText = (mode: HeartRateMode, torch: boolean, reason?: string) => {
  if (reason === 'no-picture')
    return "The camera didn't give a picture. Close other apps that use the camera, then press Start again.";
  if (mode === 'face') {
    if (reason === 'no-contact')
      return 'No face was found. Press Start again and keep your face in the frame, in good light.';
    if (reason === 'dark')
      return "There wasn't enough light on your face. Face a window or a bright lamp, then try again. Or use Fingertip mode.";
    return "Couldn't get a steady reading. Face a window or a bright lamp so your face is evenly lit, keep your head still, don't talk, and avoid flickering light.";
  }
  if (reason === 'no-contact')
    return 'No fingertip was found on the camera. Press Start again, then cover the back camera lens completely with your fingertip.';
  if (reason === 'dark')
    return torch
      ? 'Not enough light came through your finger. Cover the flash as well as the camera with the same fingertip, press lightly, and try again.'
      : "It was too dark to measure. The flash couldn't be turned on, so hold your fingertip up to a bright lamp or window, or try Face mode.";
  if (reason === 'bright')
    return 'The light washed out the picture. Lay your fingertip flat over the camera lens so it covers it completely, and try again.';
  return torch
    ? "Couldn't get a steady reading. Cover the camera and flash fully with your fingertip, rest your hand on something, press lightly, and keep still."
    : "Couldn't get a steady reading. The flash couldn't be turned on, so measure in bright light (light shining through your fingertip), or try Face mode.";
};

/** What to fix while a scan is running (the camera page's `hint`). */
export const hintText = (hint: Hint, torch: boolean, face = false) =>
  face
    ? hint === 'dark'
      ? 'Your face is quite dark. Face a window or a bright lamp.'
      : hint === 'still'
      ? "The signal is unsteady. Keep your head still, don't talk, and keep the light steady."
      : ''
    : hint === 'dark'
    ? torch
      ? 'Very little light is getting through. Cover the flash too, with the same fingertip.'
      : "It's too dark. Hold your fingertip up to a bright lamp or window."
    : hint === 'bright'
    ? 'The light is washing out the picture. Lay your fingertip flat over the camera lens.'
    : hint === 'still'
    ? 'The signal is unsteady. Rest your hand on something, press lightly and keep still.'
    : '';

export const heartRateZone = (bpm: number) =>
  bpm < 60
    ? { label: 'Low', color: '#0284C7' }
    : bpm <= 100
    ? { label: 'Normal (resting)', color: '#16A34A' }
    : { label: 'High', color: '#D97706' };

export const signalLabel = (quality: number) =>
  quality >= 0.7 ? 'Strong signal' : quality >= 0.45 ? 'Good signal' : 'Fair signal';

const MODES: { id: HeartRateMode; icon: string; label: string; hint: string }[] = [
  { id: 'finger', icon: 'fingerprint', label: 'Fingertip', hint: 'Back camera + flash' },
  { id: 'face', icon: 'face', label: 'Face', hint: 'Front camera' },
];

const HeartRateScreen = () => {
  const tabBarScroll = useTabBarScroll();
  const { colors, isDarkMode } = useTheme();
  const isFocused = useIsFocused();
  const [permission, requestPermission] = useCameraPermissions();
  const webViewRef = useRef<WebView<{}>>(null);
  const pageLoadedRef = useRef(false);

  const [mode, setMode] = useState<HeartRateMode>(DEFAULT_MODE);
  const [wantRunning, setWantRunning] = useState(false);
  const [phase, setPhase] = useState<Phase>('idle');
  const [problem, setProblem] = useState<string | null>(null);
  const [contact, setContact] = useState(false);
  const [extended, setExtended] = useState(false);
  const [away, setAway] = useState(false); // the fingertip slipped off a moment ago
  const [hint, setHint] = useState<Hint>(null);
  const [progress, setProgress] = useState(0);
  const [liveBpm, setLiveBpm] = useState<number | null>(null);
  const [torch, setTorch] = useState<boolean | null>(null);
  const [tracking, setTracking] = useState<Tracking>(null);
  const [tip, setTip] = useState<string | null>(null);
  const [result, setResult] = useState<Reading | null>(null);
  const [history, setHistory] = useState<Reading[]>([]);

  useEffect(() => {
    AsyncStorage.getItem(HISTORY_KEY)
      .then((raw) => {
        const items = raw ? JSON.parse(raw) : [];
        if (Array.isArray(items)) setHistory(items.slice(0, HISTORY_SIZE));
      })
      .catch(() => {});
    AsyncStorage.getItem(MODE_KEY)
      .then((saved) => {
        if (saved === 'finger' || saved === 'face') setMode(saved);
      })
      .catch(() => {});
  }, []);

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

  // The camera and flash run only while this screen is in front and no call holds the camera.
  const running = wantRunning && isFocused && appActive && !callBusy && !!permission?.granted;

  const send = useCallback((command: { type: 'start'; mode: HeartRateMode } | { type: 'stop' }) => {
    webViewRef.current?.injectJavaScript(
      `window.__hrHandle && window.__hrHandle(${JSON.stringify(command)}); true;`,
    );
  }, []);

  const resetLive = useCallback(() => {
    setContact(false);
    setExtended(false);
    setAway(false);
    setHint(null);
    setProgress(0);
    setLiveBpm(null);
    setTip(null);
  }, []);

  useEffect(() => {
    if (!pageLoadedRef.current) return;
    if (running) {
      setPhase('starting');
      send({ type: 'start', mode });
    } else {
      send({ type: 'stop' });
      resetLive();
      setPhase((current) => (current === 'measuring' || current === 'starting' ? 'idle' : current));
    }
    // A mode change can't happen while running (the switch is disabled).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [running, send, resetLive]);

  useEffect(() => {
    if (!isFocused) setWantRunning(false);
  }, [isFocused]);

  const chooseMode = useCallback((next: HeartRateMode) => {
    setMode(next);
    setPhase('idle');
    setProblem(null);
    setResult(null);
    setTorch(null);
    setTracking(null);
    AsyncStorage.setItem(MODE_KEY, next).catch(() => {});
  }, []);

  const startMeasuring = useCallback(async () => {
    setProblem(null);
    if (!permission?.granted) {
      const answer = await requestPermission();
      if (!answer.granted) {
        setProblem(
          answer.canAskAgain
            ? 'Camera access is needed to measure your pulse.'
            : 'Camera access is turned off for Connect. Allow it in the phone settings.',
        );
        setPhase('error');
        return;
      }
    }
    setResult(null);
    resetLive();
    setTorch(null);
    setTracking(null);
    setWantRunning(true);
  }, [permission?.granted, requestPermission, resetLive]);

  const stopMeasuring = useCallback(() => setWantRunning(false), []);

  const saveReading = useCallback((reading: Reading) => {
    setHistory((items) => {
      const next = [reading, ...items].slice(0, HISTORY_SIZE);
      AsyncStorage.setItem(HISTORY_KEY, JSON.stringify(next))
        .catch(() => {})
        // The Health widget on the home screen shows the newest reading.
        .then(mirrorHealth);
      return next;
    });
  }, []);

  const clearHistory = useCallback(() => {
    setHistory([]);
    AsyncStorage.removeItem(HISTORY_KEY)
      .catch(() => {})
      .then(mirrorHealth);
  }, []);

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
            send({ type: 'start', mode });
          }
          break;
        case 'ready':
          setTorch(data.mode === 'finger' ? Boolean(data.torch) : null);
          setTracking(data.mode === 'face' ? 'loading' : null);
          setPhase('measuring');
          break;
        case 'tracking':
          setTracking(data.tracking === 'landmarks' ? 'landmarks' : 'guide');
          break;
        case 'frame':
          setContact(Boolean(data.contact));
          setExtended(Boolean(data.extended));
          setAway(Boolean(data.away));
          setHint(data.hint === 'dark' || data.hint === 'bright' || data.hint === 'still' ? data.hint : null);
          setProgress(Number(data.progress) || 0);
          setLiveBpm(typeof data.live === 'number' ? data.live : null);
          setTip(typeof data.tip === 'string' ? data.tip : null);
          break;
        case 'result': {
          const reading: Reading = {
            bpm: Number(data.bpm),
            quality: Number(data.quality) || 0,
            mode: data.mode === 'face' ? 'face' : 'finger',
            at: Date.now(),
          };
          setWantRunning(false);
          setResult(reading);
          setPhase('done');
          resetLive();
          saveReading(reading);
          break;
        }
        case 'no-result':
          setWantRunning(false);
          setProblem(
            noReadingText(data.mode === 'face' ? 'face' : 'finger', Boolean(data.torch), data.reason),
          );
          setPhase('error');
          break;
        case 'camera-error':
          setWantRunning(false);
          setProblem(
            data.name === 'NotAllowedError' || data.name === 'SecurityError'
              ? 'The camera was not allowed.'
              : `The camera could not start (${data.message || data.name}). Close other apps using it and try again.`,
          );
          setPhase('error');
          break;
        case 'camera-ended':
          setWantRunning(false);
          setProblem('The camera stopped (another app may have taken it).');
          setPhase('error');
          break;
        default:
          break;
      }
    },
    [running, send, mode, saveReading, resetLive],
  );

  const onPageGone = useCallback(() => {
    pageLoadedRef.current = false;
    setWantRunning(false);
    setPhase('idle');
  }, []);

  const face = mode === 'face';
  const seconds = MEASURE_SECONDS[mode];
  const measuring = wantRunning && (phase === 'starting' || phase === 'measuring');
  const shownBpm = phase === 'done' && result ? result.bpm : liveBpm;
  const zone = phase === 'done' && result ? heartRateZone(result.bpm) : null;
  const countdown = `${Math.max(0, Math.ceil(seconds * (1 - progress)))} s`;
  let status: string;
  if (phase === 'starting') status = 'Starting the camera…';
  else if (phase === 'measuring') {
    if (face) {
      status =
        tracking === 'loading'
          ? 'Getting face tracking ready…'
          : !contact
          ? tip === 'closer'
            ? 'Move a little closer to the camera'
            : tip === 'bright'
            ? 'Too much light on your face. Turn away from the lamp or the sun a little.'
            : tip === 'dark'
            ? 'Your face is too dark. Face a window or a bright lamp.'
            : tracking === 'guide'
            ? 'Fit your face inside the oval'
            : 'Look at the camera, face in view'
          : away
          ? 'Keep your face in view'
          : extended
          ? 'Almost there… keep still'
          : `Hold still and breathe normally… ${countdown}`;
    } else {
      status = !contact
        ? `Place your fingertip over the back camera${torch ? ' and flash' : ''}`
        : away
        ? 'Keep your fingertip on the camera'
        : extended
        ? 'Almost there… keep still'
        : `Hold still… ${countdown}`;
    }
  } else if (phase === 'done') status = 'Done. Measure again any time.';
  else
    status = face
      ? 'Press Start, then look at the front camera with your face evenly lit.'
      : 'Press Start, then cover the back camera and flash with your fingertip.';
  const steps = face
    ? [
        'Sit down and rest for a minute.',
        'Face a window or a bright lamp so your face is evenly lit, without flicker or a bright light behind you.',
        'Hold the phone steady at arm’s length or closer, face in the frame.',
        `Keep still and don't talk for ${seconds} seconds.`,
      ]
    : [
        'Sit down and rest for a minute.',
        'Gently cover the back camera and flash with your fingertip.',
        `Keep still for ${seconds} seconds. Don't press hard.`,
      ];
  const panel = { backgroundColor: colors.surface.primary, borderColor: colors.border.primary };

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: colors.background.primary }]}>
      <StatusBar barStyle={isDarkMode ? 'light-content' : 'dark-content'} />
      <ScreenHeader title="Heart rate" />
      <ScrollView {...tabBarScroll} contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <Text style={[styles.intro, { color: colors.text.secondary }]}>
          Measure your pulse with the camera. It runs on this phone only; nothing is uploaded.
        </Text>

        <View style={styles.modes} accessibilityRole="radiogroup">
          {MODES.map((m) => {
            const active = mode === m.id;
            return (
              <TouchableOpacity
                key={m.id}
                style={[
                  styles.mode,
                  panel,
                  active && { borderColor: colors.primary, borderWidth: 2 },
                  wantRunning && !active && { opacity: 0.5 },
                ]}
                onPress={() => chooseMode(m.id)}
                disabled={wantRunning}
                accessibilityRole="radio"
                accessibilityState={{ checked: active, disabled: wantRunning }}
              >
                <Icon name={m.icon} size={22} color={active ? colors.primary : colors.text.secondary} />
                <View style={styles.modeText}>
                  <Text style={[styles.modeLabel, { color: colors.text.primary }]}>{m.label}</Text>
                  <Text style={[styles.modeHint, { color: colors.text.secondary }]}>{m.hint}</Text>
                </View>
              </TouchableOpacity>
            );
          })}
        </View>

        <View style={[styles.panel, styles.main, panel, contact && { borderColor: colors.primary }]}>
          <View style={styles.readout} accessibilityLiveRegion="polite">
            <Icon name="favorite" size={34} color={colors.primary} />
            <Text style={[styles.bpm, { color: colors.text.primary }]}>{shownBpm || '--'}</Text>
            <Text style={[styles.unit, { color: colors.text.secondary }]}>BPM</Text>
          </View>
          {zone && result ? (
            <View style={styles.tags}>
              <Text style={[styles.zone, { color: zone.color, borderColor: zone.color }]}>{zone.label}</Text>
              <Text style={[styles.meta, { color: colors.text.secondary }]}>{signalLabel(result.quality)}</Text>
            </View>
          ) : null}

          <View style={[styles.waveBox, face && measuring && styles.faceBox]}>
            <WebView
              ref={webViewRef}
              source={{ html: HEART_RATE_HTML, baseUrl: 'https://localhost/' }}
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

          <View
            style={[styles.progressTrack, { backgroundColor: colors.border.primary }]}
            accessibilityRole="progressbar"
            accessibilityValue={{ min: 0, max: 100, now: Math.round(progress * 100) }}
          >
            <View style={[styles.progressFill, { width: `${progress * 100}%` }]} />
          </View>
          <Text style={[styles.status, { color: colors.text.primary }]}>{status}</Text>
          {measuring && contact && !away && hint && hintText(hint, Boolean(torch), face) ? (
            <Text
              style={[styles.meta, styles.center, styles.hint, { color: colors.text.primary }]}
              accessibilityLiveRegion="polite"
            >
              {hintText(hint, Boolean(torch), face)}
            </Text>
          ) : null}
          {measuring && !face && torch === false ? (
            <Text style={[styles.meta, styles.center, { color: colors.text.secondary }]}>
              The flash could not be turned on. Measure in bright light, or try Face mode.
            </Text>
          ) : null}
          {measuring && face && tracking === 'guide' ? (
            <Text style={[styles.meta, styles.center, { color: colors.text.secondary }]}>
              Face tracking isn't available right now, so keep your face inside the oval.
            </Text>
          ) : null}

          <View style={styles.actions}>
            {wantRunning ? (
              <TouchableOpacity
                style={[styles.button, { borderColor: colors.border.primary }]}
                onPress={stopMeasuring}
                accessibilityRole="button"
              >
                <Icon name="stop" size={18} color={colors.text.primary} />
                <Text style={[styles.buttonText, { color: colors.text.primary }]}>Stop</Text>
              </TouchableOpacity>
            ) : (
              <TouchableOpacity
                style={[styles.button, styles.primaryButton, { opacity: callBusy ? 0.5 : 1 }]}
                onPress={startMeasuring}
                disabled={callBusy}
                accessibilityRole="button"
              >
                <Icon name="play-arrow" size={18} color="#fff" />
                <Text style={[styles.buttonText, { color: '#fff' }]}>
                  {phase === 'done' ? 'Measure again' : 'Start'}
                </Text>
              </TouchableOpacity>
            )}
            {problem && permission && !permission.granted && !permission.canAskAgain ? (
              <TouchableOpacity
                style={[styles.button, { borderColor: colors.border.primary }]}
                onPress={() => Linking.openSettings()}
                accessibilityRole="button"
              >
                <Text style={[styles.buttonText, { color: colors.text.primary }]}>Open settings</Text>
              </TouchableOpacity>
            ) : null}
          </View>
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

        <View style={[styles.panel, panel]}>
          <Text style={[styles.sectionTitle, { color: colors.text.primary }]}>How to measure</Text>
          {steps.map((line, i) => (
            <Text key={line} style={[styles.meta, { color: colors.text.secondary }]}>
              {i + 1}. {line}
            </Text>
          ))}
          <Text style={[styles.meta, styles.note, { color: colors.text.secondary }]}>
            {face
              ? 'Fingertip mode with the flash is the most accurate.'
              : 'No flash? Face mode uses the front camera instead.'}
          </Text>
        </View>

        {history.length ? (
          <View style={[styles.panel, panel]}>
            <View style={styles.historyHead}>
              <Text style={[styles.sectionTitle, { color: colors.text.primary }]}>Recent readings</Text>
              <TouchableOpacity onPress={clearHistory} accessibilityRole="button">
                <Text style={[styles.link, { color: colors.primary }]}>Clear</Text>
              </TouchableOpacity>
            </View>
            {history.map((item) => (
              <View key={item.at} style={[styles.historyRow, { borderTopColor: colors.border.primary }]}>
                <View style={styles.historyLeft}>
                  <Icon
                    name={item.mode === 'face' ? 'face' : 'fingerprint'}
                    size={16}
                    color={colors.text.secondary}
                    accessibilityLabel={item.mode === 'face' ? 'Face' : 'Fingertip'}
                  />
                  <Text style={[styles.historyBpm, { color: colors.text.primary }]}>{item.bpm} BPM</Text>
                </View>
                <Text style={[styles.meta, { color: colors.text.secondary }]}>
                  {new Date(item.at).toLocaleString()}
                </Text>
              </View>
            ))}
          </View>
        ) : null}

        <Text style={[styles.disclaimer, { color: colors.text.secondary }]}>
          For wellness use only. This is not a medical device and should not be used to diagnose or
          treat any condition.
        </Text>
      </ScrollView>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1 },
  content: { padding: 16, paddingBottom: 40, gap: 12 },
  intro: { fontSize: 14, lineHeight: 20 },
  modes: { flexDirection: 'row', gap: 8 },
  mode: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderWidth: 1,
    borderRadius: 14,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  modeText: { flex: 1 },
  modeLabel: { fontSize: 15, fontWeight: '700' },
  modeHint: { fontSize: 12 },
  panel: { borderWidth: 1, borderRadius: 16, padding: 14, gap: 6 },
  main: { alignItems: 'center', gap: 10 },
  readout: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 4 },
  bpm: { fontSize: 64, fontWeight: '800', fontVariant: ['tabular-nums'], minWidth: 90, textAlign: 'center' },
  unit: { fontSize: 18, fontWeight: '700', alignSelf: 'flex-end', marginBottom: 12 },
  tags: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  zone: { borderWidth: 1, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 3, fontSize: 13, fontWeight: '700' },
  waveBox: { alignSelf: 'stretch', height: 110, borderRadius: 12, overflow: 'hidden', backgroundColor: '#0b0f17' },
  faceBox: { height: 320 },
  webview: { flex: 1, backgroundColor: '#0b0f17' },
  progressTrack: { alignSelf: 'stretch', height: 8, borderRadius: 4, overflow: 'hidden' },
  progressFill: { height: '100%', backgroundColor: ACCENT },
  status: { fontSize: 15, fontWeight: '600', textAlign: 'center' },
  meta: { fontSize: 13, lineHeight: 19 },
  center: { textAlign: 'center' },
  hint: { fontWeight: '600' },
  note: { marginTop: 4 },
  actions: { flexDirection: 'row', gap: 8, flexWrap: 'wrap', justifyContent: 'center', marginTop: 4 },
  button: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minHeight: 46,
    paddingHorizontal: 24,
    borderRadius: 999,
    borderWidth: 1,
  },
  primaryButton: { borderWidth: 0, backgroundColor: ACCENT },
  buttonText: { fontSize: 16, fontWeight: '700' },
  banner: { borderWidth: 1, borderRadius: 12, padding: 10, fontSize: 13, lineHeight: 18 },
  sectionTitle: { fontSize: 15, fontWeight: '700', marginBottom: 2 },
  historyHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  link: { fontSize: 14, fontWeight: '600' },
  historyRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingVertical: 8,
  },
  historyLeft: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  historyBpm: { fontSize: 15, fontWeight: '700', fontVariant: ['tabular-nums'] },
  disclaimer: { fontSize: 12, lineHeight: 17 },
});

export default HeartRateScreen;
