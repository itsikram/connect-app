import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import Icon from 'react-native-vector-icons/MaterialIcons';
import * as Clipboard from 'expo-clipboard';
import Modal from './SystemBarsModal';
import { useTheme } from '../contexts/ThemeContext';
import { useToast } from '../contexts/ToastContext';
import {
  FacebookPageVideo,
  captionTitle,
  fetchFacebookVideoInfo,
  isFacebookMediaUrl,
} from '../lib/fbDownload';
import { startBackgroundFacebookDownload } from '../lib/ytDownloadManager';
import { QUEUED_MESSAGE } from '../lib/downloadQueue';

const FB_BLUE = '#1877F2';
const MAX_CAPTION = 5000;

type Props = {
  visible: boolean;
  onClose: () => void;
  /** null while the page is still being read. */
  video: FacebookPageVideo | null;
  /** Message when the page had no usable video. */
  error?: string | null;
};

/**
 * Bottom sheet for the Facebook screen: shows the on-screen video's caption in
 * an editable field and downloads it to the phone and/or posts it to Watch
 * with that caption. The download runs in the background job manager.
 */
export function FacebookDownloadSheet({ visible, onClose, video, error }: Props) {
  const { colors, isDarkMode } = useTheme();
  const { showError, showInfo, showSuccess } = useToast();
  const [caption, setCaption] = useState('');
  const [originalCaption, setOriginalCaption] = useState('');
  const [thumbnail, setThumbnail] = useState('');
  const [saveToDevice, setSaveToDevice] = useState(true);
  const [postAsWatch, setPostAsWatch] = useState(true);
  const [loadingCaption, setLoadingCaption] = useState(false);
  const videoKey = video ? video.videoId || video.pageUrl || video.videoUrl : '';
  const lastKey = useRef('');

  // New video: start from its caption; ask the server when the page had none.
  useEffect(() => {
    if (!visible || !video || lastKey.current === videoKey) return;
    lastKey.current = videoKey;
    setCaption(video.caption || '');
    setOriginalCaption(video.caption || '');
    setThumbnail(video.thumbnail || '');
    if (video.caption || !video.pageUrl) return;
    let cancelled = false;
    setLoadingCaption(true);
    fetchFacebookVideoInfo(video.pageUrl)
      .then(info => {
        if (cancelled) return;
        if (info.caption) {
          setCaption(prev => prev || info.caption || '');
          setOriginalCaption(info.caption);
        }
        if (info.thumbnail) setThumbnail(prev => prev || info.thumbnail || '');
      })
      .catch(() => {})
      .finally(() => !cancelled && setLoadingCaption(false));
    return () => {
      cancelled = true;
    };
  }, [visible, video, videoKey]);

  useEffect(() => {
    if (!visible) lastKey.current = '';
  }, [visible]);

  const hasDirect = !!video && isFacebookMediaUrl(video.videoUrl);
  const canDownload = !!video && (!!video.pageUrl || hasDirect) && (saveToDevice || postAsWatch);

  const styles = useMemo(
    () =>
      StyleSheet.create({
        overlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.55)', justifyContent: 'flex-end' },
        sheet: {
          backgroundColor: colors.surface.primary,
          borderTopLeftRadius: 16,
          borderTopRightRadius: 16,
          paddingHorizontal: 20,
          paddingTop: 12,
          paddingBottom: 24,
          maxHeight: '92%',
        },
        handle: {
          alignSelf: 'center',
          width: 40,
          height: 4,
          borderRadius: 2,
          backgroundColor: colors.border.primary,
          marginBottom: 12,
        },
        titleRow: { flexDirection: 'row', alignItems: 'center', marginBottom: 12 },
        title: { color: colors.text.primary, fontSize: 18, fontWeight: '700', marginLeft: 8, flex: 1 },
        videoRow: { flexDirection: 'row', alignItems: 'center', marginBottom: 14 },
        thumb: {
          width: 64,
          height: 96,
          borderRadius: 8,
          backgroundColor: colors.border.primary,
          alignItems: 'center',
          justifyContent: 'center',
        },
        meta: { flex: 1, marginLeft: 12 },
        author: { color: colors.text.primary, fontSize: 15, fontWeight: '600' },
        sub: { color: colors.text.secondary, fontSize: 12, marginTop: 4 },
        labelRow: { flexDirection: 'row', alignItems: 'center', marginBottom: 6 },
        label: {
          color: colors.text.secondary,
          fontSize: 12,
          fontWeight: '600',
          textTransform: 'uppercase',
          flex: 1,
        },
        smallBtn: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 8, paddingVertical: 4 },
        smallBtnText: { color: FB_BLUE, fontSize: 13, fontWeight: '600', marginLeft: 3 },
        input: {
          minHeight: 110,
          maxHeight: 220,
          borderWidth: 1,
          borderColor: colors.border.primary,
          borderRadius: 10,
          paddingHorizontal: 12,
          paddingTop: 10,
          paddingBottom: 10,
          color: colors.text.primary,
          backgroundColor: isDarkMode ? colors.surface.secondary : colors.background.secondary,
          fontSize: 15,
          textAlignVertical: 'top',
        },
        count: { color: colors.text.secondary, fontSize: 11, alignSelf: 'flex-end', marginTop: 4 },
        checkRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 8 },
        checkLabel: { color: colors.text.primary, fontSize: 15, marginLeft: 10, flex: 1 },
        hint: { color: colors.text.secondary, fontSize: 12, marginLeft: 34, marginTop: -4, marginBottom: 4 },
        note: {
          flexDirection: 'row',
          alignItems: 'flex-start',
          borderRadius: 10,
          padding: 10,
          marginTop: 8,
          backgroundColor: isDarkMode ? 'rgba(24,119,242,0.15)' : 'rgba(24,119,242,0.08)',
        },
        noteText: { color: colors.text.secondary, fontSize: 12, marginLeft: 8, flex: 1 },
        actions: { flexDirection: 'row', marginTop: 16 },
        btn: { flex: 1, borderRadius: 10, paddingVertical: 13, alignItems: 'center', justifyContent: 'center' },
        cancel: {
          backgroundColor: isDarkMode ? colors.surface.secondary : colors.background.secondary,
          marginRight: 8,
        },
        confirm: { backgroundColor: FB_BLUE, marginLeft: 8, flexDirection: 'row' },
        cancelText: { color: colors.text.primary, fontWeight: '700' },
        confirmText: { color: '#fff', fontWeight: '700', marginLeft: 6 },
        center: { alignItems: 'center', paddingVertical: 36 },
        centerText: { color: colors.text.secondary, marginTop: 12, textAlign: 'center' },
      }),
    [colors, isDarkMode],
  );

  const download = () => {
    if (!video) return;
    const text = caption.trim();
    try {
      const job = startBackgroundFacebookDownload({
        pageUrl: video.pageUrl,
        videoUrl: video.videoUrl,
        videoId: video.videoId,
        caption: text,
        title: captionTitle(text, video.author ? `${video.author} video` : 'Facebook video'),
        thumbnail,
        saveToDevice,
        postAsWatch,
      });
      onClose();
      showInfo(
        job.status === 'waiting'
          ? QUEUED_MESSAGE
          : postAsWatch && saveToDevice
          ? 'Downloading and posting to Watch…'
          : postAsWatch
          ? 'Posting to Watch in the background…'
          : 'Download started in the background',
      );
    } catch (e: any) {
      showError(e?.message || 'Could not start the download');
    }
  };

  const copyCaption = () => {
    Clipboard.setStringAsync(caption)
      .then(() => showSuccess('Caption copied'))
      .catch(() => showError('Could not copy the caption'));
  };

  const check = (on: boolean) => (
    <Icon name={on ? 'check-box' : 'check-box-outline-blank'} size={24} color={on ? FB_BLUE : colors.text.secondary} />
  );

  let content: React.ReactNode;
  if (error) {
    content = (
      <View style={styles.center}>
        <Icon name="videocam-off" size={40} color={colors.text.secondary} />
        <Text style={styles.centerText}>{error}</Text>
      </View>
    );
  } else if (!video) {
    content = (
      <View style={styles.center}>
        <ActivityIndicator color={FB_BLUE} />
        <Text style={styles.centerText}>Finding the video on this page…</Text>
      </View>
    );
  } else {
    content = (
      <ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
        <View style={styles.videoRow}>
          <View style={styles.thumb}>
            {thumbnail ? (
              <Image source={{ uri: thumbnail }} style={[styles.thumb, { position: 'absolute' }]} />
            ) : (
              <Icon name="smart-display" size={28} color={colors.text.secondary} />
            )}
          </View>
          <View style={styles.meta}>
            <Text style={styles.author} numberOfLines={1}>
              {video.author || 'Facebook'}
            </Text>
            <Text style={styles.sub} numberOfLines={1}>
              {/\/reels?\//.test(video.pageUrl) ? 'Reel' : 'Video'}
              {video.videoId ? ` · ${video.videoId}` : ''}
            </Text>
            <Text style={styles.sub} numberOfLines={1}>
              {hasDirect ? 'HD with sound, ready to save' : 'Will be fetched by Connect'}
            </Text>
          </View>
        </View>

        <View style={styles.labelRow}>
          <Text style={styles.label}>Caption</Text>
          {loadingCaption ? <ActivityIndicator size="small" color={FB_BLUE} /> : null}
          {caption !== originalCaption && originalCaption ? (
            <TouchableOpacity style={styles.smallBtn} onPress={() => setCaption(originalCaption)}>
              <Icon name="restore" size={16} color={FB_BLUE} />
              <Text style={styles.smallBtnText}>Original</Text>
            </TouchableOpacity>
          ) : null}
          {caption ? (
            <TouchableOpacity style={styles.smallBtn} onPress={copyCaption}>
              <Icon name="content-copy" size={15} color={FB_BLUE} />
              <Text style={styles.smallBtnText}>Copy</Text>
            </TouchableOpacity>
          ) : null}
        </View>
        <TextInput
          style={styles.input}
          value={caption}
          onChangeText={t => setCaption(t.slice(0, MAX_CAPTION))}
          placeholder={loadingCaption ? 'Getting the caption…' : 'Write a caption'}
          placeholderTextColor={colors.text.secondary}
          multiline
          scrollEnabled
          maxLength={MAX_CAPTION}
        />
        <Text style={styles.count}>
          {caption.length}/{MAX_CAPTION}
        </Text>

        <TouchableOpacity style={styles.checkRow} onPress={() => setSaveToDevice(v => !v)}>
          {check(saveToDevice)}
          <Text style={styles.checkLabel}>Save to phone</Text>
        </TouchableOpacity>
        <Text style={styles.hint}>
          {Platform.OS === 'ios' ? 'Saved to Photos (Connect album).' : 'Saved to Gallery (Connect album) and My downloads.'}
        </Text>

        <TouchableOpacity style={styles.checkRow} onPress={() => setPostAsWatch(v => !v)}>
          {check(postAsWatch)}
          <Text style={styles.checkLabel}>Post to Watch with this caption</Text>
        </TouchableOpacity>
        <Text style={styles.hint}>Shared on your Connect Watch for everyone to see.</Text>

        {!hasDirect ? (
          <View style={styles.note}>
            <Icon name="info-outline" size={16} color={FB_BLUE} />
            <Text style={styles.noteText}>
              Facebook didn't expose this video's file here, so Connect will fetch it from the link. That works for public
              videos; for a private one, open it full screen (tap the video) and try again.
            </Text>
          </View>
        ) : null}
      </ScrollView>
    );
  }

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <View style={styles.overlay}>
          <TouchableOpacity style={{ flex: 1 }} activeOpacity={1} onPress={onClose} />
          <View style={styles.sheet}>
            <View style={styles.handle} />
            <View style={styles.titleRow}>
              <Icon name="facebook" size={24} color={FB_BLUE} />
              <Text style={styles.title}>Download video</Text>
            </View>
            {content}
            <View style={styles.actions}>
              <TouchableOpacity style={[styles.btn, styles.cancel]} onPress={onClose}>
                <Text style={styles.cancelText}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.btn, styles.confirm, !canDownload && { opacity: 0.5 }]}
                disabled={!canDownload}
                onPress={download}
              >
                <Icon name={postAsWatch && !saveToDevice ? 'publish' : 'download'} size={18} color="#fff" />
                <Text style={styles.confirmText}>
                  {postAsWatch && !saveToDevice ? 'Post' : postAsWatch ? 'Download & post' : 'Download'}
                </Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}
