import React from 'react';
import { ActivityIndicator, Image, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import Icon from 'react-native-vector-icons/MaterialIcons';
import { useTheme } from '../../contexts/ThemeContext';
import { glassHairline, withAlpha } from '../../theme/glass';
import {
  describeFiles,
  fileKind,
  type ChoiceState,
  type FileKind,
  type ShareChoice,
} from '../../lib/shareRules';
import type { SharedContent, SharedFile, ShareProgress } from '../../lib/shareIntent';
import ShareSheetFrame from './ShareSheetFrame';
import { nearbySupported } from '../../lib/connectShare/native';

const CHOICES: Array<{ id: ShareChoice; title: string; icon: string }> = [
  { id: 'story', title: 'Story', icon: 'add-circle-outline' },
  { id: 'post', title: 'Post', icon: 'edit-note' },
  { id: 'watch', title: 'Watch', icon: 'smart-display' },
  { id: 'send', title: 'Send to someone', icon: 'send' },
  { id: 'nearby', title: 'Connect Share', icon: 'wifi-tethering' },
].filter(choice => choice.id !== 'nearby' || nearbySupported) as Array<{ id: ShareChoice; title: string; icon: string }>;

const KIND_ICON: Record<FileKind, string> = {
  photo: 'image',
  video: 'videocam',
  audio: 'audiotrack',
  file: 'insert-drive-file',
};

/** What was shared: its text, and a picture or icon for every file. */
export function SharePreview({
  share,
  onRemoveFile,
}: {
  share: SharedContent;
  onRemoveFile?: (file: SharedFile) => void;
}) {
  const { colors } = useTheme();
  const { files, text } = share;
  return (
    <View
      style={[styles.preview, { borderColor: glassHairline(colors), backgroundColor: colors.surface.secondary }]}
    >
      {files.length ? (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.files}>
          {files.map((file, index) => {
            const kind = fileKind(file);
            const picture = kind === 'photo' ? file.uri : file.preview;
            return (
              <View key={file.uri}>
                <View style={[styles.thumb, { backgroundColor: withAlpha(colors.primary, 0.12) }]}>
                  {picture ? (
                    <Image source={{ uri: picture }} style={StyleSheet.absoluteFill} resizeMode="cover" />
                  ) : (
                    <Icon name={KIND_ICON[kind]} size={28} color={colors.primary} />
                  )}
                  {picture && kind === 'video' ? <Icon name="play-circle-filled" size={26} color="#fff" /> : null}
                </View>
                {onRemoveFile && files.length > 1 ? (
                  <Pressable
                    style={styles.remove}
                    hitSlop={10}
                    onPress={() => onRemoveFile(file)}
                    accessibilityRole="button"
                    accessibilityLabel={`Leave out file ${index + 1}`}
                  >
                    <Icon name="close" size={14} color="#fff" />
                  </Pressable>
                ) : null}
              </View>
            );
          })}
        </ScrollView>
      ) : null}
      {files.length ? (
        <Text style={[styles.meta, { color: colors.text.secondary }]} numberOfLines={1}>
          {describeFiles(files)}
        </Text>
      ) : null}
      {text ? (
        <Text style={[styles.text, { color: colors.text.primary }]} numberOfLines={files.length ? 2 : 4}>
          {text}
        </Text>
      ) : null}
      {share.skipped ? (
        <Text style={[styles.meta, { color: colors.status.error }]}>
          {share.skipped === 1 ? 'One file could not be read.' : `${share.skipped} files could not be read.`}
        </Text>
      ) : null}
    </View>
  );
}

type Props = {
  onClose: () => void;
} & (
  | { share: null; progress: ShareProgress }
  | {
      share: SharedContent;
      choices: Record<ShareChoice, ChoiceState>;
      onChoose: (choice: ShareChoice) => void;
      onRemoveFile: (file: SharedFile) => void;
    }
);

export default function ShareMenu(props: Props) {
  const { colors } = useTheme();

  if ('progress' in props) {
    const { percent } = props.progress;
    return (
      <ShareSheetFrame title="Share to Connect" onClose={props.onClose}>
        <View style={styles.loading}>
          <ActivityIndicator size="large" color={colors.primary} />
          <Text style={[styles.loadingText, { color: colors.text.primary }]}>
            {percent >= 0 ? `Getting it ready… ${percent}%` : 'Getting it ready…'}
          </Text>
        </View>
      </ShareSheetFrame>
    );
  }

  const { share, choices, onChoose, onRemoveFile, onClose } = props;
  // Nothing could be read at all: say so instead of four dead choices.
  const empty = !share.text && !share.files.length;
  return (
    <ShareSheetFrame title="Share to Connect" onClose={onClose}>
      <ScrollView showsVerticalScrollIndicator={false}>
        {empty ? (
          <Text style={[styles.text, styles.loading, { color: colors.text.primary }]}>
            Connect could not read what was shared. Save it on this phone first, then share it again.
          </Text>
        ) : (
          <>
            <SharePreview share={share} onRemoveFile={onRemoveFile} />
            {CHOICES.map(({ id, title, icon }) => {
              const { enabled, note } = choices[id];
              return (
                <Pressable
                  key={id}
                  style={({ pressed }) => [
                    styles.choice,
                    pressed && { backgroundColor: withAlpha(colors.primary, 0.1) },
                  ]}
                  disabled={!enabled}
                  onPress={() => onChoose(id)}
                  accessibilityRole="button"
                  accessibilityLabel={`${title}. ${note}`}
                  accessibilityState={{ disabled: !enabled }}
                >
                  <View
                    style={[
                      styles.choiceIcon,
                      { backgroundColor: enabled ? withAlpha(colors.primary, 0.14) : colors.surface.secondary },
                    ]}
                  >
                    <Icon name={icon} size={24} color={enabled ? colors.primary : colors.text.secondary} />
                  </View>
                  <View style={styles.choiceText}>
                    <Text
                      style={[styles.choiceTitle, { color: enabled ? colors.text.primary : colors.text.secondary }]}
                    >
                      {title}
                    </Text>
                    <Text style={[styles.note, { color: colors.text.secondary }]}>{note}</Text>
                  </View>
                  {enabled ? <Icon name="chevron-right" size={24} color={colors.text.secondary} /> : null}
                </Pressable>
              );
            })}
          </>
        )}
      </ScrollView>
    </ShareSheetFrame>
  );
}

const styles = StyleSheet.create({
  preview: { borderWidth: StyleSheet.hairlineWidth, borderRadius: 14, padding: 12, gap: 8, marginBottom: 8 },
  files: { gap: 10, paddingTop: 6, paddingRight: 6 },
  thumb: {
    width: 64,
    height: 64,
    borderRadius: 10,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },
  remove: {
    position: 'absolute',
    top: -6,
    right: -6,
    width: 22,
    height: 22,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#000c',
  },
  meta: { fontSize: 13 },
  text: { fontSize: 15, lineHeight: 21 },
  loading: { alignItems: 'center', gap: 14, paddingVertical: 32 },
  loadingText: { fontSize: 15 },
  choice: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    minHeight: 64,
    paddingHorizontal: 6,
    borderRadius: 12,
  },
  choiceIcon: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  choiceText: { flex: 1, gap: 2 },
  choiceTitle: { fontSize: 16, fontWeight: '600' },
  note: { fontSize: 13 },
});
