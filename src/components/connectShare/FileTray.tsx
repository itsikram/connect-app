import React, { useEffect, useState } from 'react';
import { Image, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import Icon from 'react-native-vector-icons/MaterialIcons';
import { fileKind, formatBytes, type ShareFile } from '../../lib/connectShare/model';
import { shareNative } from '../../lib/connectShare/engine';
import { iconForFile, useShareColors } from './ui';

/**
 * What will be sent: big "choose" buttons while empty, then a strip of
 * thumbnails with their total size.
 */
export default function FileTray({
  files,
  onPick,
  onRemove,
  onClear,
}: {
  files: ShareFile[];
  onPick: (kind: 'media' | 'files') => void;
  onRemove: (id: string) => void;
  onClear: () => void;
}) {
  const c = useShareColors();
  const total = files.reduce((n, f) => n + f.size, 0);

  if (!files.length) {
    return (
      <View style={[styles.empty, { borderColor: c.border, backgroundColor: c.card }]}>
        <View style={[styles.emptyIcon, { backgroundColor: c.tint }]}>
          <Icon name="file-upload" size={26} color={c.primary} />
        </View>
        <Text style={[styles.emptyTitle, { color: c.text }]}>Choose what to send</Text>
        <Text style={[styles.emptyText, { color: c.muted }]}>
          Photos, videos, music, documents or apps. Any size, no internet needed nearby.
        </Text>
        <View style={styles.pickRow}>
          <PickButton icon="photo-library" label="Photos & videos" onPress={() => onPick('media')} primary />
          <PickButton icon="folder" label="Files" onPress={() => onPick('files')} />
        </View>
      </View>
    );
  }

  return (
    <View style={[styles.tray, { borderColor: c.border, backgroundColor: c.card }]}>
      <View style={styles.trayHead}>
        <Text style={[styles.trayTitle, { color: c.text }]}>
          {files.length} {files.length === 1 ? 'item' : 'items'}
          <Text style={{ color: c.muted, fontWeight: '500' }}> · {formatBytes(total)}</Text>
        </Text>
        <Pressable onPress={onClear} hitSlop={10} accessibilityRole="button" accessibilityLabel="Clear the selection">
          <Text style={[styles.clear, { color: c.primary }]}>Clear</Text>
        </Pressable>
      </View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.strip}>
        {files.map((file) => (
          <FileThumb key={file.id} file={file} onRemove={() => onRemove(file.id)} />
        ))}
        <Pressable
          onPress={() => onPick('media')}
          style={({ pressed }) => [styles.add, { borderColor: c.border }, pressed && { opacity: 0.6 }]}
          accessibilityRole="button"
          accessibilityLabel="Add photos and videos"
        >
          <Icon name="photo-library" size={22} color={c.primary} />
          <Text style={[styles.addText, { color: c.muted }]}>Media</Text>
        </Pressable>
        <Pressable
          onPress={() => onPick('files')}
          style={({ pressed }) => [styles.add, { borderColor: c.border }, pressed && { opacity: 0.6 }]}
          accessibilityRole="button"
          accessibilityLabel="Add files"
        >
          <Icon name="add" size={24} color={c.primary} />
          <Text style={[styles.addText, { color: c.muted }]}>Files</Text>
        </Pressable>
      </ScrollView>
    </View>
  );
}

function PickButton({ icon, label, onPress, primary }: { icon: string; label: string; onPress: () => void; primary?: boolean }) {
  const c = useShareColors();
  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [
        styles.pick,
        primary ? { backgroundColor: c.primary } : { backgroundColor: c.background, borderWidth: 1, borderColor: c.border },
        pressed && { opacity: 0.8 },
      ]}
      accessibilityRole="button"
      accessibilityLabel={`Choose ${label.replace('&', 'and').toLowerCase()}`}
    >
      <Icon name={icon} size={18} color={primary ? c.onPrimary : c.text} />
      <Text style={[styles.pickText, { color: primary ? c.onPrimary : c.text }]}>{label}</Text>
    </Pressable>
  );
}

function FileThumb({ file, onRemove }: { file: ShareFile; onRemove: () => void }) {
  const c = useShareColors();
  const kind = fileKind(file.mime, file.name);
  const [thumb, setThumb] = useState<string | null>(kind === 'image' ? file.uri : null);
  useEffect(() => {
    if (kind !== 'video') return;
    let alive = true;
    shareNative.thumbnail(file.uri, 192).then((uri) => alive && setThumb(uri)).catch(() => {});
    return () => {
      alive = false;
    };
  }, [file.uri, kind]);
  return (
    <View style={styles.thumbBox}>
      <View style={[styles.thumb, { backgroundColor: c.tint }]}>
        {thumb ? (
          <Image source={{ uri: thumb }} style={styles.thumbImage} onError={() => setThumb(null)} />
        ) : (
          <Icon name={iconForFile(file.mime, file.name)} size={28} color={c.primary} />
        )}
        {kind === 'video' ? (
          <View style={styles.play}>
            <Icon name="play-arrow" size={16} color="#fff" />
          </View>
        ) : null}
        <Pressable
          onPress={onRemove}
          style={styles.remove}
          hitSlop={8}
          accessibilityRole="button"
          accessibilityLabel={`Remove ${file.name}`}
        >
          <Icon name="close" size={13} color="#fff" />
        </Pressable>
      </View>
      <Text style={[styles.thumbName, { color: c.text }]} numberOfLines={1}>
        {file.name}
      </Text>
      <Text style={[styles.thumbSize, { color: c.muted }]}>{formatBytes(file.size)}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  empty: { borderWidth: 1, borderStyle: 'dashed', borderRadius: 20, padding: 18, alignItems: 'center' },
  emptyIcon: { width: 52, height: 52, borderRadius: 26, alignItems: 'center', justifyContent: 'center', marginBottom: 10 },
  emptyTitle: { fontSize: 17, fontWeight: '700' },
  emptyText: { fontSize: 13.5, lineHeight: 19, textAlign: 'center', marginTop: 4, marginBottom: 14, maxWidth: 300 },
  pickRow: { flexDirection: 'row', gap: 10 },
  pick: { flexDirection: 'row', alignItems: 'center', gap: 8, borderRadius: 999, paddingHorizontal: 16, minHeight: 44 },
  pickText: { fontSize: 14.5, fontWeight: '700' },
  tray: { borderWidth: 1, borderRadius: 20, paddingVertical: 12 },
  trayHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 14, marginBottom: 10 },
  trayTitle: { fontSize: 15, fontWeight: '700' },
  clear: { fontSize: 14, fontWeight: '700' },
  strip: { paddingHorizontal: 14, gap: 10 },
  thumbBox: { width: 76 },
  thumb: { width: 76, height: 76, borderRadius: 14, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  thumbImage: { width: '100%', height: '100%' },
  play: {
    position: 'absolute',
    left: 6,
    bottom: 6,
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: 'rgba(0,0,0,0.55)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  remove: {
    position: 'absolute',
    right: 5,
    top: 5,
    width: 20,
    height: 20,
    borderRadius: 10,
    backgroundColor: 'rgba(0,0,0,0.6)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  thumbName: { fontSize: 11.5, fontWeight: '600', marginTop: 5 },
  thumbSize: { fontSize: 10.5 },
  add: { width: 64, height: 76, borderRadius: 14, borderWidth: 1, borderStyle: 'dashed', alignItems: 'center', justifyContent: 'center', gap: 2 },
  addText: { fontSize: 11, fontWeight: '600' },
});
