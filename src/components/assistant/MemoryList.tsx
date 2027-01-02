import React, { useCallback, useEffect, useState } from 'react';
import { Alert, StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../../contexts/ThemeContext';
import {
  changeMemory,
  findMemories,
  forgetEverything,
  forgetMemory,
  listMemories,
  rememberThis,
} from '../../assistant/assistantState';
import { memoryDate, type Memory } from '../../assistant/assistantRules';
import { problemText, type AssistantTexts } from '../../assistant/assistantTexts';
import { SettingsButton, SettingsButtons, SettingsInput } from '../settings/settingsUi';
import { Hint } from './ui';

const MAX = 1000;
const STEP = 30;
const newestFirst = (a: Memory, b: Memory) => Number(b.pinned) - Number(a.pinned) || b.updatedAt.localeCompare(a.updatedAt);

/** Everything the assistant remembers: search, add, correct, pin, delete. */
const MemoryList = ({ bn, t }: { bn: boolean; t: AssistantTexts }) => {
  const { colors } = useTheme();
  const [list, setList] = useState<Memory[] | null>(null);
  const [max, setMax] = useState(500);
  const [failed, setFailed] = useState('');
  const [problem, setProblem] = useState('');
  const [words, setWords] = useState('');
  const [found, setFound] = useState<{ query: string; ids: string[] } | null>(null);
  const [draft, setDraft] = useState('');
  const [editing, setEditing] = useState<{ id: string; text: string } | null>(null);
  const [busy, setBusy] = useState('');
  const [shownCount, setShownCount] = useState(STEP);

  const load = useCallback(async () => {
    setFailed('');
    try {
      const data = await listMemories();
      setList(data.memories);
      setMax(data.max);
    } catch (error) {
      setFailed(problemText(error, bn));
    }
  }, [bn]);
  useEffect(() => {
    void load();
  }, [load]);

  // The server compares words across Bangla, Banglish and English; what the
  // letters themselves match is added here.
  useEffect(() => {
    const query = words.trim();
    setFound(null);
    setShownCount(STEP);
    if (!query) return undefined;
    let alive = true;
    const timer = setTimeout(() => {
      findMemories(query)
        .then(({ memories }) => alive && setFound({ query, ids: memories.map(({ id }) => id) }))
        .catch(() => alive && setFound({ query, ids: [] }));
    }, 250);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [words]);

  const attempt = async (key: string, work: () => Promise<void>) => {
    setBusy(key);
    setProblem('');
    try {
      await work();
    } catch (error) {
      setProblem(problemText(error, bn));
    } finally {
      setBusy('');
    }
  };
  const put = (memory: Memory) =>
    setList(before => [memory, ...(before || []).filter(({ id }) => id !== memory.id)].sort(newestFirst));
  const add = () =>
    attempt('add', async () => {
      put((await rememberThis({ text: draft })).memory);
      setDraft('');
    });
  const saveEdit = () =>
    attempt(editing!.id, async () => {
      put(await changeMemory(editing!.id, { text: editing!.text }));
      setEditing(null);
    });
  const remove = (memory: Memory) =>
    Alert.alert(t.reallyRemove, memory.text.slice(0, 300), [
      { text: t.cancel, style: 'cancel' },
      {
        text: t.remove,
        style: 'destructive',
        onPress: () =>
          void attempt(memory.id, async () => {
            await forgetMemory(memory.id);
            setList(before => (before || []).filter(({ id }) => id !== memory.id));
          }),
      },
    ]);
  const removeAll = () =>
    Alert.alert(t.removeAll, t.reallyRemoveAll, [
      { text: t.cancel, style: 'cancel' },
      {
        text: t.remove,
        style: 'destructive',
        onPress: () =>
          void attempt('all', async () => {
            await forgetEverything();
            setList([]);
            setWords('');
          }),
      },
    ]);

  if (failed) {
    return (
      <View style={styles.pad}>
        <Hint problem>{failed}</Hint>
        <SettingsButton title={t.retry} onPress={() => void load()} />
      </View>
    );
  }
  if (!list) return <Hint>{t.loading}</Hint>;

  const query = words.trim().toLowerCase();
  const order = new Map((found?.ids || []).map((id, index) => [id, index]));
  const matching = query
    ? list
        .filter(memory => order.has(memory.id) || `${memory.topic} ${memory.text}`.toLowerCase().includes(query))
        .sort((a, b) => (order.get(a.id) ?? 999) - (order.get(b.id) ?? 999))
    : list;

  return (
    <View>
      <View style={styles.add}>
        <View style={styles.wide}>
          <SettingsInput
            value={draft}
            onChangeText={text => setDraft(text.slice(0, MAX))}
            placeholder={t.memoryAdd}
            accessibilityLabel={t.memoryAdd}
            autoCapitalize="sentences"
          />
        </View>
        <SettingsButton title={t.save} tone="primary" disabled={!draft.trim() || busy === 'add'} onPress={() => void add()} />
      </View>
      {problem ? <Hint problem>{problem}</Hint> : null}
      {list.length ? (
        <View style={styles.pad}>
          <SettingsInput value={words} onChangeText={setWords} placeholder={t.memorySearch} accessibilityLabel={t.memorySearch} icon="search" />
        </View>
      ) : (
        <Hint>{t.memoryEmpty}</Hint>
      )}
      {query && !matching.length && found ? <Hint>{t.memoryNoMatch}</Hint> : null}
      {matching.slice(0, shownCount).map(memory => (
        <View key={memory.id} style={[styles.memory, { borderTopColor: colors.border.primary }]}>
          {editing?.id === memory.id ? (
            <>
              <SettingsInput
                value={editing.text}
                onChangeText={text => setEditing({ id: memory.id, text: text.slice(0, MAX) })}
                accessibilityLabel={t.edit}
                autoCapitalize="sentences"
              />
              <SettingsButtons>
                <SettingsButton title={t.cancel} onPress={() => setEditing(null)} />
                <SettingsButton title={t.save} tone="primary" disabled={!editing.text.trim() || busy === memory.id} onPress={() => void saveEdit()} />
              </SettingsButtons>
            </>
          ) : (
            <>
              <Text style={[styles.text, { color: colors.text.primary }]}>{memory.text}</Text>
              <Text style={[styles.when, { color: colors.text.secondary }]}>
                {[memory.pinned ? t.pinned : '', memory.topic, `${t.saved} ${memoryDate(memory.updatedAt, bn)}`].filter(Boolean).join(' · ')}
              </Text>
              <SettingsButtons>
                <SettingsButton
                  title={memory.pinned ? t.unpin : t.pin}
                  disabled={busy === memory.id}
                  onPress={() => void attempt(memory.id, async () => put(await changeMemory(memory.id, { pinned: !memory.pinned })))}
                />
                <SettingsButton title={t.edit} onPress={() => setEditing({ id: memory.id, text: memory.text })} />
                <SettingsButton title={t.remove} tone="danger" disabled={busy === memory.id} onPress={() => remove(memory)} />
              </SettingsButtons>
            </>
          )}
        </View>
      ))}
      {matching.length > shownCount ? (
        <View style={styles.pad}><SettingsButton title={t.more} onPress={() => setShownCount(count => count + STEP)} /></View>
      ) : null}
      {list.length ? (
        <View style={styles.all}>
          <Text style={[styles.when, { color: colors.text.secondary }]}>{t.memoryCount(list.length, max)}</Text>
          <SettingsButton title={t.removeAll} tone="danger" disabled={busy === 'all'} onPress={removeAll} />
        </View>
      ) : null}
    </View>
  );
};

const styles = StyleSheet.create({
  pad: { paddingVertical: 8, alignItems: 'stretch' },
  wide: { alignSelf: 'stretch' },
  add: { paddingVertical: 8, gap: 10, alignItems: 'flex-end' },
  memory: { paddingVertical: 12, gap: 6, borderTopWidth: StyleSheet.hairlineWidth },
  text: { fontSize: 15, lineHeight: 21 },
  when: { fontSize: 12 },
  all: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, paddingVertical: 16 },
});

export default MemoryList;
