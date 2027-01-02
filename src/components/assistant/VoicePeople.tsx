import React, { useEffect, useState } from 'react';
import { Alert, StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../../contexts/ThemeContext';
import api from '../../lib/api';
import { allowPerson, type VoicePerson } from '../../assistant/assistantState';
import { problemText, type AssistantTexts } from '../../assistant/assistantTexts';
import { SettingsButton, SettingsInput } from '../settings/settingsUi';
import { Hint } from './ui';

const nameOf = (person: any) =>
  person.name ||
  person.displayName ||
  person.fullName ||
  [person.user?.firstName, person.user?.surname].filter(Boolean).join(' ') ||
  person.username ||
  'Connect user';
const SHOWN = 8;

/** The owner's list: which connects may let their assistant speak with this voice. */
const VoicePeople = ({
  bn,
  t,
  myId,
  allowed,
  onChange,
}: {
  bn: boolean;
  t: AssistantTexts;
  myId: string;
  allowed: VoicePerson[];
  onChange: (allowed: VoicePerson[]) => void;
}) => {
  const { colors } = useTheme();
  const [connects, setConnects] = useState<any[] | null>(null);
  const [words, setWords] = useState('');
  const [busy, setBusy] = useState('');
  const [problem, setProblem] = useState('');

  useEffect(() => {
    if (!myId) return undefined;
    let alive = true;
    api
      .get('/connects/getConnects', { params: { profile: myId } })
      .then(({ data }: any) => {
        const list = Array.isArray(data) ? data : data?.connects || [];
        if (alive) setConnects(list.filter((person: any) => person?._id && !person.isOfficial));
      })
      .catch((error: any) => {
        if (alive) setProblem(problemText(error, bn));
      });
    return () => {
      alive = false;
    };
  }, [bn, myId]);

  const change = async (id: string, allow: boolean) => {
    setBusy(id);
    setProblem('');
    try {
      onChange(await allowPerson(id, allow));
      if (allow) setWords('');
    } catch (error) {
      setProblem(problemText(error, bn));
    } finally {
      setBusy('');
    }
  };
  const ask = (person: any) =>
    Alert.alert(t.shareTitle, t.shareWarning(nameOf(person)), [
      { text: t.cancel, style: 'cancel' },
      { text: t.allow, onPress: () => void change(String(person._id), true) },
    ]);

  const listed = new Set(allowed.map(({ id }) => id));
  const query = words.trim().toLowerCase();
  const found = query
    ? (connects || [])
        .filter(
          person =>
            !listed.has(String(person._id)) &&
            `${nameOf(person)} ${person.username || ''} ${person.banglaName || ''}`.toLowerCase().includes(query),
        )
        .slice(0, SHOWN)
    : [];
  const row = (id: string, name: string, button: React.ReactNode) => (
    <View key={id} style={styles.row}>
      <Text style={[styles.name, { color: colors.text.primary }]} numberOfLines={1}>{name}</Text>
      {button}
    </View>
  );

  return (
    <View>
      <Text style={[styles.title, { color: colors.text.primary }]} accessibilityRole="header">{t.shareTitle}</Text>
      {allowed.length === 0 ? <Hint>{t.shareExplain}</Hint> : null}
      {allowed.map(person =>
        row(
          person.id,
          person.name,
          <SettingsButton
            title={t.takeBack}
            tone="danger"
            disabled={busy === person.id}
            accessibilityLabel={`${t.takeBack}: ${person.name}`}
            onPress={() => void change(person.id, false)}
          />,
        ),
      )}
      <View style={styles.search}>
        <SettingsInput value={words} onChangeText={setWords} placeholder={t.shareSearch} accessibilityLabel={t.shareSearch} icon="search" />
      </View>
      {found.map(person =>
        row(
          String(person._id),
          nameOf(person),
          <SettingsButton title={t.allow} disabled={Boolean(busy)} accessibilityLabel={`${t.allow}: ${nameOf(person)}`} onPress={() => ask(person)} />,
        ),
      )}
      {query && connects && !found.length ? <Hint>{t.shareNobody}</Hint> : null}
      {problem ? <Hint problem>{problem}</Hint> : null}
    </View>
  );
};

const styles = StyleSheet.create({
  title: { fontSize: 15, fontWeight: '700', paddingHorizontal: 16, paddingTop: 14, paddingBottom: 4 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 52, paddingHorizontal: 16 },
  name: { flex: 1, fontSize: 15 },
  search: { paddingHorizontal: 16, paddingVertical: 8 },
});

export default VoicePeople;
