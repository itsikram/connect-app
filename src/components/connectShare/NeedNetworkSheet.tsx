import React from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import Icon from 'react-native-vector-icons/MaterialIcons';
import ShareSheetFrame from '../share/ShareSheetFrame';
import { isIphone, type NativeNetwork } from '../../lib/connectShare/native';
import { firstName, formatBytes, summarizeFiles, type Person } from '../../lib/connectShare/model';
import type { NeedNetwork } from '../../lib/connectShare/engine';
import { Avatar, Button, useShareColors } from './ui';

const networkName = (network: NativeNetwork | null) => {
  if (!network) return 'Checking…';
  if (network.type === 'hotspot') return 'Your hotspot';
  if (network.type === 'wifi') return network.ssid ? network.ssid : 'Wi-Fi';
  if (network.type === 'ethernet') return 'Wired network';
  if (network.type === 'cellular') return 'Mobile data';
  return 'No network';
};

/**
 * The two phones cannot reach each other: ask to join one Wi-Fi or hotspot.
 * The engine keeps trying and sends by itself once they can.
 */
export default function NeedNetworkSheet({
  need,
  me,
  network,
  canSendLive,
  onWifi,
  onHotspot,
  onSettings,
  onSendLive,
  onCancel,
}: {
  need: NeedNetwork;
  me: Person | null;
  network: NativeNetwork | null;
  canSendLive: boolean;
  /** Android: opens Wi-Fi or hotspot settings. iPhone: left out (see onSettings). */
  onWifi?: () => void;
  onHotspot?: () => void;
  /** iPhone: Connect's page in Settings, where Local Network is switched on. */
  onSettings?: () => void;
  onSendLive: () => void;
  onCancel: () => void;
}) {
  const c = useShareColors();
  const them = need.target;
  const who = firstName(them.own ? 'your other phone' : them.name);
  const size = need.files.reduce((n, f) => n + f.size, 0);
  return (
    <ShareSheetFrame title="Join the same network" onClose={onCancel}>
      <View style={styles.body}>
        <View style={styles.pair} accessible accessibilityLabel={`You are on ${networkName(network)}. ${them.name} is on another network.`}>
          <Side person={me} label="You" network={networkName(network)} />
          <View style={styles.link}>
            <View style={[styles.dash, { borderColor: c.warning }]} />
            <View style={[styles.linkIcon, { backgroundColor: c.warnTint }]}>
              <Icon name="wifi-off" size={18} color={c.warning} />
            </View>
            <View style={[styles.dash, { borderColor: c.warning }]} />
          </View>
          <Side person={them} label={them.own ? 'Your phone' : firstName(them.name)} network="Another network" />
        </View>

        <Text style={[styles.lead, { color: c.text }]}>
          To send {summarizeFiles(need.files)} ({formatBytes(size)}) over Wi-Fi, both phones need to be on one network.
        </Text>
        <View style={[styles.steps, { backgroundColor: c.card, borderColor: c.border }]}>
          <Step n={1} text={`Join the same Wi-Fi as ${who}`} />
          <Step n={2} text={`Or turn on your ${isIphone ? 'Personal Hotspot' : 'hotspot'} and ask ${who} to join it`} />
          <Step n={3} text="Keep Connect Share open on both phones" />
          {isIphone ? <Step n={4} text="On this iPhone, Local Network must be on for Connect (Settings › Connect)" /> : null}
        </View>

        {onWifi || onHotspot || onSettings ? (
          <View style={styles.actions}>
            {onWifi ? <Button label="Wi-Fi" icon="wifi" variant="secondary" onPress={onWifi} style={styles.action} /> : null}
            {onHotspot ? (
              <Button label="Hotspot" icon="wifi-tethering" variant="secondary" onPress={onHotspot} style={styles.action} />
            ) : null}
            {onSettings ? (
              <Button label="Open Settings" icon="settings" variant="secondary" onPress={onSettings} style={styles.action} />
            ) : null}
          </View>
        ) : null}

        <View style={[styles.waiting, { backgroundColor: c.tint }]} accessibilityLiveRegion="polite">
          <ActivityIndicator size="small" color={c.primary} />
          <Text style={[styles.waitingText, { color: c.text }]}>
            Waiting for both phones to share a network. It sends by itself.
          </Text>
        </View>

        {canSendLive ? (
          <Button
            label="Send over the internet instead"
            icon="public"
            variant="ghost"
            onPress={onSendLive}
            accessibilityLabel={`Send to ${them.name} over the internet instead. Uses mobile data.`}
          />
        ) : null}
        <Button label="Cancel" variant="secondary" onPress={onCancel} />
      </View>
    </ShareSheetFrame>
  );
}

function Side({ person, label, network }: { person: Person | null; label: string; network: string }) {
  const c = useShareColors();
  return (
    <View style={styles.side}>
      <Avatar uri={person?.profilePic} name={person?.name || label} size={56} />
      <Text style={[styles.sideName, { color: c.text }]} numberOfLines={1}>
        {label}
      </Text>
      <Text style={[styles.sideNet, { color: c.muted }]} numberOfLines={1}>
        {network}
      </Text>
    </View>
  );
}

function Step({ n, text }: { n: number; text: string }) {
  const c = useShareColors();
  return (
    <View style={styles.step}>
      <View style={[styles.stepNo, { backgroundColor: c.tint }]}>
        <Text style={[styles.stepNoText, { color: c.primary }]}>{n}</Text>
      </View>
      <Text style={[styles.stepText, { color: c.text }]}>{text}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  body: { gap: 14 },
  pair: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', paddingVertical: 4 },
  side: { width: 104, alignItems: 'center', gap: 4 },
  sideName: { fontSize: 14, fontWeight: '700', marginTop: 4 },
  sideNet: { fontSize: 12 },
  link: { flex: 1, flexDirection: 'row', alignItems: 'center', marginBottom: 34 },
  dash: { flex: 1, borderTopWidth: 2, borderStyle: 'dashed' },
  linkIcon: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center', marginHorizontal: 4 },
  lead: { fontSize: 14.5, lineHeight: 20, textAlign: 'center' },
  steps: { borderWidth: 1, borderRadius: 16, padding: 12, gap: 10 },
  step: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  stepNo: { width: 24, height: 24, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  stepNoText: { fontSize: 12.5, fontWeight: '800' },
  stepText: { flex: 1, fontSize: 13.5, lineHeight: 18 },
  actions: { flexDirection: 'row', gap: 10 },
  action: { flex: 1 },
  waiting: { flexDirection: 'row', alignItems: 'center', gap: 10, borderRadius: 14, padding: 12 },
  waitingText: { flex: 1, fontSize: 13, lineHeight: 18 },
});
