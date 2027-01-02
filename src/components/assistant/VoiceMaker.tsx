import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import Icon from 'react-native-vector-icons/MaterialIcons';
import { useTheme } from '../../contexts/ThemeContext';
import {
  deleteMyVoice,
  saveAssistant,
  sendRecording,
  startReading,
  type Reading,
} from '../../assistant/assistantState';
import { problemText, type AssistantTexts } from '../../assistant/assistantTexts';
import { deleteRecording, startVoiceRecorder, type VoiceRecorder } from '../../assistant/voiceRecorder';
import { onCallBusyChange } from '../../assistant/callWatch';
import { isCallBusy } from '../../lib/callSession';
import { isWalkieActive, onWalkieActiveChange } from '../../lib/walkieSession';
import { SettingsButton, SettingsButtons, SettingsChoiceRow } from '../settings/settingsUi';
import SampleButton from './SampleButton';
import { Hint, Points } from './ui';

const clock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`;
type Meter = { level: number; seconds: number; problem: '' | 'quiet' | 'noisy' };

/** Explains, asks for consent, records the reading and makes the voice. */
const VoiceMaker = ({ bn, t, onClose }: { bn: boolean; t: AssistantTexts; onClose: () => void }) => {
  const { colors } = useTheme();
  const [step, setStep] = useState<'explain' | 'record' | 'sending' | 'made'>('explain');
  const [agreed, setAgreed] = useState(false);
  const [language, setLanguage] = useState<'bn' | 'en'>(bn ? 'bn' : 'en');
  const [reading, setReading] = useState<Reading | null>(null);
  const [meter, setMeter] = useState<Meter | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const recorder = useRef<VoiceRecorder | null>(null);
  const alive = useRef(true);

  const stopRecorder = () => {
    void recorder.current?.cancel();
    recorder.current = null;
  };
  useEffect(() => {
    alive.current = true;
    // A call or the walkie-talkie needs the microphone.
    const interrupt = (active: boolean) => {
      if (!active || !recorder.current) return;
      stopRecorder();
      setMeter(null);
      setReading(null);
      setStep('explain');
      setProblem(t.micLost);
    };
    const stops = [onCallBusyChange(interrupt), onWalkieActiveChange(interrupt)];
    return () => {
      alive.current = false;
      stops.forEach(stop => stop());
      stopRecorder();
    };
  }, [t]);

  const attempt = async (work: () => Promise<void>) => {
    setBusy(true);
    setProblem('');
    try {
      await work();
    } catch (error) {
      if (alive.current) setProblem(problemText(error, bn));
    } finally {
      if (alive.current) setBusy(false);
    }
  };

  const begin = () =>
    attempt(async () => {
      const next = await startReading(language);
      if (!alive.current) return;
      setReading(next);
      setStep('record');
    });

  const finishing = useRef(false);
  const finish = () => {
    const current = recorder.current;
    if (!current || !reading || finishing.current) return;
    finishing.current = true;
    recorder.current = null;
    setMeter(null);
    setStep('sending');
    void attempt(async () => {
      let uri = '';
      try {
        uri = await current.stop();
        await sendRecording(reading.id, uri);
        if (alive.current) setStep('made');
      } catch (error) {
        // Every text is good for one recording.
        if (alive.current) {
          setReading(null);
          setStep('explain');
        }
        throw error;
      } finally {
        finishing.current = false;
        deleteRecording(uri);
      }
    });
  };

  const record = async () => {
    setProblem('');
    if (isCallBusy() || isWalkieActive()) {
      setProblem(t.busy);
      return;
    }
    setBusy(true);
    try {
      const started = await startVoiceRecorder({
        onLevel: (level, seconds, trouble) => {
          if (alive.current && recorder.current) setMeter({ level, seconds, problem: trouble });
        },
        onEnded: () => {
          if (!recorder.current) return;
          stopRecorder();
          setMeter(null);
          setProblem(t.micLost);
        },
      });
      if (!alive.current || isCallBusy() || isWalkieActive()) {
        void started.cancel();
        return;
      }
      recorder.current = started;
      setMeter({ level: 0, seconds: 0, problem: '' });
    } catch {
      if (alive.current) setProblem(t.noMic);
    } finally {
      if (alive.current) setBusy(false);
    }
  };

  // Nobody reads for that long: end before the server would refuse it.
  useEffect(() => {
    if (meter && reading && meter.seconds >= reading.maxSeconds) finish();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [meter, reading]);

  const wait = Boolean(reading && meter && meter.seconds < reading.minSeconds);
  return (
    <View>
      <Text style={[styles.title, { color: colors.text.primary }]} accessibilityRole="header">
        {t.makeTitle}
      </Text>
      {step === 'explain' ? (
        <>
          <Points lines={t.makeExplain} />
          <SettingsChoiceRow
            label={t.readIn}
            value={language}
            options={[
              { value: 'bn', label: t.languages.bn },
              { value: 'en', label: t.languages.en },
            ]}
            onChange={value => setLanguage(value as 'bn' | 'en')}
          />
          <TouchableOpacity
            style={styles.consent}
            onPress={() => setAgreed(value => !value)}
            accessibilityRole="checkbox"
            accessibilityState={{ checked: agreed }}
          >
            <Icon name={agreed ? 'check-box' : 'check-box-outline-blank'} size={26} color={agreed ? colors.primary : colors.text.secondary} />
            <Text style={[styles.consentText, { color: colors.text.primary }]}>{t.consent}</Text>
          </TouchableOpacity>
        </>
      ) : null}
      {step === 'record' && reading ? (
        <>
          <Hint>{t.readHow}</Hint>
          <View style={styles.reading}>
            {reading.paragraphs.map(line => (
              <Text key={line} style={[styles.line, { color: colors.text.primary }]}>{line}</Text>
            ))}
            <Text style={[styles.lastLabel, { color: colors.text.secondary }]}>{t.lastSentence}</Text>
            <Text style={[styles.line, styles.last, { color: colors.text.primary }]}>{reading.sentence}</Text>
          </View>
          {meter ? (
            <View style={styles.meter}>
              <Text style={[styles.time, { color: colors.text.primary }]}>{clock(meter.seconds)}</Text>
              <View
                style={[styles.bar, { backgroundColor: colors.surface.secondary }]}
                accessibilityRole="progressbar"
                accessibilityLabel={t.levelLabel}
              >
                <View style={[styles.fill, { backgroundColor: colors.primary, width: `${Math.round(meter.level * 100)}%` }]} />
              </View>
            </View>
          ) : null}
          {meter ? (
            <Hint problem={Boolean(meter.problem)}>
              {meter.problem ? t[meter.problem] : wait ? t.tooShort(reading.minSeconds) : t.good}
            </Hint>
          ) : null}
        </>
      ) : null}
      {step === 'sending' ? (
        <View style={styles.sending}>
          <ActivityIndicator color={colors.primary} />
          <Text style={[styles.sendingText, { color: colors.text.primary }]}>{t.sending}</Text>
        </View>
      ) : null}
      {step === 'made' ? (
        <View style={styles.sending}>
          <Text style={[styles.sendingText, { color: colors.text.primary }]}>{t.made}</Text>
          <SampleButton voice="mine" name={t.myVoice} language={language} t={t} onProblem={setProblem} />
        </View>
      ) : null}
      {problem ? <Hint problem>{problem}</Hint> : null}
      <View style={styles.buttons}>
        <SettingsButtons>
          {step === 'explain' ? (
            <>
              <SettingsButton title={t.cancel} onPress={onClose} />
              <SettingsButton title={t.next} tone="primary" disabled={!agreed || busy} onPress={() => void begin()} />
            </>
          ) : null}
          {step === 'record' ? (
            <>
              <SettingsButton title={t.cancel} onPress={onClose} />
              {meter ? (
                <SettingsButton title={t.finish} tone="primary" disabled={wait} onPress={finish} />
              ) : (
                <SettingsButton title={t.record} tone="primary" disabled={busy} onPress={() => void record()} />
              )}
            </>
          ) : null}
          {step === 'made' ? (
            <>
              <SettingsButton
                title={t.remove}
                tone="danger"
                disabled={busy}
                onPress={() =>
                  void attempt(async () => {
                    await deleteMyVoice();
                    onClose();
                  })
                }
              />
              <SettingsButton
                title={t.again}
                disabled={busy}
                onPress={() => {
                  setReading(null);
                  setStep('explain');
                }}
              />
              <SettingsButton
                title={t.use}
                tone="primary"
                disabled={busy}
                onPress={() =>
                  void attempt(async () => {
                    await saveAssistant({ voice: 'mine' });
                    onClose();
                  })
                }
              />
            </>
          ) : null}
        </SettingsButtons>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  title: { fontSize: 17, fontWeight: '700', paddingHorizontal: 16, paddingTop: 14 },
  consent: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 52, paddingHorizontal: 16, paddingVertical: 8 },
  consentText: { flex: 1, fontSize: 15, fontWeight: '600' },
  reading: { paddingHorizontal: 16, gap: 10 },
  line: { fontSize: 17, lineHeight: 27 },
  lastLabel: { fontSize: 13 },
  last: { fontWeight: '700' },
  meter: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingTop: 14 },
  time: { fontSize: 15, fontWeight: '700', fontVariant: ['tabular-nums'] },
  bar: { flex: 1, height: 10, borderRadius: 5, overflow: 'hidden' },
  fill: { height: 10, borderRadius: 5 },
  sending: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 14 },
  sendingText: { flex: 1, fontSize: 15, lineHeight: 21 },
  buttons: { padding: 16 },
});

export default VoiceMaker;
