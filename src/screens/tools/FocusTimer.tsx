import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, AppState, ScrollView, StyleSheet, Text, TouchableOpacity, Vibration, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useNavigation } from '@react-navigation/native';
import * as Notifications from 'expo-notifications';
import Svg, { Circle } from 'react-native-svg';
import { useTabBarScroll } from '../../contexts/HeaderVisibilityContext';
import { useTheme } from '../../contexts/ThemeContext';
import api from '../../lib/api';
import { ToolHeader, openComposer } from './toolShared';
import { glassFill, glassHairline } from '../../theme/glass';
import GlassBackground from '../../components/glass/GlassBackground';

type SessionType = 'focus' | 'short' | 'long';

const PRESETS: Record<SessionType, { minutes: number; label: string }> = {
  focus: { minutes: 25, label: 'Focus' },
  short: { minutes: 5, label: 'Short Break' },
  long: { minutes: 15, label: 'Long Break' },
};

const ACCENT = '#057A97';
const RING = 260;
const STROKE = 14;
const RADIUS = (RING - STROKE) / 2;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;

const presetMs = (type: SessionType) => PRESETS[type].minutes * 60 * 1000;

const formatTime = (ms: number) => {
  const total = Math.max(0, Math.ceil(ms / 1000));
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
};

const FocusTimer = () => {
  const tabBarScroll = useTabBarScroll();
  const navigation = useNavigation();
  const { colors } = useTheme();
  const [sessionType, setSessionType] = useState<SessionType>('focus');
  const [remainingMs, setRemainingMs] = useState(presetMs('focus'));
  // While running, the end time is the source of truth so the timer keeps
  // counting correctly when the app is in the background.
  const [endAt, setEndAt] = useState<number | null>(null);
  const [isPaused, setIsPaused] = useState(false);
  const [completedSessions, setCompletedSessions] = useState(0);
  const [justCompleted, setJustCompleted] = useState(false);
  const notificationIdRef = useRef<string | null>(null);
  const sessionTypeRef = useRef(sessionType);
  sessionTypeRef.current = sessionType;

  const isRunning = endAt !== null || isPaused;

  useEffect(() => {
    api
      .get('/timer')
      .then((response) => {
        if (response.data?.success) setCompletedSessions(response.data.session?.completedSessions || 0);
      })
      .catch((error) => console.error('Error loading timer session:', error));
  }, []);

  const cancelNotification = useCallback(async () => {
    const id = notificationIdRef.current;
    notificationIdRef.current = null;
    if (id) await Notifications.cancelScheduledNotificationAsync(id).catch(() => {});
  }, []);

  const scheduleNotification = useCallback(
    async (at: number) => {
      await cancelNotification();
      try {
        const permission = await Notifications.getPermissionsAsync();
        const granted = permission.granted || (await Notifications.requestPermissionsAsync()).granted;
        if (!granted || at <= Date.now() + 1000) return;
        notificationIdRef.current = await Notifications.scheduleNotificationAsync({
          content: { title: 'Timer Complete!', body: `${PRESETS[sessionTypeRef.current].label} session finished.` },
          trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: new Date(at) },
        });
      } catch (_) {
        // A missed reminder must never break the timer itself.
      }
    },
    [cancelNotification],
  );

  useEffect(() => () => void cancelNotification(), [cancelNotification]);

  const handleComplete = useCallback(async () => {
    const type = sessionTypeRef.current;
    setEndAt(null);
    setIsPaused(false);
    setRemainingMs(0);
    setJustCompleted(true);
    notificationIdRef.current = null;
    if (AppState.currentState === 'active') Vibration.vibrate([0, 400, 200, 400]);
    if (type === 'focus') {
      try {
        const response = await api.post('/timer/update', { sessionType: 'focus' });
        if (response.data?.success) setCompletedSessions(response.data.session?.completedSessions || 0);
      } catch (error) {
        console.error('Error updating timer session:', error);
        Alert.alert('Focus Timer', 'Failed to save session');
      }
    }
  }, []);

  useEffect(() => {
    if (endAt === null) return undefined;
    const tick = () => {
      const left = endAt - Date.now();
      if (left <= 0) {
        handleComplete();
      } else {
        setRemainingMs(left);
      }
    };
    tick();
    const interval = setInterval(tick, 250);
    return () => clearInterval(interval);
  }, [endAt, handleComplete]);

  const handleStart = () => {
    const ms = remainingMs > 0 ? remainingMs : presetMs(sessionType);
    const at = Date.now() + ms;
    setRemainingMs(ms);
    setJustCompleted(false);
    setIsPaused(false);
    setEndAt(at);
    void scheduleNotification(at);
  };

  const handlePause = () => {
    if (endAt !== null) setRemainingMs(Math.max(0, endAt - Date.now()));
    setEndAt(null);
    setIsPaused(true);
    void cancelNotification();
  };

  const handleResume = () => {
    const at = Date.now() + remainingMs;
    setIsPaused(false);
    setEndAt(at);
    void scheduleNotification(at);
  };

  const handleStop = () => {
    setEndAt(null);
    setIsPaused(false);
    setRemainingMs(presetMs(sessionType));
    void cancelNotification();
  };

  const selectPreset = (type: SessionType) => {
    const apply = () => {
      setSessionType(type);
      setEndAt(null);
      setIsPaused(false);
      setJustCompleted(false);
      setRemainingMs(presetMs(type));
      void cancelNotification();
    };
    if (isRunning) {
      Alert.alert('Focus Timer', 'Timer is running. Do you want to reset?', [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Reset', style: 'destructive', onPress: apply },
      ]);
      return;
    }
    apply();
  };

  const total = presetMs(sessionType);
  const progress = Math.min(1, Math.max(0, (total - remainingMs) / total));
  const running = endAt !== null;
  const label = PRESETS[sessionType].label;

  return (
    <GlassBackground>
    <SafeAreaView edges={['left', 'right', 'bottom']} style={[styles.safe, { backgroundColor: 'transparent' }]}>
      <ScrollView {...tabBarScroll} contentContainerStyle={styles.content}>
        <ToolHeader title="Focus Timer" onBack={() => navigation.goBack()} />

        <View style={styles.center}>
          <Text style={[styles.statValue, { color: colors.primary }]}>{completedSessions}</Text>
          <Text style={[styles.statLabel, { color: colors.text.secondary }]}>Sessions Completed</Text>

          <View style={styles.ringWrap}>
            <Svg width={RING} height={RING}>
              <Circle cx={RING / 2} cy={RING / 2} r={RADIUS} stroke={colors.border.primary} strokeWidth={STROKE} fill="none" />
              <Circle
                cx={RING / 2}
                cy={RING / 2}
                r={RADIUS}
                stroke={colors.primary}
                strokeWidth={STROKE}
                fill="none"
                strokeLinecap="round"
                strokeDasharray={`${CIRCUMFERENCE} ${CIRCUMFERENCE}`}
                strokeDashoffset={CIRCUMFERENCE * (1 - progress)}
                transform={`rotate(-90 ${RING / 2} ${RING / 2})`}
              />
            </Svg>
            <View style={styles.ringInner} pointerEvents="none">
              <Text style={[styles.time, { color: colors.text.primary }]} accessibilityLiveRegion="polite">
                {formatTime(remainingMs)}
              </Text>
              <Text style={[styles.sessionLabel, { color: colors.text.secondary }]}>{label}</Text>
            </View>
          </View>

          <View style={styles.row}>
            {!running && !isPaused && <Button label="Start" onPress={handleStart} kind="primary" />}
            {running && <Button label="Pause" onPress={handlePause} kind="secondary" />}
            {isPaused && <Button label="Resume" onPress={handleResume} kind="primary" />}
            {(running || isPaused) && <Button label="Stop" onPress={handleStop} kind="danger" />}
          </View>

          {justCompleted && (
            <View style={[styles.doneBox, { borderColor: glassHairline(colors), backgroundColor: glassFill(colors.surface.secondary) }]}>
              <Text style={[styles.doneText, { color: colors.text.primary }]}>{label} session finished.</Text>
              <Button
                label="Share"
                kind="primary"
                onPress={() => openComposer(navigation, `I finished a ${label.toLowerCase()} session on Connect.`)}
              />
            </View>
          )}

          <View style={styles.row}>
            {(Object.keys(PRESETS) as SessionType[]).map((type) => {
              const active = sessionType === type;
              return (
                <TouchableOpacity
                  key={type}
                  onPress={() => selectPreset(type)}
                  disabled={running}
                  style={[
                    styles.preset,
                    { borderColor: active ? colors.primary : glassHairline(colors), backgroundColor: active ? ACCENT : glassFill(colors.surface.secondary), opacity: running ? 0.5 : 1 },
                  ]}
                  accessibilityRole="button"
                  accessibilityState={{ selected: active, disabled: running }}
                >
                  <Text style={[styles.presetText, { color: active ? '#FFFFFF' : colors.text.primary }]}>{PRESETS[type].label}</Text>
                </TouchableOpacity>
              );
            })}
          </View>
        </View>
      </ScrollView>
    </SafeAreaView>
    </GlassBackground>
  );
};

