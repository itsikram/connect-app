import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AppState,
  DeviceEventEmitter,
  Linking,
  SafeAreaView,
  ScrollView,
  type ScrollViewInstance,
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
import { useTabBarScroll } from '../contexts/HeaderVisibilityContext';
import { useTheme } from '../contexts/ThemeContext';
import ScreenHeader from '../components/ScreenHeader';
import { EXPRESSION_LAB_HTML } from '../lib/expressionLabHtml';
import {
  EmotionCheck,
  FaceProfile,
  loadFaceProfile,
  loadLastCheck,
  saveFaceProfile,
  saveLastCheck,
} from '../lib/faceProfile';
import { isCallBusy } from '../lib/callSession';
import { glassFill, glassHairline } from '../theme/glass';
import GlassBackground from '../components/glass/GlassBackground';

/**
 * Menu → Emotions: the same on-device detection a chat uses when face mode is
 * on (one engine, lib/moodEnginePage.ts), on the front camera. Matches the
 * website's /emotion-detector page.
 * - Live: the mood right now, how sure it is, and how the session went.
 * - Teach it your face: the person makes each face once; the detector then
 *   compares with their own faces, here and in chats.
 * - Accuracy check: asks for faces in a mixed order and counts how many were
 *   read right, so the number is measured on this face and camera.
 * Nothing is sent to anyone from here.
 */

type GuideState = {
  kind: 'train' | 'check';
  index: number;
  total: number;
  label: string | null;
  phase: 'ready' | 'hold' | 'done';
  progress: number;
  lost: boolean;
};

type FrameInfo = {
  label: string | null;
  /** The label, or "Unsure" when the face is probably not relaxed either. */
  mood: string | null;
  expression: string;
  emoji: string | null;
  confidence: number;
  face: boolean;
  reliable: boolean;
  emotion: string | null;
  maybe: string | null;
  probabilities: Record<string, number>;
  moods: Record<string, number>;
  guide: GuideState | null;
  fps: number;
  ms: number;
  delegate: string | null;
};

type HistoryItem = { at: number; label: string; expression: string };
type Notice = { tone: 'good' | 'warn' | 'bad'; text: string };
type Phase = 'idle' | 'starting' | 'running' | 'error';

// How to make each face, in plain words.
const FACES: Record<string, { name: string; emoji: string; color: string; hint: string }> = {
  Neutral: { name: 'Relaxed', emoji: '😐', color: '#94A3B8', hint: 'Rest your face, lips closed' },
  Smiling: { name: 'Happy', emoji: '😄', color: '#F59E0B', hint: 'Give a big smile' },
  Angry: { name: 'Angry', emoji: '😠', color: '#EF4444', hint: 'Eyebrows down, lips tight' },
  Sad: { name: 'Sad', emoji: '😢', color: '#3B82F6', hint: 'Mouth corners down, inner brows up' },
  Fear: { name: 'Scared', emoji: '😨', color: '#8B5CF6', hint: 'Eyes wide, mouth stretched sideways' },
  Disgust: { name: 'Disgusted', emoji: '🤢', color: '#22C55E', hint: 'Wrinkle your nose, lift your top lip' },
  Surprised: { name: 'Surprised', emoji: '😲', color: '#EC4899', hint: 'Eyebrows up, mouth open' },
};
const SPOKEN: Record<string, { name: string; emoji: string; color: string }> = {
  Laughing: { name: 'Laughing', emoji: '😂', color: '#FBBF24' },
  Speaking: { name: 'Speaking', emoji: '🗣️', color: '#12C8EA' },
};
const UNSURE = { name: 'Not sure', emoji: '🤔', color: '#64748B' };
const look = (label: string) =>
  FACES[label] || SPOKEN[label] || (label === 'Unsure' ? UNSURE : { name: label, emoji: '', color: '#94A3B8' });
// "Speaking • happy"
const fullName = (label: string, expression?: string) =>
  `${look(label).name}${expression && expression !== 'none' ? ` • ${expression}` : ''}`;
const HISTORY_SIZE = 12;

const pct = (value: number | undefined) =>
  `${Math.round(Math.max(0, Math.min(1, Number(value) || 0)) * 100)}%`;
const clockText = (ms: number) => {
  const d = new Date(ms);
  const two = (n: number) => String(n).padStart(2, '0');
  return `${two(d.getHours())}:${two(d.getMinutes())}:${two(d.getSeconds())}`;
};

