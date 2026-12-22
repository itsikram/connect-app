import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Icon from 'react-native-vector-icons/MaterialIcons';
import {
  formatBytes,
  formatEta,
  formatSpeed,
  isFinished,
  statusText,
  summarizeFiles,
  type Transfer,
  type TransferFile,
} from '../../lib/connectShare/model';
import { Avatar, ProgressBar, iconForFile, useShareColors } from './ui';

const timeAgo = (at?: number) => {
  if (!at) return '';
  const minutes = Math.round((Date.now() - at) / 60000);
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} h ago`;
  return new Date(at).toLocaleDateString();
};

/** Files on their way, then what was sent and received before. */
export default function TransferList({
  transfers,
  history,
  onCancel,
  onOpen,
  onClearFinished,
  onClearHistory,
}: {
  transfers: Transfer[];
  history: Transfer[];
  onCancel: (tid: string) => void;
  onOpen: (file: TransferFile) => void;
  onClearFinished: () => void;
  onClearHistory: () => void;
}) {
  const c = useShareColors();
  const [showAll, setShowAll] = useState(false);
  const shown = new Set(transfers.map((t) => t.tid));
  const earlier = history.filter((t) => !shown.has(t.tid));
  const visibleEarlier = showAll ? earlier : earlier.slice(0, 4);
  const anyFinished = transfers.some((t) => isFinished(t.status));
  if (!transfers.length && !earlier.length) return null;
  return (
    <View style={styles.wrap}>
      {transfers.length ? (
        <View style={styles.section}>
          <Header title="Transfers" action={anyFinished ? 'Clear done' : undefined} onAction={onClearFinished} />
          {transfers.map((t) => (
            <TransferCard key={t.tid} transfer={t} onCancel={() => onCancel(t.tid)} onOpen={onOpen} />
          ))}
        </View>
      ) : null}
      {earlier.length ? (
        <View style={styles.section}>
          <Header title="Earlier" action="Clear" onAction={onClearHistory} />
          <View style={[styles.historyCard, { backgroundColor: c.card, borderColor: c.border }]}>
            {visibleEarlier.map((t, index) => (
              <HistoryRow key={t.tid} transfer={t} first={index === 0} onOpen={onOpen} />
            ))}
          </View>
          {earlier.length > 4 ? (
            <Pressable
              onPress={() => setShowAll((v) => !v)}
              style={styles.more}
              accessibilityRole="button"
              accessibilityLabel={showAll ? 'Show fewer' : `Show all ${earlier.length}`}
            >
              <Text style={[styles.moreText, { color: c.primary }]}>{showAll ? 'Show fewer' : `Show all ${earlier.length}`}</Text>
              <Icon name={showAll ? 'expand-less' : 'expand-more'} size={18} color={c.primary} />
            </Pressable>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

function Header({ title, action, onAction }: { title: string; action?: string; onAction: () => void }) {
  const c = useShareColors();
  return (
    <View style={styles.header}>
      <Text style={[styles.headerTitle, { color: c.muted }]} accessibilityRole="header">
        {title.toUpperCase()}
      </Text>
      {action ? (
        <Pressable onPress={onAction} hitSlop={8} accessibilityRole="button" accessibilityLabel={`${action} ${title}`}>
          <Text style={[styles.headerAction, { color: c.primary }]}>{action}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

function TransferCard({ transfer: t, onCancel, onOpen }: { transfer: Transfer; onCancel: () => void; onOpen: (file: TransferFile) => void }) {
  const c = useShareColors();
  const finished = isFinished(t.status);
  const sending = t.direction === 'send';
  const progress = t.total > 0 ? t.bytes / t.total : finished && t.status === 'done' ? 1 : 0;
  const tone = t.status === 'done' ? c.success : t.status === 'failed' ? c.error : t.status === 'declined' || t.status === 'expired' ? c.warning : c.primary;
  const active = t.status === 'transferring';
  const eta = active ? formatEta(t.total - t.bytes, t.speed) : '';
  const detail = active
    ? [`${formatBytes(t.bytes)} of ${formatBytes(t.total)}`, t.speed > 0 ? formatSpeed(t.speed) : '', eta].filter(Boolean).join(' · ')
    : `${summarizeFiles(t.files)} · ${formatBytes(t.total)}`;
  const openable = !sending && t.status === 'done' ? t.files.filter((f) => f.uri) : [];
  return (
    <View style={[styles.card, { backgroundColor: c.card, borderColor: c.border }]}>
      <View style={styles.cardHead}>
        <View>
          <Avatar uri={t.peer.profilePic} name={t.peer.name} size={40} />
          <View style={[styles.badge, { backgroundColor: tone, borderColor: c.card }]}>
            <Icon name={sending ? 'file-upload' : 'file-download'} size={11} color="#FFFFFF" />
          </View>
        </View>
        <View
          style={styles.texts}
          accessible
          accessibilityLabel={`${sending ? 'To' : 'From'} ${t.peer.name}. ${statusText(t)}. ${detail}`}
          accessibilityValue={active ? { min: 0, max: 100, now: Math.round(progress * 100) } : undefined}
        >
          <Text style={[styles.title, { color: c.text }]} numberOfLines={1}>
            {sending ? 'To ' : 'From '}
            {t.peer.name}
          </Text>
          <View style={styles.statusRow}>
            <Text style={[styles.status, { color: finished ? tone : c.primary }]} numberOfLines={1}>
              {statusText(t)}
            </Text>
            <Text style={[styles.via, { color: c.muted }]}>
              {' · '}
              {t.via === 'lan' ? (t.nfc ? 'Tap + Wi-Fi' : 'Wi-Fi') : 'Internet'}
            </Text>
          </View>
        </View>
        {!finished ? (
          <Pressable
            onPress={onCancel}
            hitSlop={10}
            style={({ pressed }) => [styles.iconButton, { backgroundColor: c.background }, pressed && { opacity: 0.6 }]}
            accessibilityRole="button"
            accessibilityLabel={`Cancel ${sending ? 'sending to' : 'receiving from'} ${t.peer.name}`}
          >
            <Icon name="close" size={18} color={c.muted} />
          </Pressable>
        ) : null}
      </View>
      {!finished ? <ProgressBar value={progress} style={styles.bar} /> : null}
      <Text style={[styles.detail, { color: c.muted }]} numberOfLines={1}>
        {detail}
      </Text>
      {openable.length ? (
        <View style={styles.files}>
          {openable.slice(0, 6).map((file, index) => (
            <FileRow key={`${file.name}-${index}`} file={file} onOpen={() => onOpen(file)} />
          ))}
          {openable.length > 6 ? (
            <Text style={[styles.detail, { color: c.muted }]}>
              +{openable.length - 6} more in the Connect Share folders
            </Text>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

function FileRow({ file, onOpen }: { file: TransferFile; onOpen: () => void }) {
  const c = useShareColors();
  return (
    <Pressable
      onPress={onOpen}
      style={({ pressed }) => [styles.fileRow, { backgroundColor: c.background }, pressed && { opacity: 0.7 }]}
      accessibilityRole="button"
      accessibilityLabel={`Open ${file.name}`}
    >
      <Icon name={iconForFile(file.mime, file.name)} size={18} color={c.primary} />
      <Text style={[styles.fileName, { color: c.text }]} numberOfLines={1}>
        {file.name}
      </Text>
      <Text style={[styles.fileSize, { color: c.muted }]}>{formatBytes(file.size)}</Text>
      <Icon name="open-in-new" size={16} color={c.muted} />
    </Pressable>
  );
}

function HistoryRow({ transfer: t, first, onOpen }: { transfer: Transfer; first: boolean; onOpen: (file: TransferFile) => void }) {
  const c = useShareColors();
  const sending = t.direction === 'send';
  const ok = t.status === 'done';
  const file = !sending && ok ? t.files.find((f) => f.uri) : undefined;
  const content = (
    <>
      <Icon name={sending ? 'file-upload' : 'file-download'} size={18} color={ok ? c.primary : c.muted} />
      <View style={styles.texts}>
        <Text style={[styles.historyTitle, { color: c.text }]} numberOfLines={1}>
          {summarizeFiles(t.files)} {sending ? 'to' : 'from'} {t.peer.name}
        </Text>
        <Text style={[styles.historyMeta, { color: ok ? c.muted : c.warning }]} numberOfLines={1}>
          {ok ? formatBytes(t.total) : statusText(t)} · {timeAgo(t.endedAt || t.startedAt)}
        </Text>
      </View>
      {file ? <Icon name="open-in-new" size={16} color={c.muted} /> : null}
    </>
  );
  const style = [styles.historyRow, !first && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.border }];
  if (!file) {
    return (
      <View style={style} accessible>
        {content}
      </View>
    );
  }
  return (
    <Pressable
      onPress={() => onOpen(file)}
      style={({ pressed }) => [...style, pressed && { opacity: 0.7 }]}
      accessibilityRole="button"
      accessibilityLabel={`Open ${file.name} from ${t.peer.name}`}
    >
      {content}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 18 },
  section: { gap: 10 },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 4 },
  headerTitle: { fontSize: 12, fontWeight: '700', letterSpacing: 0.8 },
  headerAction: { fontSize: 13, fontWeight: '700' },
  card: { borderWidth: 1, borderRadius: 18, padding: 12, gap: 8 },
  cardHead: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  badge: {
    position: 'absolute',
    right: -3,
    bottom: -3,
    width: 20,
    height: 20,
    borderRadius: 10,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  texts: { flex: 1, minWidth: 0 },
  title: { fontSize: 15, fontWeight: '700' },
  statusRow: { flexDirection: 'row', alignItems: 'center', marginTop: 1 },
  status: { fontSize: 13, fontWeight: '600', flexShrink: 1 },
  via: { fontSize: 13 },
  iconButton: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center' },
  bar: { marginTop: 2 },
  detail: { fontSize: 12.5, fontVariant: ['tabular-nums'] },
  files: { gap: 6, marginTop: 2 },
  fileRow: { flexDirection: 'row', alignItems: 'center', gap: 10, borderRadius: 12, paddingHorizontal: 10, minHeight: 40 },
  fileName: { flex: 1, fontSize: 13.5 },
  fileSize: { fontSize: 12 },
  historyCard: { borderWidth: 1, borderRadius: 18, paddingHorizontal: 12 },
  historyRow: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 56, paddingVertical: 8 },
  historyTitle: { fontSize: 14, fontWeight: '600' },
  historyMeta: { fontSize: 12.5, marginTop: 1 },
  more: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 2, minHeight: 36 },
  moreText: { fontSize: 13.5, fontWeight: '700' },
});
