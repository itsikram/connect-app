import React from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import Icon from 'react-native-vector-icons/MaterialIcons';
import { isVouched, type NearbyDevice } from '../../lib/connectShare/model';
import { Avatar, Chip, useShareColors } from './ui';

/** Everyone the radar found, one row each, with the way to reach them. */
export default function NearbyList({
  devices,
  canSend,
  busy,
  onSend,
}: {
  devices: NearbyDevice[];
  canSend: boolean;
  /** Profile keys a send is starting to. */
  busy: string[];
  onSend: (device: NearbyDevice) => void;
}) {
  if (!devices.length) return null;
  return (
    <View style={styles.list}>
      {devices.map((device) => (
        <Row key={device.key} device={device} canSend={canSend} busy={busy.includes(device.key)} onSend={() => onSend(device)} />
      ))}
    </View>
  );
}

function Row({ device, canSend, busy, onSend }: { device: NearbyDevice; canSend: boolean; busy: boolean; onSend: () => void }) {
  const c = useShareColors();
  const ring = device.reach === 'yes' ? c.primary : device.reach === 'no' ? c.warning : undefined;
  const where =
    device.reach === 'yes'
      ? { label: 'Same Wi-Fi', icon: 'wifi', tone: 'success' as const }
      : device.reach === 'no'
        ? { label: 'Other network', icon: 'wifi-off', tone: 'warning' as const }
        : { label: 'Checking…', icon: 'sync', tone: 'neutral' as const };
  const vouched = isVouched(device);
  const label = `${device.name}, ${device.deviceName}. ${where.label}.${vouched ? '' : ' Not verified.'}`;
  return (
    <View style={[styles.row, { backgroundColor: c.card, borderColor: c.border }]}>
      <Avatar uri={device.profilePic} name={device.name} size={46} ring={ring} />
      <View style={styles.texts} accessible accessibilityLabel={label}>
        <Text style={[styles.name, { color: c.text }]} numberOfLines={1}>
          {device.own ? 'Your other phone' : device.name}
        </Text>
        <Text style={[styles.device, { color: c.muted }]} numberOfLines={1}>
          {device.deviceName || 'Phone'}
        </Text>
        <View style={styles.chips}>
          <Chip label={where.label} icon={where.icon} tone={where.tone} />
          {device.own ? <Chip label="Your device" icon="phone-android" tone="primary" /> : null}
          {!device.own && device.connect ? <Chip label="Connect" icon="people" tone="primary" /> : null}
          {vouched ? null : <Chip label="Not verified" icon="warning" tone="warning" />}
          {device.sources.includes('nfc') ? <Chip label="Tapped" icon="wifi-tethering" /> : null}
        </View>
      </View>
      <Pressable
        onPress={onSend}
        disabled={!canSend || busy}
        style={({ pressed }) => [
          styles.send,
          { backgroundColor: canSend ? c.primary : c.border },
          pressed && { opacity: 0.8 },
        ]}
        accessibilityRole="button"
        accessibilityLabel={canSend ? `Send to ${device.name}${vouched ? '' : ', not verified'}` : 'Pick files first to send'}
        accessibilityState={{ disabled: !canSend || busy, busy }}
        hitSlop={6}
      >
        {busy ? (
          <ActivityIndicator size="small" color={c.onPrimary} />
        ) : (
          <>
            <Icon name="send" size={16} color={canSend ? c.onPrimary : c.muted} />
            <Text style={[styles.sendText, { color: canSend ? c.onPrimary : c.muted }]}>Send</Text>
          </>
        )}
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  list: { gap: 10 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, borderWidth: 1, borderRadius: 18, padding: 12 },
  texts: { flex: 1, minWidth: 0 },
  name: { fontSize: 15.5, fontWeight: '700' },
  device: { fontSize: 12.5, marginTop: 1 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 7 },
  send: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    borderRadius: 999,
    paddingHorizontal: 14,
    minHeight: 38,
    minWidth: 84,
    justifyContent: 'center',
  },
  sendText: { fontSize: 14, fontWeight: '700' },
});