const MoodBar = ({ label, value, active }: { label: string; value: number; active: boolean }) => {
  const { colors } = useTheme();
  const face = look(label);
  return (
    <View style={styles.barRow} accessible accessibilityLabel={`${face.name} ${pct(value)}`}>
      <Text
        style={[
          styles.barLabel,
          { color: active ? colors.text.primary : colors.text.secondary },
          active && styles.bold,
        ]}
        numberOfLines={1}
      >
        {face.emoji} {face.name}
      </Text>
      <View style={[styles.barTrack, { backgroundColor: colors.border.primary }]}>
        <View
          style={[
            styles.barFill,
            { width: pct(value) as `${number}%`, backgroundColor: active ? colors.primary : colors.text.secondary },
          ]}
        />
      </View>
      <Text style={[styles.barValue, { color: colors.text.secondary }]}>{pct(value)}</Text>
    </View>
  );
};

const EmotionDetectorScreen = () => {
  const tabBarScroll = useTabBarScroll();
  const { colors, isDarkMode } = useTheme();
  const isFocused = useIsFocused();
  const [permission, requestPermission] = useCameraPermissions();
  const webViewRef = useRef<WebView<{}>>(null);
  const scrollRef = useRef<ScrollViewInstance>(null);
  const pageLoadedRef = useRef(false);
  // A guided run asked for before the camera was running.
  const queuedGuideRef = useRef<GuideState['kind'] | null>(null);

  const [wantRunning, setWantRunning] = useState(false);
  const [phase, setPhase] = useState<Phase>('idle');
  const [problem, setProblem] = useState<string | null>(null);
  const [frame, setFrame] = useState<FrameInfo | null>(null);
  const [loadMs, setLoadMs] = useState<number | null>(null);
  const [history, setHistory] = useState<HistoryItem[]>([]);
  const [guide, setGuide] = useState<GuideState | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [profile, setProfile] = useState<FaceProfile | null>(null);
  const [check, setCheck] = useState<EmotionCheck | null>(null);
  const profileRef = useRef<FaceProfile | null>(null);
  profileRef.current = profile;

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

  const send = useCallback((message: { type: string; [detail: string]: unknown }) => {
    webViewRef.current?.injectJavaScript(
      `window.__labHandle && window.__labHandle(${JSON.stringify(message)}); true;`,
    );
  }, []);

  const startPage = useCallback(() => {
    setPhase('starting');
    if (profileRef.current) send({ type: 'profile', profile: profileRef.current });
    send({ type: 'start' });
  }, [send]);

  useEffect(() => {
    let shown = true;
    Promise.all([loadFaceProfile(), loadLastCheck()]).then(([savedProfile, savedCheck]) => {
      if (!shown) return;
      setProfile(savedProfile);
      setCheck(savedCheck);
      if (savedProfile && pageLoadedRef.current) send({ type: 'profile', profile: savedProfile });
    });
    return () => {
      shown = false;
    };
  }, [send]);

  useEffect(() => {
    if (!running) {
      queuedGuideRef.current = wantRunning ? queuedGuideRef.current : null;
      setGuide(null);
    }
    if (!pageLoadedRef.current) return;
    if (running) {
      startPage();
    } else {
      send({ type: 'stop' });
      setPhase((current) => (current === 'error' ? current : 'idle'));
    }
    // wantRunning is part of running; only its changes matter here.
  }, [running, send, startPage]); // eslint-disable-line react-hooks/exhaustive-deps

  // Leaving the screen turns the camera off.
  useEffect(() => {
    if (!isFocused) setWantRunning(false);
  }, [isFocused]);

  const startCamera = useCallback(async () => {
    setProblem(null);
    setNotice(null);
    if (!permission?.granted) {
      const result = await requestPermission();
      if (!result.granted) {
        queuedGuideRef.current = null;
        setProblem(
          result.canAskAgain
            ? 'Camera access is needed to read your face.'
            : 'Camera access is turned off for Connect. Allow it in the phone settings.',
        );
        setPhase('error');
        return;
      }
    }
    setFrame(null);
    setHistory([]);
    setLoadMs(null);
    setWantRunning(true);
  }, [permission?.granted, requestPermission]);

  const stopCamera = useCallback(() => setWantRunning(false), []);

  const beginGuide = useCallback(
    (kind: GuideState['kind']) => {
      setNotice(null);
      setGuide({ kind, index: 0, total: 0, label: null, phase: 'ready', progress: 0, lost: false });
      send({ type: 'guide', kind });
      scrollRef.current?.scrollTo?.({ y: 0, animated: true });
    },
    [send],
  );

  const startGuide = useCallback(
    (kind: GuideState['kind']) => {
      if (phase === 'running' && running) {
        beginGuide(kind);
        return;
      }
      queuedGuideRef.current = kind;
      startCamera();
    },
    [beginGuide, phase, running, startCamera],
  );

  const cancelGuide = useCallback(() => {
    send({ type: 'guide-cancel' });
    setGuide(null);
  }, [send]);

  const forgetFace = useCallback(() => {
    saveFaceProfile(null);
    setProfile(null);
    send({ type: 'profile', profile: null });
    setNotice({ tone: 'good', text: 'Forgotten. It uses the built-in reading again.' });
  }, [send]);

  const onGuideDone = useCallback((data: any) => {
    setGuide(null);
    if (data.kind === 'check') {
      const result: EmotionCheck = {
        at: Date.now(),
        right: Number(data.right) || 0,
        wrong: Number(data.wrong) || 0,
        unsure: Number(data.unsure) || 0,
        total: Number(data.total) || 0,
        trained: !!profileRef.current,
        steps: Array.isArray(data.steps) ? data.steps : [],
      };
      setCheck(result);
      saveLastCheck(result);
      return;
    }
    if (!data.profile) {
      setNotice({
        tone: 'bad',
        text: "That didn't work: the faces looked too much alike. Try again with bigger expressions and good light on your face.",
      });
      return;
    }
    setProfile(data.profile);
    saveFaceProfile(data.profile);
    const weak: string[] = Array.isArray(data.weak) ? data.weak : [];
    setNotice(
      weak.length
        ? {
            tone: 'warn',
            text: `Saved. Hard to tell from your relaxed face: ${weak
              .map((label) => look(label).name)
              .join(', ')}. The built-in reading is used for ${
              weak.length > 1 ? 'those' : 'that'
            }; teach it again with a bigger expression to improve it.`,
          }
        : { tone: 'good', text: 'Saved. It now knows your faces, here and in chats with face mode on.' },
    );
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
          if (running) startPage();
          break;
        case 'ready':
          setLoadMs(Number(data.loadMs) || null);
          setPhase('running');
          if (queuedGuideRef.current) {
            const kind = queuedGuideRef.current;
            queuedGuideRef.current = null;
            beginGuide(kind);
          }
          break;
        case 'frame':
          setFrame(data as FrameInfo);
          setGuide((data.guide as GuideState) || null);
          break;
        case 'guide-done':
          onGuideDone(data);
          break;
        case 'expression':
          setHistory((items) =>
            [
              { at: Date.now(), label: String(data.label), expression: String(data.expression || 'none') },
              ...items,
            ].slice(0, HISTORY_SIZE),
          );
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
    [beginGuide, onGuideDone, running, startPage],
  );

  const onPageGone = useCallback(() => {
    pageLoadedRef.current = false;
    setWantRunning(false);
    setPhase('idle');
  }, []);

  const live = phase === 'running' && running;
  const asked = live ? guide : null;
  const trouble = !live
    ? null
    : !frame
    ? 'Getting ready…'
    : !frame.face
    ? "I can't see a face. Look at the camera."
    : !frame.reliable
    ? 'Turn your face to the camera.'
    : null;
  const seen = live && !trouble ? frame : null;
  // The big line under the camera. Not sure is said as it is, with what it
  // leans to; "Relaxed" is only for a face that is.
  const unsure = seen?.mood === 'Unsure';
  const maybe = seen?.maybe || null;
  // The bar that stands out: the mood read, or the one it leans to.
  const leading = seen?.emotion === 'Neutral' && seen.probabilities.Neutral < 0.5 ? maybe : seen?.emotion;
  const named = !!seen?.expression && seen.expression !== 'none';
  const maybeSure = maybe && seen ? `${pct(seen.probabilities[maybe])} sure` : '';
  const now = !seen?.label
    ? { emoji: '', label: live ? 'Looking…' : 'Not running', meta: trouble || (live ? 'One moment' : 'Press Start and look at the camera') }
    : !unsure
    ? {
        emoji: seen.emoji || look(seen.label).emoji,
        label: fullName(seen.label, seen.expression),
        meta: maybe && !named ? `Maybe ${look(maybe).name.toLowerCase()}, ${maybeSure}` : `${pct(seen.confidence)} sure`,
      }
    : maybe
    ? { emoji: look(maybe).emoji, label: `Maybe ${look(maybe).name.toLowerCase()}`, meta: maybeSure }
    : { emoji: UNSURE.emoji, label: UNSURE.name, meta: 'No clear mood on your face' };
  const moodMs = Object.entries(frame?.moods || {});
  const moodTotal = moodMs.reduce((sum, [, ms]) => sum + ms, 0);
  const moodShare = moodMs
    .map(([label, ms]) => ({ label, share: ms / (moodTotal || 1) }))
    .filter((item) => item.share >= 0.01)
    .sort((a, b) => b.share - a.share);
  const misses = check ? check.steps.filter((step) => !step.ok) : [];
  const guidedBlocked = callBusy || phase === 'starting' || !!asked;
  const panel = { backgroundColor: glassFill(colors.surface.primary), borderColor: glassHairline(colors) };
  const primary = { backgroundColor: colors.primary, borderColor: colors.primary };
  const toneColor = {
    good: colors.status.success,
    warn: colors.status.warning,
    bad: colors.status.error,
  };

  return (
    <GlassBackground>
    <SafeAreaView style={[styles.container, { backgroundColor: 'transparent' }]}>
      <StatusBar barStyle={isDarkMode ? 'light-content' : 'dark-content'} />
      <ScreenHeader title="Emotion detector" />
      <ScrollView {...tabBarScroll} ref={scrollRef} contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <Text style={[styles.intro, { color: colors.text.secondary }]}>
          See your mood live. It all runs on this phone; your camera picture is never sent or saved.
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
                <Text style={styles.previewText}>Starting… The first time takes a little longer.</Text>
              ) : (
                <Text style={styles.previewEmoji}>😊</Text>
              )}
            </View>
          ) : null}
          {asked && asked.label ? (
            <View style={styles.ask} pointerEvents="none" accessibilityLiveRegion="polite">
              <Text style={styles.askStep}>
                {asked.index + 1} of {asked.total}
              </Text>
              <Text style={styles.askEmoji}>{look(asked.label).emoji}</Text>
              <Text style={styles.askTitle}>
                {asked.phase === 'hold' ? 'Hold it: ' : 'Make this face: '}
                {look(asked.label).name}
              </Text>
              <Text style={styles.askHint}>
                {asked.lost ? "I can't see your face. Look at the camera." : FACES[asked.label]?.hint}
              </Text>
              <View style={styles.askTrack}>
                <View
                  style={[
                    styles.askFill,
                    { width: pct(asked.phase === 'hold' ? asked.progress : 0) as `${number}%` },
                  ]}
                />
              </View>
            </View>
          ) : null}
        </View>

        {!asked ? (
          <View style={[styles.panel, styles.current, panel]} accessibilityLiveRegion="polite">
            {now.emoji ? <Text style={[styles.currentEmoji, unsure && styles.unsure]}>{now.emoji}</Text> : null}
            <View style={styles.flex}>
              <Text style={[styles.currentLabel, { color: colors.text.primary }]}>{now.label}</Text>
              <Text style={[styles.meta, { color: colors.text.secondary }]}>{now.meta}</Text>
            </View>
          </View>
        ) : null}

        <View style={styles.actions}>
          {asked ? (
            <TouchableOpacity
              style={[styles.button, { borderColor: glassHairline(colors) }]}
              onPress={cancelGuide}
              accessibilityRole="button"
            >
              <Text style={[styles.buttonText, { color: colors.text.primary }]}>Cancel</Text>
            </TouchableOpacity>
          ) : wantRunning ? (
            <TouchableOpacity
              style={[styles.button, { borderColor: glassHairline(colors) }]}
              onPress={stopCamera}
              accessibilityRole="button"
            >
              <Icon name="stop" size={18} color={colors.text.primary} />
              <Text style={[styles.buttonText, { color: colors.text.primary }]}>Stop</Text>
            </TouchableOpacity>
          ) : (
            <TouchableOpacity
              style={[styles.button, primary, { opacity: callBusy ? 0.5 : 1 }]}
              onPress={startCamera}
              disabled={callBusy}
              accessibilityRole="button"
            >
              <Icon name="play-arrow" size={18} color={colors.onPrimary} />
              <Text style={[styles.buttonText, { color: colors.onPrimary }]}>Start</Text>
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
        {notice ? (
          <Text style={[styles.banner, { color: toneColor[notice.tone], borderColor: toneColor[notice.tone] }]}>
            {notice.text}
          </Text>
        ) : null}

        <View style={[styles.panel, panel]}>
          <Text style={[styles.sectionTitle, { color: colors.text.primary }]}>What it sees</Text>
          {Object.keys(FACES).map((label) => (
            <MoodBar
              key={label}
              label={label}
              value={seen?.probabilities?.[label] || 0}
              active={label === leading}
            />
          ))}
        </View>

        <View style={[styles.panel, panel]}>
          <Text style={[styles.sectionTitle, { color: colors.text.primary }]}>Make it accurate for you</Text>
          <Text style={[styles.meta, { color: colors.text.secondary }]}>
            Faces differ, so first teach it yours: make 7 faces, about 25 seconds. Chats with face mode on use it too.
          </Text>
          <View style={styles.actions}>
            <TouchableOpacity
              style={[
                styles.button,
                profile ? { borderColor: glassHairline(colors) } : primary,
                { opacity: guidedBlocked ? 0.5 : 1 },
              ]}
              onPress={() => startGuide('train')}
              disabled={guidedBlocked}
              accessibilityRole="button"
            >
              <Text style={[styles.buttonText, { color: profile ? colors.text.primary : colors.onPrimary }]}>
                {profile ? 'Teach it again' : 'Teach it your face'}
              </Text>
            </TouchableOpacity>
            {profile && !asked ? (
              <TouchableOpacity style={styles.link} onPress={forgetFace} accessibilityRole="button">
                <Text style={[styles.linkText, { color: colors.text.secondary }]}>Forget my face</Text>
              </TouchableOpacity>
            ) : null}
          </View>
          {profile ? (
            <Text style={[styles.meta, { color: colors.text.secondary }]}>
              Taught on {new Date(profile.at).toLocaleDateString()}. Saved only on this phone.
            </Text>
          ) : null}

          <Text style={[styles.subTitle, { color: colors.text.primary }]}>Accuracy check</Text>
          {check ? (
            <View style={styles.checkResult}>
              <Text style={[styles.checkScore, { color: colors.text.primary }]}>
                {`${check.right} right · ${check.wrong} wrong · ${check.unsure} not sure`}
              </Text>
              <Text style={[styles.meta, { color: colors.text.secondary }]}>
                Of {check.total} faces on {new Date(check.at).toLocaleDateString()}
                {check.trained ? '' : ', before teaching it your face'}.
                {check.unsure
                  ? ' Not sure means it said so instead of guessing: make the face bigger, with light on your face.'
                  : ''}
              </Text>
            </View>
          ) : (
            <Text style={[styles.meta, { color: colors.text.secondary }]}>
              It asks for 14 faces in a mixed order and counts what it reads right, wrong, and is not sure of.
            </Text>
          )}
          {misses.map((step, index) => (
            <Text key={`${step.label}-${index}`} style={[styles.meta, { color: colors.text.secondary }]}>
              {look(step.label).emoji} {look(step.label).name}:{' '}
              {step.unsure
                ? step.leaned
                  ? 'leaned that way, but not sure enough'
                  : 'not sure'
                : `read as ${step.seen ? `${look(step.seen).emoji} ${look(step.seen).name}` : 'nothing'}`}
            </Text>
          ))}
          <View style={styles.actions}>
            <TouchableOpacity
              style={[styles.button, { borderColor: glassHairline(colors), opacity: guidedBlocked ? 0.5 : 1 }]}
              onPress={() => startGuide('check')}
              disabled={guidedBlocked}
              accessibilityRole="button"
            >
              <Text style={[styles.buttonText, { color: colors.text.primary }]}>
                {check ? 'Check again' : 'Check accuracy'}
              </Text>
            </TouchableOpacity>
          </View>
        </View>

        {moodShare.length ? (
          <View style={[styles.panel, panel]}>
            <Text style={[styles.sectionTitle, { color: colors.text.primary }]}>This session</Text>
            <View style={styles.share}>
              {moodShare.map(({ label, share }) => (
                <View key={label} style={{ flex: share, backgroundColor: look(label).color }} />
              ))}
            </View>
            <View style={styles.shareList}>
              {moodShare.map(({ label, share }) => (
                <View key={label} style={styles.shareItem}>
                  <View style={[styles.dot, { backgroundColor: look(label).color }]} />
                  <Text style={[styles.meta, { color: colors.text.primary }]}>
                    {look(label).name} {pct(share)}
                  </Text>
                </View>
              ))}
            </View>
            {history.map((item, index) => (
              <View key={`${item.at}-${index}`} style={[styles.historyRow, { borderColor: glassHairline(colors) }]}>
                <Text style={[styles.historyTime, { color: colors.text.secondary }]}>{clockText(item.at)}</Text>
                <Text style={[styles.historyLabel, { color: colors.text.primary }]} numberOfLines={1}>
                  {look(item.label).emoji} {fullName(item.label, item.expression)}
                </Text>
              </View>
            ))}
          </View>
        ) : null}

        <Text style={[styles.foot, { color: colors.text.secondary }]}>
          To show your mood to the person you are chatting with, turn on Face mode in Settings › Chats. They see
          what this screen shows, the moment it changes, and a new message gets your mood as a reaction. It reads
          faces, not feelings.
        </Text>
        {live && frame ? (
          <Text style={[styles.tech, { color: colors.text.secondary }]}>
            {Math.round(frame.fps)} frames a second · {frame.ms} ms each · {frame.delegate || '–'}
            {loadMs ? ` · ready in ${(loadMs / 1000).toFixed(1)} s` : ''}
          </Text>
        ) : null}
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
  previewText: { color: '#cbd5e1', textAlign: 'center', fontSize: 14, paddingHorizontal: 24 },
  previewEmoji: { fontSize: 56, opacity: 0.5 },
  ask: {
    position: 'absolute',
    left: 8,
    right: 8,
    bottom: 8,
    alignItems: 'center',
    borderRadius: 14,
    paddingVertical: 10,
    paddingHorizontal: 14,
    backgroundColor: 'rgba(11, 15, 23, 0.82)',
    gap: 2,
  },
  askStep: { color: '#cbd5e1', fontSize: 12 },
  askEmoji: { fontSize: 34 },
  askTitle: { color: '#ffffff', fontSize: 17, fontWeight: '700', textAlign: 'center' },
  askHint: { color: '#e2e8f0', fontSize: 13, textAlign: 'center' },
  askTrack: {
    alignSelf: 'stretch',
    height: 6,
    borderRadius: 3,
    marginTop: 6,
    overflow: 'hidden',
    backgroundColor: 'rgba(255, 255, 255, 0.2)',
  },
  askFill: { height: 6, borderRadius: 3, backgroundColor: '#12C8EA' },
  actions: { flexDirection: 'row', gap: 8, flexWrap: 'wrap', alignItems: 'center' },
  button: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 16,
    minHeight: 44,
    borderRadius: 12,
    borderWidth: 1,
  },
  link: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 6 },
  linkText: { fontSize: 14, textDecorationLine: 'underline' },
  buttonText: { fontSize: 15, fontWeight: '600' },
  banner: { borderWidth: 1, borderRadius: 12, padding: 10, fontSize: 13, lineHeight: 18 },
  panel: { borderWidth: 1, borderRadius: 14, padding: 14, gap: 6 },
  current: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  currentEmoji: { fontSize: 40, minWidth: 48, textAlign: 'center' },
  unsure: { opacity: 0.55 },
  currentLabel: { fontSize: 22, fontWeight: '700' },
  meta: { fontSize: 13, lineHeight: 18 },
  flex: { flex: 1 },
  bold: { fontWeight: '700' },
  sectionTitle: { fontSize: 15, fontWeight: '700', marginBottom: 4 },
  subTitle: { fontSize: 14, fontWeight: '700', marginTop: 8 },
  checkResult: { gap: 2 },
  checkScore: { fontSize: 18, fontWeight: '800', fontVariant: ['tabular-nums'] },
  barRow: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 22 },
  barLabel: { width: 128, fontSize: 13 },
  barTrack: { flex: 1, height: 8, borderRadius: 4, overflow: 'hidden' },
  barFill: { height: 8, borderRadius: 4 },
  barValue: { width: 40, textAlign: 'right', fontSize: 12, fontVariant: ['tabular-nums'] },
  share: { flexDirection: 'row', height: 12, borderRadius: 6, overflow: 'hidden' },
  shareList: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 14, rowGap: 4, marginBottom: 4 },
  shareItem: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  dot: { width: 9, height: 9, borderRadius: 5 },
  historyRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 7,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  historyTime: { width: 70, fontSize: 12, fontVariant: ['tabular-nums'] },
  historyLabel: { flex: 1, fontSize: 14 },
  foot: { fontSize: 13, lineHeight: 18 },
  tech: { fontSize: 12, textAlign: 'center', fontVariant: ['tabular-nums'] },
});

export default EmotionDetectorScreen;
