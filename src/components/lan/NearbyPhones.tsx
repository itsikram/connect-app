import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useIsFocused } from '@react-navigation/native';
import { useTheme } from '../../contexts/ThemeContext';
import { useLanAllowed } from '../../lib/lan/allowed';
import { useLanBrowsing, useLanStatus } from '../../lib/lan/hooks';
import type { LanPerson } from '../../lib/lan/hub';
import { lan } from '../../lib/lan/service';
import GlassButton from '../glass/GlassButton';
import GlassCard from '../glass/GlassCard';
import ProfileImage from '../ProfileImage';
import { useKnownPeople } from './useKnownPeople';

/**
 * Messages, without internet: the people whose phones are on the same Wi-Fi or
 * hotspot. Nothing shows while the server is there.
 */
export default function NearbyPhones({ online, onChat }: { online: boolean; onChat: (person: LanPerson) => void }) {
  const focused = useIsFocused();
  const allowed = useLanAllowed();
  const show = lan.supported && allowed === true && !online;
  useLanBrowsing(show && focused);
  const { on, network, searching, remotes } = useLanStatus();
  const { colors } = useTheme();
  const asIKnow = useKnownPeople();
  if (!show || !on) return null;
  const people = remotes
    .flatMap((one) => (one.person ? [{ ...one, person: asIKnow(one.person) }] : []))
    .sort((a, b) => Number(b.linked) - Number(a.linked) || a.person.name.localeCompare(b.person.name));
  return (
    <GlassCard style={styles.card}>
      <View testID="nearby-phones">
        <Text style={[styles.title, { color: colors.text.primary }]} accessibilityRole="header">
          No internet
        </Text>
        <Text style={[styles.body, { color: colors.text.secondary }]}>
          {!network
            ? 'Join the same Wi-Fi as a friend, or turn on a hotspot, to chat and call without internet.'
            : people.length
              ? 'You can still chat and call with people on this Wi-Fi.'
              : searching
                ? 'Looking for Connect on this Wi-Fi...'
                : 'Nobody with Connect open on this Wi-Fi yet.'}
        </Text>
        {people.map((one) => (
          <View key={one.key} style={styles.row}>
            <ProfileImage uri={one.person.pic} pixelSize={88} style={styles.face} />
            <View style={styles.text}>
              <Text style={[styles.name, { color: colors.text.primary }]} numberOfLines={1}>
                {one.person.name}
              </Text>
              <Text style={[styles.small, { color: colors.text.secondary }]} numberOfLines={1}>
                {one.linked ? 'Ready to chat and call' : 'On this Wi-Fi'}
              </Text>
            </View>
            {one.linked ? (
              <GlassButton title="Chat" size="small" variant="prominent" onPress={() => onChat(one.person)} accessibilityLabel={`Chat with ${one.person.name}`} />
            ) : (
              <GlassButton
                title="Connect"
                size="small"
                loading={Boolean(one.pairing)}
                onPress={() => lan.ask(one.key)}
                accessibilityLabel={`Connect to ${one.person.name}`}
              />
            )}
          </View>
        ))}
      </View>
    </GlassCard>
  );
}

const styles = StyleSheet.create({
  card: { marginHorizontal: 16, marginBottom: 12, padding: 16 },
  title: { fontSize: 16, fontWeight: '700' },
  body: { fontSize: 14, lineHeight: 20, marginTop: 2 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 12 },
  face: { width: 44, height: 44, borderRadius: 22 },
  text: { flex: 1, minWidth: 0 },
  name: { fontSize: 15, fontWeight: '600' },
  small: { fontSize: 13, marginTop: 1 },
});
