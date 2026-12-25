import React, { useCallback, useMemo, useState } from 'react';
import {
  Alert,
  FlatList,
  SafeAreaView,
  StatusBar,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { useSelector } from 'react-redux';
import { File, Paths } from 'expo-file-system';
import { useVideoPlayer, VideoView } from 'expo-video';
import Icon from 'react-native-vector-icons/MaterialIcons';
import type { RootState } from '../store';
import { useTabBarScroll } from '../contexts/HeaderVisibilityContext';
import { useTheme } from '../contexts/ThemeContext';
import { useModernToast } from '../contexts/ModernToastContext';
import ScreenHeader from '../components/ScreenHeader';
import ProfileImage from '../components/ProfileImage';
import ShareSendSheet from '../components/share/ShareSendSheet';
import { enqueueDownload } from '../lib/downloadQueue';
import { saveToDeviceGallery } from '../lib/downloads';
import { formatRecordingTime } from '../hooks/useCallRecording';
import {
  deleteRecording,
  listRecordings,
  recordingFile,
  recordingFileName,
  recoverInterrupted,
  type CallRecordingMeta,
} from '../lib/callRecordingFiles';

/** The chat upload limit (server services/personalDrive.js). */
export const CHAT_FILE_LIMIT = 25 * 1024 * 1024;

export const formatBytes = (bytes: number) => {
  if (!bytes) return '0 KB';
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(bytes < 10 * 1024 * 1024 ? 1 : 0)} MB`;
};

const formatWhen = (at: number) => {
  const date = new Date(at || Date.now());
  const today = new Date();
  const sameDay = date.toDateString() === today.toDateString();
  const time = date.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  if (sameDay) return `Today, ${time}`;
  return `${date.toLocaleDateString([], { day: 'numeric', month: 'short', year: 'numeric' })}, ${time}`;
};

const mimeOf = (meta: CallRecordingMeta) => String(meta.mimeType || '').split(';')[0] || (meta.kind === 'video' ? 'video/webm' : 'audio/webm');

/** Plays one recording (video, or sound with the player's controls). */
const RecordingPlayer: React.FC<{ meta: CallRecordingMeta }> = ({ meta }) => {
  const uri = recordingFile(meta).uri;
  const player = useVideoPlayer({ uri }, created => {
    created.play();
  });
  return (
    <VideoView
      player={player}
      nativeControls
      contentFit="contain"
      style={meta.kind === 'video' ? styles.video : styles.audio}
      accessibilityLabel={`Playing the call with ${meta.peerName || 'Connect'}`}
    />
  );
};

/**
 * Menu → Call recordings (same as the website's /call-recordings): calls
 * this account recorded on this phone. Play, send to a chat, save to the
 * phone's gallery or delete. Nothing here is uploaded unless sent to a chat.
 */
const CallRecordingsScreen = () => {
  const tabBarScroll = useTabBarScroll();
  const { colors, isDarkMode } = useTheme();
  const { showToast } = useModernToast();
  const myId = useSelector((state: RootState) => String((state.profile as any)?._id || ''));
  const [items, setItems] = useState<CallRecordingMeta[]>([]);
  const [openId, setOpenId] = useState<string | null>(null);
  const [sending, setSending] = useState<CallRecordingMeta | null>(null);
  const [saving, setSaving] = useState<string | null>(null);

  const load = useCallback(() => {
    if (!myId) {
      setItems([]);
      return;
    }
    try {
      recoverInterrupted(myId);
    } catch {
      /* listed as it is */
    }
    setItems(listRecordings(myId));
  }, [myId]);

  // Runs when the screen opens and each time it is shown again.
  useFocusEffect(load);

  const card = { backgroundColor: colors.surface.secondary, borderColor: colors.border.primary };
  const muted = { color: colors.text.secondary };

  const send = (meta: CallRecordingMeta) => {
    if ((meta.bytes || 0) > CHAT_FILE_LIMIT) {
      showToast({
        type: 'warning',
        title: 'Too big for a chat',
        message: `Chats take files up to ${formatBytes(CHAT_FILE_LIMIT)}; this one is ${formatBytes(meta.bytes)}. Save it to the phone instead.`,
      });
      return;
    }
    setSending(meta);
  };

  const save = (meta: CallRecordingMeta) => {
    if (saving) return;
    setSaving(meta.id);
    const name = recordingFileName(meta);
    enqueueDownload(`call-recording-${meta.id}`, async () => {
      // A copy with a name people can read goes to the gallery.
      const copy = new File(Paths.cache, name);
      try {
        if (copy.exists) copy.delete();
        recordingFile(meta).copySync(copy);
        return await saveToDeviceGallery(copy.uri);
      } finally {
        try {
          if (copy.exists) copy.delete();
        } catch {
          /* cache is cleared anyway */
        }
      }
    })
      .then(saved => {
        showToast(
          saved
            ? { type: 'success', title: 'Saved to the phone', message: `${name} is in the phone's gallery (Connect album).` }
            : { type: 'error', title: "Couldn't save it", message: 'Allow Connect to save to the phone and try again.' },
        );
      })
      .catch(error => {
        showToast({ type: 'error', title: "Couldn't save it", message: String(error?.message || error) });
      })
      .finally(() => setSaving(null));
  };

  const remove = (meta: CallRecordingMeta) => {
    Alert.alert(
      'Delete this recording?',
      `The call with ${meta.peerName || 'Connect'} on ${formatWhen(meta.startedAt)} is deleted from this phone. This can't be undone.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: () => {
            if (openId === meta.id) setOpenId(null);
            deleteRecording(meta);
            load();
          },
        },
      ],
    );
  };

  const shareContent = useMemo(
    () =>
      sending
        ? {
            id: `call-recording-${sending.id}`,
            text: '',
            files: [
              {
                uri: recordingFile(sending).uri,
                name: recordingFileName(sending),
                mimeType: mimeOf(sending),
                size: sending.bytes || 0,
              },
            ],
          }
        : null,
    [sending],
  );

  const renderItem = ({ item }: { item: CallRecordingMeta }) => {
    const open = openId === item.id;
    return (
      <View style={[styles.card, card]}>
        <TouchableOpacity
          style={styles.row}
          onPress={() => setOpenId(open ? null : item.id)}
          accessibilityRole="button"
          accessibilityLabel={`${item.kind === 'video' ? 'Video call' : 'Call'} with ${item.peerName || 'Connect'}, ${formatWhen(item.startedAt)}, ${formatRecordingTime(item.durationMs)}. ${open ? 'Close the player' : 'Play'}`}
        >
          <ProfileImage uri={item.peerPic} pixelSize={88} style={styles.avatar} />
          <View style={styles.info}>
            <Text style={[styles.name, { color: colors.text.primary }]} numberOfLines={1}>
              {item.peerName || 'Connect'}
            </Text>
            <View style={styles.metaLine}>
              <Icon name={item.kind === 'video' ? 'videocam' : 'call'} size={14} color={colors.text.secondary} />
              <Text style={[styles.meta, muted]} numberOfLines={1}>
                {`${formatWhen(item.startedAt)} · ${formatRecordingTime(item.durationMs)} · ${formatBytes(item.bytes)}`}
              </Text>
            </View>
            {item.recovered ? <Text style={[styles.meta, muted]}>Ended early (the app was closed)</Text> : null}
          </View>
          <Icon name={open ? 'expand-less' : 'play-circle-outline'} size={28} color={colors.text.primary} />
        </TouchableOpacity>
        {open ? <RecordingPlayer meta={item} /> : null}
        <View style={styles.actions}>
          <TouchableOpacity style={styles.action} onPress={() => send(item)} accessibilityRole="button" accessibilityLabel="Send to a chat">
            <Icon name="send" size={18} color={colors.text.primary} />
            <Text style={[styles.actionText, { color: colors.text.primary }]}>Send</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={styles.action}
            onPress={() => save(item)}
            disabled={!!saving}
            accessibilityRole="button"
            accessibilityLabel="Save to the phone"
            accessibilityState={{ busy: saving === item.id }}
          >
            <Icon name="file-download" size={18} color={colors.text.primary} />
            <Text style={[styles.actionText, { color: colors.text.primary }]}>{saving === item.id ? 'Saving…' : 'Save to phone'}</Text>
          </TouchableOpacity>
          <TouchableOpacity style={styles.action} onPress={() => remove(item)} accessibilityRole="button" accessibilityLabel="Delete">
            <Icon name="delete-outline" size={18} color={colors.status.error} />
            <Text style={[styles.actionText, { color: colors.status.error }]}>Delete</Text>
          </TouchableOpacity>
        </View>
      </View>
    );
  };

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: colors.background.primary }]}>
      <StatusBar barStyle={isDarkMode ? 'light-content' : 'dark-content'} />
      <ScreenHeader title="Call recordings" />
      <FlatList
        {...tabBarScroll}
        data={items}
        keyExtractor={item => item.id}
        renderItem={renderItem}
        contentContainerStyle={styles.content}
        ListHeaderComponent={
          <Text style={[styles.intro, muted]}>
            Calls you recorded, kept on this phone only. In a call, tap Record: the other person is asked first.
          </Text>
        }
        ListEmptyComponent={
          <View style={styles.empty}>
            <Icon name="radio-button-checked" size={40} color={colors.text.secondary} />
            <Text style={[styles.emptyText, muted]}>No recordings yet.</Text>
          </View>
        }
      />
      {sending && shareContent ? (
        <ShareSendSheet
          share={shareContent}
          myId={myId}
          onBack={() => setSending(null)}
          onDone={() => setSending(null)}
        />
      ) : null}
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1 },
  content: { padding: 16, paddingBottom: 40, gap: 12 },
  intro: { fontSize: 14, lineHeight: 20, marginBottom: 4 },
  card: { borderRadius: 16, borderWidth: StyleSheet.hairlineWidth, overflow: 'hidden' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12 },
  avatar: { width: 44, height: 44, borderRadius: 22 },
  info: { flex: 1, minWidth: 0 },
  name: { fontSize: 16, fontWeight: '600' },
  metaLine: { flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 2 },
  meta: { fontSize: 13 },
  video: { width: '100%', aspectRatio: 9 / 16, maxHeight: 420, backgroundColor: '#000' },
  audio: { width: '100%', height: 72, backgroundColor: '#000' },
  actions: { flexDirection: 'row', justifyContent: 'space-around', paddingVertical: 6, paddingHorizontal: 8 },
  action: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 8, paddingHorizontal: 10 },
  actionText: { fontSize: 14, fontWeight: '600' },
  empty: { alignItems: 'center', gap: 10, paddingVertical: 48 },
  emptyText: { fontSize: 15 },
});

export default CallRecordingsScreen;
