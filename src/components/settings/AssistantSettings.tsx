import React, { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useSelector } from 'react-redux';
import { useSettings } from '../../contexts/SettingsContext';
import { clearVoiceNote, refreshAssistant, saveAssistant, useAssistant, type AssistantProfile } from '../../assistant/assistantState';
import { assistantTexts, problemText } from '../../assistant/assistantTexts';
import MemoryList from '../assistant/MemoryList';
import { Hint, memoryFacts, NameFields, Points, TalkFields } from '../assistant/ui';
import VoicePicker from '../assistant/VoicePicker';
import type { RootState } from '../../store';
import { SettingsButton, SettingsCard } from './settingsUi';

/** Settings > Personal AI. */
const AssistantSettings = () => {
  const { settings } = useSettings();
  const myId = useSelector((state: RootState) => String((state.profile as any)?._id || ''));
  const bn = settings.language === 'bn';
  const t = assistantTexts(bn);
  const { allowed, loaded, assistant, voice } = useAssistant();
  const [draft, setDraft] = useState<AssistantProfile>(assistant);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const [asked, setAsked] = useState(false);

  useEffect(() => {
    void refreshAssistant().finally(() => setAsked(true));
  }, []);
  useEffect(() => {
    setDraft(assistant);
  }, [assistant]);

  const save = async (patch: Partial<AssistantProfile>) => {
    setBusy(true);
    setProblem('');
    try {
      await saveAssistant(patch);
    } catch (error) {
      setDraft(assistant);
      setProblem(problemText(error, bn));
    } finally {
      setBusy(false);
    }
  };

  if (!allowed) return <Hint>{!asked ? t.loading : loaded ? t.notForYou : t.offline}</Hint>;
  const changed = draft.name !== assistant.name || draft.callMe !== assistant.callMe;
  return (
    <>
      {voice.note === 'voice_gone' ? (
        <SettingsCard>
          <Hint>{t.voiceGone}</Hint>
          <View style={styles.button}><SettingsButton title={t.ok} onPress={() => void clearVoiceNote()} /></View>
        </SettingsCard>
      ) : null}
      <SettingsCard title={t.title}>
        <NameFields t={t} value={draft} onChange={patch => setDraft(before => ({ ...before, ...patch }))} />
        {changed ? (
          <View style={styles.button}>
            <SettingsButton title={t.save} tone="primary" disabled={busy} onPress={() => void save({ name: draft.name, callMe: draft.callMe })} />
          </View>
        ) : null}
        <TalkFields
          t={t}
          value={draft}
          onChange={patch => {
            setDraft(before => ({ ...before, ...patch }));
            void save(patch);
          }}
        />
        {problem ? <Hint problem>{problem}</Hint> : null}
      </SettingsCard>
      <SettingsCard title={t.voice}>
        <VoicePicker bn={bn} t={t} myId={myId} />
      </SettingsCard>
      <SettingsCard title={t.memory}>
        <Points lines={memoryFacts(t)} />
        <MemoryList bn={bn} t={t} />
      </SettingsCard>
    </>
  );
};

const styles = StyleSheet.create({
  button: { alignItems: 'flex-end', paddingHorizontal: 16, paddingBottom: 12 },
});

export default AssistantSettings;
