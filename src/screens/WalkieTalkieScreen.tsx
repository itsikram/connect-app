import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  SafeAreaView,
  StatusBar,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { useNavigation } from '@react-navigation/native';
import Icon from 'react-native-vector-icons/MaterialIcons';
import { useSelector } from 'react-redux';
import { RootState } from '../store';
import { useTabBarScroll } from '../contexts/HeaderVisibilityContext';
import { useTheme } from '../contexts/ThemeContext';
import { connectAPI } from '../lib/api';
import { openWalkieTalkie } from '../lib/walkie';
import ProfileImage from '../components/ProfileImage';
import ScreenHeader from '../components/ScreenHeader';
import NearbyWalkieCard from '../components/walkie/NearbyWalkieCard';

type Person = {
  _id: string;
  fullName?: string;
  username?: string;
  profilePic?: string;
  user?: { firstName?: string; surname?: string } | null;
};


const nameOf = (person: Person) =>
  person.fullName ||
  [person.user?.firstName, person.user?.surname].filter(Boolean).join(' ') ||
  person.username ||
  'Connect';

/**
 * Menu → Walkie-talkie: pick a connect to talk to (same as the website's
 * /walkie-talkie). The push-to-talk sheet itself is components/WalkieTalkie,
 * mounted once in App.tsx.
 */
const WalkieTalkieScreen = () => {
  const tabBarScroll = useTabBarScroll();
  const navigation = useNavigation();
  const { colors, isDarkMode } = useTheme();
  const myId = useSelector((state: RootState) => (state.profile as any)?._id as string | undefined);
  const onlineIds = useSelector((state: RootState) => state.presence.activeConnects);
  const [people, setPeople] = useState<Person[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [query, setQuery] = useState('');

  const load = useCallback(async () => {
    if (!myId) return;
    setFailed(false);
    try {
      const res: any = await connectAPI.getConnectList(myId);
      const seen = new Set([String(myId)]);
      setPeople(
        (Array.isArray(res?.data) ? (res.data as Person[]) : []).filter((person) => {
          const id = String(person?._id || '');
          if (!id || seen.has(id)) return false;
          seen.add(id);
          return true;
        }),
      );
    } catch {
      setFailed(true);
    }
  }, [myId]);

  useEffect(() => {
    load();
  }, [load]);

  const refresh = useCallback(async () => {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  }, [load]);

  // Online people first: they can answer right away.
  const online = useMemo(() => new Set(onlineIds.map(String)), [onlineIds]);
  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (people || [])
      .filter((person) => !q || nameOf(person).toLowerCase().includes(q))
      .sort(
        (a, b) =>
          Number(online.has(String(b._id))) - Number(online.has(String(a._id))) ||
          nameOf(a).localeCompare(nameOf(b)),
      );
  }, [people, query, online]);

  const card = { backgroundColor: colors.surface.secondary, borderColor: colors.border.primary };
  const muted = { color: colors.text.secondary };

  const empty = failed ? (
    <View style={styles.note}>
      <Text style={[styles.noteText, muted]}>
        Your connects could not be loaded. With no internet, use “Talk nearby” above.
      </Text>
      <TouchableOpacity style={[styles.noteBtn, card]} onPress={load} accessibilityRole="button">
        <Text style={[styles.noteBtnText, { color: colors.text.primary }]}>Try again</Text>
      </TouchableOpacity>
    </View>
  ) : people === null ? (
    <ActivityIndicator style={styles.note} color={colors.primary} />
  ) : people.length === 0 ? (
    <View style={styles.note}>
      <Text style={[styles.noteText, muted]}>You need a connect to talk to.</Text>
      <TouchableOpacity
        style={[styles.noteBtn, card]}
        onPress={() => (navigation as any).navigate('Connects')}
        accessibilityRole="button"
      >
        <Text style={[styles.noteBtnText, { color: colors.text.primary }]}>Find connects</Text>
      </TouchableOpacity>
    </View>
  ) : (
    <Text style={[styles.note, styles.noteText, muted]}>No connect matches “{query.trim()}”.</Text>
  );

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: colors.background.primary }]}>
      <StatusBar barStyle={isDarkMode ? 'light-content' : 'dark-content'} />
      <ScreenHeader title="Walkie-talkie" />
      <FlatList
        {...tabBarScroll}
        data={failed ? [] : shown}
        keyExtractor={(person) => String(person._id)}
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
        refreshing={refreshing}
        onRefresh={refresh}
        ListHeaderComponent={
          <View style={styles.top}>
            <NearbyWalkieCard />
            <Text style={[styles.intro, muted]}>
              Pick someone, then hold the button to talk and let go to listen. On the same Wi-Fi it can connect
              straight over your local network; otherwise it uses the internet.
            </Text>
            {people?.length ? (
              <TextInput
                style={[styles.search, card, { color: colors.text.primary }]}
                placeholder="Search your connects"
                placeholderTextColor={colors.text.secondary}
                accessibilityLabel="Search your connects"
                value={query}
                onChangeText={setQuery}
                autoCorrect={false}
              />
            ) : null}
          </View>
        }
        ListEmptyComponent={empty}
        renderItem={({ item }) => {
          const name = nameOf(item);
          const isOnline = online.has(String(item._id));
          return (
            <TouchableOpacity
              style={[styles.person, card]}
              activeOpacity={0.7}
              onPress={() =>
                openWalkieTalkie({ peerId: String(item._id), peerName: name, peerPic: item.profilePic })
              }
              accessibilityRole="button"
              accessibilityLabel={`Walkie-talkie with ${name}, ${isOnline ? 'online' : 'offline'}`}
            >
              <View>
                <ProfileImage uri={item.profilePic} pixelSize={96} style={styles.avatar} />
                {isOnline ? <View style={[styles.dot, { borderColor: colors.background.primary }]} /> : null}
              </View>
              <View style={styles.personText}>
                <Text style={[styles.name, { color: colors.text.primary }]} numberOfLines={1}>
                  {name}
                </Text>
                <Text style={[styles.state, muted]}>{isOnline ? 'Online' : 'Offline'}</Text>
              </View>
              <Icon name="mic" size={24} color={colors.primary} />
            </TouchableOpacity>
          );
        }}
      />
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1 },
  content: { padding: 16, paddingBottom: 110, gap: 8 },
  top: { gap: 12, marginBottom: 4 },
  intro: { fontSize: 14, lineHeight: 20 },
  search: { borderWidth: 1, borderRadius: 12, paddingHorizontal: 14, minHeight: 46, fontSize: 16 },
  note: { marginTop: 32, alignItems: 'center', gap: 14 },
  noteText: { fontSize: 15, textAlign: 'center' },
  noteBtn: { borderWidth: 1, borderRadius: 999, paddingHorizontal: 20, paddingVertical: 12 },
  noteBtnText: { fontSize: 15, fontWeight: '600' },
  person: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    borderWidth: 1,
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  avatar: { width: 46, height: 46, borderRadius: 23 },
  dot: {
    position: 'absolute',
    right: 0,
    bottom: 0,
    width: 13,
    height: 13,
    borderRadius: 7,
    borderWidth: 2,
    backgroundColor: '#22C55E',
  },
  personText: { flex: 1, minWidth: 0 },
  name: { fontSize: 16, fontWeight: '600' },
  state: { fontSize: 13, marginTop: 1 },
});

export default WalkieTalkieScreen;
