import React from 'react';
import {
  FlatList,
  Image,
  Modal,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSelector } from 'react-redux';
import Icon from 'react-native-vector-icons/MaterialIcons';
import type { RootState } from '../store';
import UserPP from './UserPP';
import { useTheme } from '../contexts/ThemeContext';
import GlassSheetFill, { useGlassFillColor } from './glass/GlassSheetFill';
import { GLASS_RADIUS } from '../theme/glass';
import { navigate } from '../lib/navigationService';
import { subscribeToShares, type SharedContent } from '../lib/shareIntent';
import { useAppLockShown } from '../lib/appLockState';

type Person = { _id: string; fullName?: string; profilePic?: string };

const describeShare = (share: SharedContent) => {
  const count = share.files.length;
  if (count === 0) return share.text;
  const kinds = new Set(share.files.map(f => (f.mimeType || '').split('/')[0]));
  const label =
    kinds.size === 1 && kinds.has('image')
      ? 'photo'
      : kinds.size === 1 && kinds.has('video')
        ? 'video'
        : 'file';
  return count === 1
    ? share.files[0].name || `1 ${label}`
    : `${count} ${label}s`;
};

/**
 * Shown when another app shares something to Connect from the Android share
 * sheet: pick a conversation, then the chat opens with the text and file(s)
 * ready to send. Waits until the user is signed in.
 */
export default function ShareTargetSheet({ user }: { user: any }) {
  const [share, setShare] = React.useState<SharedContent | null>(null);
  const [query, setQuery] = React.useState('');
  const appLocked = useAppLockShown();
  const { colors, isDarkMode } = useTheme() as any;

  const chats = useSelector((state: RootState) => (state as any).chat?.chats);
  const profile = useSelector((state: RootState) => state.profile as any);

  React.useEffect(
    () =>
      subscribeToShares(next => {
        setQuery('');
        setShare(next);
      }),
    [],
  );

  const people = React.useMemo(() => {
    const seen = new Set<string>();
    const list: Person[] = [];
    const add = (p: any) => {
      const id = p?._id ? String(p._id) : '';
      if (!id || seen.has(id)) return;
      seen.add(id);
      list.push(p);
    };
    // Recent conversations first, then the rest of the user's connects.
    (Array.isArray(chats) ? chats : []).forEach((c: any) => add(c?.person));
    const connects = profile?.connects ?? profile?.friends;
    (Array.isArray(connects) ? connects : []).forEach(add);
    const q = query.trim().toLowerCase();
    return q
      ? list.filter(p => (p.fullName || '').toLowerCase().includes(q))
      : list;
  }, [chats, profile?.connects, profile?.friends, query]);

  // While Connect is locked the share waits, then the sheet opens.
  if (!share || !user || appLocked) return null;

  const close = () => setShare(null);
  const sendTo = (person: Person) => {
    const shared = share;
    setShare(null);
    navigate('Message', {
      screen: 'SingleMessage',
      params: { connect: person, sharedContent: shared },
    });
  };

  const textColor = colors?.text?.primary || (isDarkMode ? '#fff' : '#111');
  const subColor = colors?.text?.secondary || '#888';
  const bg = colors?.background?.primary || (isDarkMode ? '#111' : '#fff');
  const border = colors?.border?.primary || '#8884';
  const firstImage = share.files.find(f => f.mimeType?.startsWith('image/'));
  const sheetBg = useGlassFillColor(bg);

  return (
    <Modal
      visible
      transparent
      animationType="slide"
      onRequestClose={close}
      statusBarTranslucent
    >
      <Pressable style={styles.backdrop} onPress={close} />
      <View style={[styles.sheet, { backgroundColor: sheetBg }]}>
        <GlassSheetFill />
        <View style={styles.header}>
          <Text style={[styles.title, { color: textColor }]}>Send to…</Text>
          <Pressable onPress={close} hitSlop={12} accessibilityLabel="Cancel">
            <Icon name="close" size={24} color={subColor} />
          </Pressable>
        </View>

        <View style={[styles.preview, { borderColor: border }]}>
          {firstImage ? (
            <Image source={{ uri: firstImage.uri }} style={styles.thumb} />
          ) : (
            <Icon
              name={share.files.length ? 'insert-drive-file' : 'notes'}
              size={28}
              color={subColor}
            />
          )}
          <Text
            style={[styles.previewText, { color: textColor }]}
            numberOfLines={2}
          >
            {describeShare(share)}
          </Text>
        </View>

        <TextInput
          value={query}
          onChangeText={setQuery}
          placeholder="Search people"
          placeholderTextColor={subColor}
          style={[styles.search, { color: textColor, borderColor: border }]}
        />

        <FlatList
          data={people}
          keyExtractor={p => String(p._id)}
          keyboardShouldPersistTaps="handled"
          ListEmptyComponent={
            <Text style={[styles.empty, { color: subColor }]}>
              No conversations found
            </Text>
          }
          renderItem={({ item }) => (
            <Pressable
              style={styles.row}
              onPress={() => sendTo(item)}
              android_ripple={{ color: '#8883' }}
            >
              <UserPP image={item.profilePic} size={44} />
              <Text
                style={[styles.name, { color: textColor }]}
                numberOfLines={1}
              >
                {item.fullName || 'User'}
              </Text>
              <Icon name="send" size={20} color={subColor} />
            </Pressable>
          )}
        />
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: '#0008' },
  sheet: {
    maxHeight: '75%',
    minHeight: '50%',
    borderTopLeftRadius: GLASS_RADIUS.sheet,
    borderTopRightRadius: GLASS_RADIUS.sheet,
    paddingHorizontal: 16,
    paddingTop: 14,
    paddingBottom: 24,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 12,
  },
  title: { fontSize: 18, fontWeight: '700' },
  preview: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 12,
    padding: 10,
    marginBottom: 12,
  },
  thumb: { width: 48, height: 48, borderRadius: 8 },
  previewText: { flex: 1, fontSize: 14 },
  search: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 22,
    paddingHorizontal: 16,
    paddingVertical: 8,
    marginBottom: 8,
    fontSize: 15,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 8,
  },
  name: { flex: 1, fontSize: 16 },
  empty: { textAlign: 'center', marginTop: 24 },
});
