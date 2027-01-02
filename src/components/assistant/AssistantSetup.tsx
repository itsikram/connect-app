import React, { useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../../contexts/ThemeContext';
import { saveAssistant, useAssistant, type AssistantProfile } from '../../assistant/assistantState';
import { assistantTexts, problemText } from '../../assistant/assistantTexts';
import { SettingsButton, SettingsButtons } from '../settings/settingsUi';
import { Hint, memoryFacts, NameFields, Points, TalkFields } from './ui';
import VoicePicker from './VoicePicker';

const STEPS = 4;

/** The short first setup, inside the agent. Every step can be skipped and changed later. */
const AssistantSetup = ({ bn, onDone }: { bn: boolean; onDone: () => void }) => {
  const { colors } = useTheme();
  const { assistant } = useAssistant();
  const [draft, setDraft] = useState<AssistantProfile>(assistant);
  const [step, setStep] = useState(0);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const t = assistantTexts(bn);
  const last = step === STEPS - 1;

  const go = async (patch: Partial<AssistantProfile> | null) => {
    setBusy(true);
    setProblem('');
    try {
      if (patch || last) await saveAssistant({ ...patch, ...(last ? { setupDone: true } : {}) });
      if (last) onDone();
      else setStep(step + 1);
    } catch (error) {
      setProblem(problemText(error, bn));
    } finally {
      setBusy(false);
    }
  };
  const next = () => {
    const { name, callMe, language, style } = draft;
    return go(step === 0 ? { name, callMe } : step === 1 ? { language, style } : null);
  };
  const change = (patch: Partial<AssistantProfile>) => setDraft(before => ({ ...before, ...patch }));
  const heading = (title: string) => (
    <Text style={[styles.heading, { color: colors.text.primary }]} accessibilityRole="header">{title}</Text>
  );

  return (
    <View style={[styles.screen, { backgroundColor: colors.background.primary }]} accessibilityViewIsModal>
      <View style={styles.top}>
        <Text style={[styles.title, { color: colors.text.primary }]} accessibilityRole="header">{t.title}</Text>
        <Text style={{ color: colors.text.secondary }}>{t.step(step + 1, STEPS)}</Text>
      </View>
      <ScrollView style={styles.scroll} keyboardShouldPersistTaps="handled" contentContainerStyle={styles.content}>
        {step === 0 ? (
          <>
            <Text style={[styles.lead, { color: colors.text.secondary }]}>{t.intro}</Text>
            <NameFields t={t} value={draft} onChange={change} />
          </>
        ) : null}
        {step === 1 ? <TalkFields t={t} value={draft} onChange={change} /> : null}
        {step === 2 ? <>{heading(t.memory)}<Points lines={memoryFacts(t)} /></> : null}
        {step === 3 ? <>{heading(t.voice)}<VoicePicker bn={bn} t={t} /></> : null}
      </ScrollView>
      {problem ? <Hint problem>{problem}</Hint> : null}
      <View style={styles.buttons}>
        <SettingsButtons>
          {step > 0 ? <SettingsButton title={t.back} disabled={busy} onPress={() => setStep(step - 1)} /> : null}
          {!last ? <SettingsButton title={t.skip} disabled={busy} onPress={() => void go(null)} /> : null}
          <SettingsButton title={last ? t.done : t.next} tone="primary" disabled={busy} onPress={() => void next()} />
        </SettingsButtons>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  screen: { position: 'absolute', left: 0, right: 0, bottom: 0, top: 104, zIndex: 20, elevation: 20 },
  top: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingTop: 16 },
  title: { fontSize: 20, fontWeight: '700' },
  scroll: { flex: 1 },
  content: { paddingBottom: 16 },
  lead: { fontSize: 15, lineHeight: 21, paddingHorizontal: 16, paddingVertical: 10 },
  heading: { fontSize: 17, fontWeight: '700', paddingHorizontal: 16, paddingTop: 14 },
  buttons: { padding: 16 },
});

export default AssistantSetup;
