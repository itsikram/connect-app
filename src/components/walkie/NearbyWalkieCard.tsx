import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { useSelector } from 'react-redux';
import Icon from 'react-native-vector-icons/MaterialIcons';
import { RootState } from '../../store';
import { useTheme } from '../../contexts/ThemeContext';
import { openNearbyWalkie } from '../../lib/walkie';
import { walkieLanNative } from '../../lib/walkieLan/native';
import { findByRoomNumber, findNearbyHosts, type NearbyHost } from '../../lib/walkieLan/find';

/**
 * The walkie-talkie with no internet, at the top of the walkie-talkie screen:
 * one person starts it (their phone is the host), the other joins from theirs,
 * on the same Wi-Fi or on the host's hotspot. It needs no connect list and no
 * server, so it works when nothing else on this screen does.
 */
const NearbyWalkieCard = () => {
  const { colors } = useTheme();
  const profile = useSelector((state: RootState) => state.profile as any);
  const [open, setOpen] = useState(false);
  const [searching, setSearching] = useState(false);
  const [hosts, setHosts] = useState<NearbyHost[]>([]);
  const [note, setNote] = useState('');
  const [number, setNumber] = useState('');
  const run = useRef(0);
  useEffect(
    () => () => {
      run.current += 1;
    },
    [],
  );

  const me = useCallback(
    () => ({
      profileId: String(profile?._id || ''),
      name: String(
        profile?.fullName || [profile?.user?.firstName, profile?.user?.surname].filter(Boolean).join(' ') || 'Someone',
      ),
      pic: /^https?:/.test(String(profile?.profilePic || '')) ? String(profile.profilePic) : '',
    }),
    [profile],
  );

  const search = useCallback(async () => {
    const mine = (run.current += 1);
    setSearching(true);
    setNote('');
    setHosts([]);
    const result = await findNearbyHosts().catch(() => ({ onNetwork: true, hosts: [] as NearbyHost[] }));
    if (mine !== run.current) return;
    setSearching(false);
    setHosts(result.hosts);
    if (!result.onNetwork) setNote("Turn on Wi-Fi, or join the other phone's hotspot, then search again.");
    else if (!result.hosts.length) setNote('No walkie-talkie found. Ask them to tap Start, then search again.');
  }, []);

  const join = useCallback(
    (host: NearbyHost) => {
      run.current += 1;
      setOpen(false);
      openNearbyWalkie({ role: 'guest', me: me(), ip: host.ip, port: host.port, hostName: host.name });
    },
    [me],
  );

  const joinByNumber = useCallback(async () => {
    if (!number.trim()) return;
    const mine = (run.current += 1);
    setSearching(true);
    setNote('');
    const host = await findByRoomNumber(number).catch(() => null);
    if (mine !== run.current) return;
    setSearching(false);
    if (host) join(host);
    else setNote(`No walkie-talkie at room number ${number.trim()}.`);
  }, [number, join]);

  if (!walkieLanNative.supported) return null;

  const card = { backgroundColor: colors.surface.secondary, borderColor: colors.border.primary };
  const text = { color: colors.text.primary };
  const muted = { color: colors.text.secondary };

  return (
    <View style={[styles.card, card]}>
      <Text style={[styles.title, text]}>No internet? Talk nearby</Text>
      <Text style={[styles.help, muted]}>Same Wi-Fi, or one phone's hotspot. One starts, the other joins.</Text>
      <View style={styles.row}>
        <TouchableOpacity
          style={[styles.button, { backgroundColor: colors.primary }]}
          onPress={() => {
            run.current += 1;
            setOpen(false);
            openNearbyWalkie({ role: 'host', me: me() });
          }}
          accessibilityRole="button"
          accessibilityLabel="Start a nearby walkie-talkie"
        >
          <Icon name="wifi-tethering" size={20} color="#fff" />
          <Text style={[styles.buttonText, styles.onPrimary]}>Start</Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={[styles.button, styles.outline, { borderColor: colors.primary }]}
          onPress={() => {
            setOpen(true);
            search();
          }}
          accessibilityRole="button"
          accessibilityLabel="Join a nearby walkie-talkie"
        >
          <Icon name="search" size={20} color={colors.primary} />
          <Text style={[styles.buttonText, { color: colors.primary }]}>Join</Text>
        </TouchableOpacity>
      </View>

      {open ? (
        <View style={styles.join}>
          {hosts.map(host => (
            <TouchableOpacity
              key={`${host.ip}:${host.port}`}
              style={[styles.host, { borderColor: colors.border.primary }]}
              onPress={() => join(host)}
              accessibilityRole="button"
              accessibilityLabel={`Join ${host.name}`}
            >
              <Icon name="settings-voice" size={22} color={colors.primary} />
              <Text style={[styles.hostName, text]} numberOfLines={1}>
                {host.name}
              </Text>
              <Text style={[styles.help, muted]}>{host.busy ? 'Busy' : 'Join'}</Text>
            </TouchableOpacity>
          ))}
          {searching ? (
            <View style={styles.searching}>
              <ActivityIndicator color={colors.primary} />
              <Text style={[styles.help, muted]}>Looking around…</Text>
            </View>
          ) : null}
          {note ? <Text style={[styles.help, muted]}>{note}</Text> : null}
          <View style={styles.row}>
            <TextInput
              style={[styles.input, { color: colors.text.primary, borderColor: colors.border.primary }]}
              placeholder="Room number"
              placeholderTextColor={colors.text.secondary}
              accessibilityLabel="Room number"
              value={number}
              onChangeText={setNumber}
              keyboardType="numbers-and-punctuation"
              autoCorrect={false}
              onSubmitEditing={joinByNumber}
            />
            <TouchableOpacity
              style={[styles.small, { borderColor: colors.border.primary }]}
              onPress={number.trim() ? joinByNumber : search}
              disabled={searching}
              accessibilityRole="button"
              accessibilityLabel={number.trim() ? 'Join by room number' : 'Search again'}
            >
              <Text style={[styles.smallText, text]}>{number.trim() ? 'Join' : 'Search again'}</Text>
            </TouchableOpacity>
          </View>
        </View>
      ) : null}
    </View>
  );
};

const styles = StyleSheet.create({
  card: { borderWidth: 1, borderRadius: 14, padding: 14, gap: 8 },
  title: { fontSize: 16, fontWeight: '700' },
  help: { fontSize: 13, lineHeight: 18 },
  row: { flexDirection: 'row', gap: 10, alignItems: 'center' },
  button: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    minHeight: 46,
    borderRadius: 999,
  },
  outline: { borderWidth: 1.5 },
  buttonText: { fontSize: 15, fontWeight: '700' },
  onPrimary: { color: '#fff' },
  join: { gap: 8, marginTop: 4 },
  host: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 12,
    minHeight: 50,
  },
  hostName: { flex: 1, fontSize: 15, fontWeight: '600' },
  searching: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  input: { flex: 1, borderWidth: 1, borderRadius: 12, paddingHorizontal: 12, minHeight: 44, fontSize: 15 },
  small: { borderWidth: 1, borderRadius: 999, paddingHorizontal: 16, minHeight: 44, justifyContent: 'center' },
  smallText: { fontSize: 14, fontWeight: '600' },
});

export default NearbyWalkieCard;
