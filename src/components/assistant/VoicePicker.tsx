import React, { useCallback, useEffect, useState } from 'react';
import { Alert, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import Icon from 'react-native-vector-icons/MaterialIcons';
import { useTheme } from '../../contexts/ThemeContext';
import { deleteMyVoice, listVoices, saveAssistant, useAssistant, type VoiceList } from '../../assistant/assistantState';
import { problemText, type AssistantTexts } from '../../assistant/assistantTexts';
import { SettingsButton, SettingsButtons } from '../settings/settingsUi';
import SampleButton from './SampleButton';
import VoiceMaker from './VoiceMaker';
import VoicePeople from './VoicePeople';
import { Hint } from './ui';

/** Which voice the assistant speaks with. With `myId` also who may use mine. */
const VoicePicker = ({ bn, t, myId }: { bn: boolean; t: AssistantTexts; myId?: string }) => {
  const { colors } = useTheme();
  const { voiceEnabled, voice } = useAssistant();
  const [list, setList] = useState<VoiceList | null>(null);
  const [failed, setFailed] = useState('');
  const [problem, setProblem] = useState('');
  const [saving, setSaving] = useState('');
  const [making, setMaking] = useState(false);

  const load = useCallback(async () => {
    setFailed('');
    try {
      setList(await listVoices());
    } catch (error) {
      setFailed(problemText(error, bn));
    }
  }, [bn]);
  // Again when the voice in use changed: it may have been taken back.
  useEffect(() => {
    void load();
  }, [load, voice.choice, voice.note]);

  const attempt = async (name: string, work: () => Promise<unknown>) => {
    setSaving(name);
    setProblem('');
    try {
      await work();
    } catch (error) {
      setProblem(problemText(error, bn));
      void load();
    } finally {
      setSaving('');
    }
  };
  const removeMine = () =>
    Alert.alert(t.myVoiceDelete, t.myVoiceReallyDelete, [
      { text: t.cancel, style: 'cancel' },
      {
        text: t.remove,
        style: 'destructive',
        onPress: () =>
          void attempt('mine', async () => {
            await deleteMyVoice();
            await load();
          }),
      },
    ]);

  if (making) {
    return (
      <VoiceMaker
        bn={bn}
        t={t}
        onClose={() => {
          setMaking(false);
          void load();
        }}
      />
    );
  }

  const heading = (title: string) => (
    <Text style={[styles.heading, { color: colors.text.secondary }]} accessibilityRole="header">{title}</Text>
  );
  const option = (choice: string, name: string, about?: string) => {
    const on = voice.choice === choice;
    return (
      <View key={choice} style={styles.row}>
        <TouchableOpacity
          style={styles.choice}
          onPress={() => void attempt(choice, () => saveAssistant({ voice: choice }))}
          disabled={on || Boolean(saving)}
          accessibilityRole="radio"
          accessibilityState={{ checked: on, busy: saving === choice }}
          accessibilityLabel={about ? `${name}. ${about}` : name}
        >
          <Icon
            name={on || saving === choice ? 'radio-button-checked' : 'radio-button-unchecked'}
            size={22}
            color={on ? colors.primary : colors.text.secondary}
          />
          <View style={styles.names}>
            <Text style={[styles.name, { color: colors.text.primary }]}>{name}</Text>
            {about ? <Text style={[styles.about, { color: colors.text.secondary }]}>{about}</Text> : null}
          </View>
        </TouchableOpacity>
        <SampleButton voice={choice} name={name} language={bn ? 'bn' : 'en'} t={t} onProblem={setProblem} />
      </View>
    );
  };

  return (
    <View accessibilityRole="radiogroup" accessibilityLabel={t.voice}>
      {option('device', t.phoneVoice, t.phoneVoiceHelp)}
      {!voiceEnabled && !failed ? <Hint>{t.voiceOff}</Hint> : null}
      {failed ? (
        <>
          <Hint problem>{failed}</Hint>
          <View style={styles.buttons}><SettingsButton title={t.retry} onPress={() => void load()} /></View>
        </>
      ) : null}
      {!list && !failed ? <Hint>{t.loading}</Hint> : null}
      {list && voiceEnabled ? (
        <>
          {heading(t.myVoice)}
          {list.mine ? (
            <>
              {option('mine', t.myVoice, t.myVoiceHelp)}
              <View style={styles.buttons}>
                <SettingsButtons>
                  <SettingsButton title={t.again} onPress={() => setMaking(true)} />
                  <SettingsButton title={t.myVoiceDelete} tone="danger" disabled={Boolean(saving)} onPress={removeMine} />
                </SettingsButtons>
              </View>
            </>
          ) : (
            <TouchableOpacity style={styles.make} onPress={() => setMaking(true)} accessibilityRole="button">
              <Icon name="mic" size={22} color={colors.primary} />
              <View style={styles.names}>
                <Text style={[styles.name, { color: colors.primary }]}>{t.myVoiceMake}</Text>
                <Text style={[styles.about, { color: colors.text.secondary }]}>{t.myVoiceHelp}</Text>
              </View>
            </TouchableOpacity>
          )}
          {heading(t.readyVoices)}
          {list.ready.length ? list.ready.map(item => option(`ready:${item.id}`, item.name, item.about)) : <Hint>{t.readyNone}</Hint>}
          {list.connects.length ? heading(t.connectVoices) : null}
          {list.connects.map(person => option(`connect:${person.id}`, t.connectVoiceOf(person.name)))}
          <Hint>{t.used(list.charactersToday, list.charactersPerDay)}</Hint>
        </>
      ) : null}
      {problem ? <Hint problem>{problem}</Hint> : null}
      {myId && list?.mine ? (
        <VoicePeople bn={bn} t={t} myId={myId} allowed={list.allowed} onChange={allowed => setList(before => before && { ...before, allowed })} />
      ) : null}
    </View>
  );
};

const styles = StyleSheet.create({
  heading: { fontSize: 13, fontWeight: '700', paddingHorizontal: 16, paddingTop: 16, paddingBottom: 2 },
  row: { flexDirection: 'row', alignItems: 'center', paddingLeft: 16, paddingRight: 8 },
  choice: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 56 },
  names: { flex: 1 },
  name: { fontSize: 15, fontWeight: '600' },
  about: { fontSize: 13, marginTop: 1 },
  make: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 60, paddingHorizontal: 16 },
  buttons: { paddingHorizontal: 16, paddingBottom: 8, alignItems: 'flex-start' },
});

export default VoicePicker;