const Button = ({ label, onPress, kind }: { label: string; onPress: () => void; kind: 'primary' | 'secondary' | 'danger' }) => {
  const { colors } = useTheme();
  const background = kind === 'primary' ? ACCENT : kind === 'danger' ? colors.status.error + '22' : colors.surface.secondary;
  const border = kind === 'primary' ? ACCENT : kind === 'danger' ? colors.status.error + '55' : colors.border.primary;
  const color = kind === 'primary' ? '#FFFFFF' : kind === 'danger' ? colors.status.error : colors.text.primary;
  return (
    <TouchableOpacity onPress={onPress} style={[styles.button, { backgroundColor: background, borderColor: border }]} accessibilityRole="button">
      <Text style={[styles.buttonText, { color }]}>{label}</Text>
    </TouchableOpacity>
  );
};

const styles = StyleSheet.create({
  safe: { flex: 1 },
  content: { padding: 16, paddingBottom: 120 },
  center: { alignItems: 'center', gap: 20 },
  statValue: { fontSize: 32, fontWeight: '700' },
  statLabel: { fontSize: 14, marginTop: -18 },
  ringWrap: { width: RING, height: RING, alignItems: 'center', justifyContent: 'center' },
  ringInner: { position: 'absolute', alignItems: 'center', gap: 6 },
  time: { fontSize: 52, fontWeight: '700', fontVariant: ['tabular-nums'], letterSpacing: 3 },
  sessionLabel: { fontSize: 14, textTransform: 'uppercase', letterSpacing: 2 },
  row: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 10 },
  button: { borderWidth: 1, borderRadius: 12, paddingHorizontal: 26, paddingVertical: 12 },
  buttonText: { fontSize: 16, fontWeight: '600' },
  doneBox: { alignItems: 'center', gap: 10, borderWidth: 1, borderRadius: 12, padding: 14, alignSelf: 'stretch' },
  doneText: { fontSize: 15, fontWeight: '600' },
  preset: { borderWidth: 1, borderRadius: 8, paddingHorizontal: 18, paddingVertical: 10 },
  presetText: { fontSize: 14, fontWeight: '500' },
});

export default FocusTimer;
