import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Icon from 'react-native-vector-icons/MaterialIcons';
import ShareSheetFrame from '../share/ShareSheetFrame';
import { formatBytes, summarizeFiles, type Incoming } from '../../lib/connectShare/model';
import { Avatar, Button, Chip, iconForFile, useShareColors } from './ui';

/** "Ikram wants to send you 3 photos" with Accept and Decline. */
export default function IncomingShareSheet({
  incoming,
  waiting,
  onAccept,
  onDecline,
}: {
  incoming: Incoming;
  /** More offers queued behind this one. */
  waiting: number;
  onAccept: () => void;
  onDecline: () => void;
}) {
  const c = useShareColors();
  const from = incoming.from;
  const verify =
    incoming.verified === null
      ? { label: 'Checking sender', icon: 'hourglass-empty', tone: 'neutral' as const }
      : incoming.verified
        ? { label: 'Verified sender', icon: 'check-circle', tone: 'success' as const }
        : { label: 'Not verified', icon: 'warning', tone: 'warning' as const };
  const via = incoming.via === 'live' ? 'Over the internet' : incoming.nfc ? 'Tap + Wi-Fi' : 'Same Wi-Fi';
  const files = incoming.files.slice(0, 4);
  return (
    <ShareSheetFrame title="Files for you" onClose={onDecline}>
      <View style={styles.body}>
        <View style={styles.who} accessible accessibilityLabel={`${from.name} wants to send you ${summarizeFiles(incoming.files)}, ${formatBytes(incoming.total)}. ${verify.label}.`}>
          <Avatar uri={from.profilePic} name={from.name} size={72} ring={c.primary} />
          <Text style={[styles.name, { color: c.text }]} numberOfLines={1}>
            {from.name}
          </Text>
          <Text style={[styles.what, { color: c.muted }]}>
            wants to send you {summarizeFiles(incoming.files)} · {formatBytes(incoming.total)}
          </Text>
          <View style={styles.chips}>
            <Chip label={verify.label} icon={verify.icon} tone={verify.tone} />
            <Chip label={via} icon={incoming.via === 'live' ? 'public' : 'wifi'} tone="primary" />
            {from.deviceName ? <Chip label={from.deviceName} icon="phone-android" /> : null}
          </View>
        </View>

        <View style={[styles.files, { backgroundColor: c.card, borderColor: c.border }]}>
          {files.map((file, index) => (
            <View
              key={`${file.name}-${index}`}
              style={[styles.file, index > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.border }]}
            >
              <View style={[styles.fileIcon, { backgroundColor: c.tint }]}>
                <Icon name={iconForFile(file.mime, file.name)} size={18} color={c.primary} />
              </View>
              <Text style={[styles.fileName, { color: c.text }]} numberOfLines={1}>
                {file.name}
              </Text>
              <Text style={[styles.fileSize, { color: c.muted }]}>{formatBytes(file.size)}</Text>
            </View>
          ))}
          {incoming.files.length > files.length ? (
            <Text style={[styles.more, { color: c.muted }]}>and {incoming.files.length - files.length} more</Text>
          ) : null}
        </View>

        {incoming.verified === false ? (
          <Text style={[styles.note, { color: c.muted }]}>
            Only accept if you know whose phone this is. Files are saved to your Connect Share folders.
          </Text>
        ) : null}
        {waiting > 0 ? (
          <Text style={[styles.note, { color: c.muted }]}>
            {waiting} more {waiting === 1 ? 'share is' : 'shares are'} waiting after this one.
          </Text>
        ) : null}

        <View style={styles.actions}>
          <Button label="Decline" variant="secondary" onPress={onDecline} style={styles.action} />
          <Button
            label="Accept"
            icon="file-download"
            onPress={onAccept}
            style={styles.action}
            accessibilityLabel={`Accept files from ${from.name}`}
          />
        </View>
      </View>
    </ShareSheetFrame>
  );
}

const styles = StyleSheet.create({
  body: { gap: 16 },
  who: { alignItems: 'center', gap: 6 },
  name: { fontSize: 20, fontWeight: '800', marginTop: 6 },
  what: { fontSize: 14, textAlign: 'center' },
  chips: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 6, marginTop: 4 },
  files: { borderWidth: 1, borderRadius: 16, paddingHorizontal: 12 },
  file: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 50 },
  fileIcon: { width: 32, height: 32, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  fileName: { flex: 1, fontSize: 14 },
  fileSize: { fontSize: 12.5 },
  more: { fontSize: 12.5, paddingBottom: 10 },
  note: { fontSize: 13, lineHeight: 18, textAlign: 'center', paddingHorizontal: 8 },
  actions: { flexDirection: 'row', gap: 10 },
  action: { flex: 1 },
});
