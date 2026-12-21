import React from 'react';
import { FlatList, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSelector } from 'react-redux';
import Icon from 'react-native-vector-icons/MaterialIcons';
import type { RootState } from '../../store';
import api from '../../lib/api';
import { useTheme } from '../../contexts/ThemeContext';
import { useToast } from '../../contexts/ToastContext';
import { glassHairline, withAlpha } from '../../theme/glass';
import { MAX_PEOPLE } from '../../lib/shareRules';
import { createSendItems, sendItems, type SendItem, type SharePerson } from '../../lib/shareSender';
import type { SharedContent } from '../../lib/shareIntent';
import { latestChatPeople, savedChatPeople } from '../../lib/recentChats';
import UserPP from '../UserPP';
import ShareSheetFrame from './ShareSheetFrame';
import { SharePreview } from './ShareMenu';

const personName = (person: any): string =>
  person?.fullName ||
  person?.displayName ||
  [person?.user?.firstName, person?.user?.surname].filter(Boolean).join(' ') ||
  person?.username ||
  'User';

/**
 * Picks one or more people and sends the share to them. Everything is sent
 * from here, so several files and long texts arrive complete; what failed can
 * be tried again without sending the rest twice.
 */
export default function ShareSendSheet({
  share,
  myId,
  onBack,
  onDone,
}: {
  share: SharedContent;
  myId: string;
  onBack: () => void;
  onDone: (people: SharePerson[]) => void;
}) {
  const { colors } = useTheme();
  const { showSuccess } = useToast();
  const [recent, setRecent] = React.useState<any[]>([]);
  const profile = useSelector((state: RootState) => state.profile as any);
  const [connects, setConnects] = React.useState<any[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [query, setQuery] = React.useState('');
  const [text, setText] = React.useState(share.text);
  const [picked, setPicked] = React.useState<string[]>(() => {
    const { person } = share;
    // Picked in Android's share sheet for another account of this phone: ask.
    return person && (!person.accountId || person.accountId === myId) ? [person.id] : [];
  });
  const [items, setItems] = React.useState<SendItem[] | null>(null);
  const [sending, setSending] = React.useState(false);
  const abortRef = React.useRef<AbortController | null>(null);

  React.useEffect(() => {
    let active = true;
    savedChatPeople(myId).then(saved => active && setRecent(now => (now.length ? now : saved)));
    latestChatPeople(myId).then(latest => active && latest.length && setRecent(latest));
    api
      .get('/connects/getConnects', { params: { profile: myId } })
      .then(res => active && Array.isArray(res.data) && setConnects(res.data))
      .catch(() => {})
      .finally(() => active && setLoading(false));
    return () => {
      active = false;
      abortRef.current?.abort();
    };
  }, [myId]);

  // Recent conversations first, then the rest of the user's connects.
  const people = React.useMemo(() => {
    const list = new Map<string, SharePerson>();
    const add = (person: any) => {
      const id = person?._id ? String(person._id) : '';
      if (id && id !== myId && !list.has(id)) list.set(id, { ...person, _id: id, fullName: personName(person) });
    };
    recent.forEach(add);
    const saved = profile?.connects ?? profile?.friends;
    (Array.isArray(saved) ? saved : []).forEach(add);
    connects.forEach(add);
    return list;
  }, [recent, profile?.connects, profile?.friends, connects, myId]);

  const shown = React.useMemo(() => {
    const wanted = query.trim().toLowerCase();
    const all = [...people.values()];
    return wanted ? all.filter(person => (person.fullName || '').toLowerCase().includes(wanted)) : all;
  }, [people, query]);
  const chosen = picked.map(id => people.get(id)).filter((person): person is SharePerson => Boolean(person));

  const toggle = (id: string) =>
    setPicked(list =>
      list.includes(id) ? list.filter(item => item !== id) : list.length < MAX_PEOPLE ? [...list, id] : list,
    );

  const run = async (list: SendItem[]) => {
    const controller = new AbortController();
    abortRef.current = controller;
    setSending(true);
    const result = await sendItems(list, next => !controller.signal.aborted && setItems(next), controller.signal);
    if (abortRef.current !== controller) return;
    setItems(result);
    setSending(false);
    if (result.every(item => item.state === 'sent')) {
      showSuccess(chosen.length === 1 ? `Sent to ${chosen[0].fullName}` : `Sent to ${chosen.length} people`);
      onDone(chosen);
    }
  };

  const canSend = chosen.length > 0 && (Boolean(text.trim()) || share.files.length > 0);
  const muted = colors.text.secondary;

  if (items) {
    const sent = items.filter(item => item.state === 'sent').length;
    const failed = items.filter(item => item.state === 'failed');
    const moving = items.find(item => item.state === 'sending');
    const part = moving?.file ? moving.progress * 0.9 : 0;
    const percent = Math.round(((sent + part) / items.length) * 100);
    const stopped = !sending;
    const leave = () => {
      if (sending) {
        abortRef.current?.abort();
        return;
      }
      // Part of it has arrived: starting over would send that again.
      if (sent) onDone([]);
      else setItems(null);
    };
    return (
      <ShareSheetFrame title={stopped ? 'Not everything was sent' : 'Sending…'} onClose={leave}>
        <ScrollView>
          <Text style={[styles.status, { color: colors.text.primary }]} accessibilityLiveRegion="polite">
            {stopped
              ? `${sent} of ${items.length} ${items.length === 1 ? 'message' : 'messages'} sent.`
              : `${percent}% · ${moving?.person.fullName || ''}`}
          </Text>
          <View style={[styles.bar, { backgroundColor: withAlpha(colors.primary, 0.16) }]}>
            <View style={[styles.barFill, { width: `${percent}%`, backgroundColor: colors.primary }]} />
          </View>
          {stopped
            ? [...new Set(failed.map(item => `${item.person.fullName}: ${item.error}`))].map(line => (
                <Text key={line} style={[styles.error, { color: colors.status.error }]}>
                  {line}
                </Text>
              ))
            : null}
        </ScrollView>
        <View style={styles.buttons}>
          <Pressable
            onPress={leave}
            style={[styles.button, { backgroundColor: colors.surface.secondary }]}
            accessibilityRole="button"
          >
            <Text style={[styles.buttonText, { color: colors.text.primary }]}>
              {sending ? 'Stop' : sent ? 'Close' : 'Back'}
            </Text>
          </Pressable>
          {stopped ? (
            <Pressable
              onPress={() => run(items)}
              style={[styles.button, { backgroundColor: colors.primary }]}
              accessibilityRole="button"
            >
              <Text style={[styles.buttonText, { color: colors.onPrimary }]}>Try again</Text>
            </Pressable>
          ) : null}
        </View>
      </ShareSheetFrame>
    );
  }

  return (
    <ShareSheetFrame title="Send to someone" onClose={onBack} onBack={onBack} fill>
      {share.files.length ? <SharePreview share={{ ...share, text: '', skipped: 0 }} /> : null}
      <TextInput
        value={query}
        onChangeText={setQuery}
        placeholder="Search people"
        placeholderTextColor={muted}
        style={[styles.search, { color: colors.text.primary, borderColor: glassHairline(colors) }]}
      />
      <FlatList
        style={styles.list}
        data={shown}
        extraData={picked}
        keyExtractor={person => person._id}
        keyboardShouldPersistTaps="handled"
        ListEmptyComponent={
          <Text style={[styles.empty, { color: muted }]}>
            {loading ? 'Loading your connects…' : query ? 'Nobody found with that name' : 'No connects yet'}
          </Text>
        }
        renderItem={({ item }) => {
          const on = picked.includes(item._id);
          return (
            <Pressable
              style={styles.row}
              onPress={() => toggle(item._id)}
              android_ripple={{ color: '#8883' }}
              accessibilityRole="checkbox"
              accessibilityLabel={item.fullName}
              accessibilityState={{ checked: on }}
            >
              <UserPP image={item.profilePic} size={44} />
              <Text style={[styles.name, { color: colors.text.primary }]} numberOfLines={1}>
                {item.fullName}
              </Text>
              <Icon
                name={on ? 'check-circle' : 'radio-button-unchecked'}
                size={26}
                color={on ? colors.primary : muted}
              />
            </Pressable>
          );
        }}
      />
      {picked.length >= MAX_PEOPLE ? (
        <Text style={[styles.limit, { color: muted }]}>You can send to {MAX_PEOPLE} people at once.</Text>
      ) : null}
      <View style={styles.composer}>
        <TextInput
          value={text}
          onChangeText={setText}
          placeholder="Write a message"
          placeholderTextColor={muted}
          multiline
          accessibilityLabel="Message"
          style={[
            styles.message,
            {
              color: colors.text.primary,
              borderColor: glassHairline(colors),
              backgroundColor: colors.surface.secondary,
            },
          ]}
        />
        <Pressable
          onPress={() => run(createSendItems(chosen, text, share.files))}
          disabled={!canSend}
          accessibilityRole="button"
          accessibilityLabel={
            chosen.length ? `Send to ${chosen.map(person => person.fullName).join(', ')}` : 'Send. Choose someone first'
          }
          accessibilityState={{ disabled: !canSend }}
          style={[styles.send, { backgroundColor: canSend ? colors.primary : colors.surface.secondary }]}
        >
          <Icon name="send" size={20} color={canSend ? colors.onPrimary : muted} />
          {chosen.length > 1 ? (
            <Text style={[styles.buttonText, { color: colors.onPrimary }]}>{chosen.length}</Text>
          ) : null}
        </Pressable>
      </View>
    </ShareSheetFrame>
  );
}

const styles = StyleSheet.create({
  search: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 22,
    paddingHorizontal: 16,
    paddingVertical: 8,
    marginBottom: 6,
    fontSize: 15,
  },
  list: { flex: 1 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 60 },
  name: { flex: 1, fontSize: 16 },
  empty: { textAlign: 'center', marginTop: 24 },
  limit: { textAlign: 'center', fontSize: 13, paddingTop: 6 },
  composer: { flexDirection: 'row', alignItems: 'flex-end', gap: 10, paddingTop: 10 },
  message: {
    flex: 1,
    maxHeight: 120,
    minHeight: 46,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 18,
    paddingHorizontal: 14,
    paddingVertical: 10,
    fontSize: 15,
  },
  send: {
    minWidth: 46,
    height: 46,
    borderRadius: 23,
    paddingHorizontal: 13,
    gap: 6,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
  },
  status: { fontSize: 15, marginBottom: 10 },
  bar: { height: 8, borderRadius: 4, overflow: 'hidden' },
  barFill: { height: 8, borderRadius: 4 },
  error: { fontSize: 14, marginTop: 10 },
  buttons: { flexDirection: 'row', gap: 10, marginTop: 18 },
  button: { flex: 1, minHeight: 46, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  buttonText: { fontSize: 15, fontWeight: '700' },
});
