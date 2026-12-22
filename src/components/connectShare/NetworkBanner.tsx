import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Icon from 'react-native-vector-icons/MaterialIcons';
import type { NativeNetwork } from '../../lib/connectShare/native';
import { useShareColors } from './ui';

/** Which network nearby sharing uses, or what to do when there is none. */
export default function NetworkBanner({
  network,
  onWifi,
  onHotspot,
}: {
  network: NativeNetwork | null;
  /** Left out on iPhone: iOS does not let apps open Wi-Fi or hotspot settings. */
  onWifi?: () => void;
  onHotspot?: () => void;
}) {
  const c = useShareColors();
  if (!network) return null;
  const local = network.type === 'wifi' || network.type === 'hotspot' || network.type === 'ethernet';
  if (local) {
    const ip = network.ips[0]?.ip;
    const label =
      network.type === 'hotspot'
        ? 'Your hotspot is on'
        : network.type === 'ethernet'
          ? 'Wired network'
          : network.ssid
            ? `Wi-Fi · ${network.ssid}`
            : 'Connected to Wi-Fi';
    return (
      <View style={[styles.row, { backgroundColor: c.tint }]} accessible accessibilityLabel={`${label}. Nearby sharing is ready.`}>
        <View style={[styles.dot, { backgroundColor: c.success }]} />
        <Icon name={network.type === 'hotspot' ? 'wifi-tethering' : 'wifi'} size={18} color={c.primary} />
        <Text style={[styles.label, { color: c.text }]} numberOfLines={1}>
          {label}
        </Text>
        {ip ? <Text style={[styles.ip, { color: c.muted }]}>{ip}</Text> : null}
      </View>
    );
  }
  const text =
    network.type === 'cellular'
      ? 'You are on mobile data. Nearby sharing goes over Wi-Fi or a hotspot.'
      : 'Not connected. Join a Wi-Fi or turn on your hotspot to share nearby.';
  return (
    <View style={[styles.warn, { backgroundColor: c.warnTint }]}>
      <View style={styles.warnHead}>
        <Icon name="wifi-off" size={18} color={c.warning} />
        <Text style={[styles.warnText, { color: c.text }]}>{text}</Text>
      </View>
      {onWifi || onHotspot ? (
        <View style={styles.actions}>
          {onWifi ? <Action icon="wifi" label="Wi-Fi" onPress={onWifi} /> : null}
          {onHotspot ? <Action icon="wifi-tethering" label="Hotspot" onPress={onHotspot} /> : null}
        </View>
      ) : (
        <Text style={[styles.hint, { color: c.muted }]}>
          Open the Settings app to join a Wi-Fi or turn on Personal Hotspot.
        </Text>
      )}
    </View>
  );
}

function Action({ icon, label, onPress }: { icon: string; label: string; onPress: () => void }) {
  const c = useShareColors();
  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [styles.action, { borderColor: c.border, backgroundColor: c.background }, pressed && { opacity: 0.7 }]}
      accessibilityRole="button"
      accessibilityLabel={`Open ${label} settings`}
    >
      <Icon name={icon} size={16} color={c.primary} />
      <Text style={[styles.actionText, { color: c.text }]}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 8, borderRadius: 14, paddingHorizontal: 12, minHeight: 40 },
  dot: { width: 7, height: 7, borderRadius: 4 },
  label: { flex: 1, fontSize: 13.5, fontWeight: '600' },
  ip: { fontSize: 12, fontVariant: ['tabular-nums'] },
  warn: { borderRadius: 14, padding: 12, gap: 10 },
  warnHead: { flexDirection: 'row', gap: 8, alignItems: 'flex-start' },
  hint: { fontSize: 12.5, lineHeight: 17, marginLeft: 26 },
  warnText: { flex: 1, fontSize: 13.5, lineHeight: 19 },
  actions: { flexDirection: 'row', gap: 8, paddingLeft: 26 },
  action: { flexDirection: 'row', alignItems: 'center', gap: 6, borderWidth: 1, borderRadius: 999, paddingHorizontal: 12, minHeight: 34 },
  actionText: { fontSize: 13, fontWeight: '600' },
});
