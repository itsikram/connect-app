import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Image, Pressable, Text, TouchableOpacity, useWindowDimensions, View } from 'react-native';
import Icon from 'react-native-vector-icons/MaterialIcons';
import { bubbleCardMaxWidth } from '../lib/chatBubbleWidth';
import { driveChatFile, loadDriveChatFile, shareDriveChatFile } from '../lib/privateChatFiles';

type LocalFile = Awaited<ReturnType<typeof loadDriveChatFile>>;

/** A chat photo is this wide; its height follows the picture, within limits. */
export const DRIVE_PHOTO_WIDTH = 220;
const MIN_HEIGHT = 140;
const MAX_HEIGHT = 300;

type Props = {
  reference: string;
  color: string;
  /** Opens a loaded photo in the chat's photo viewer; without it, the share sheet. */
  onViewPhoto?: (uri: string) => void;
  /** Holding the attachment opens the message menu (Save, Reply…). */
  onLongPress?: (event: any) => void;
};

export default function DriveChatAttachment({ reference, color, onViewPhoto, onLongPress }: Props) {
  const photo = driveChatFile(reference)?.[2] === 'image';
  const { width: screenWidth } = useWindowDimensions();
  const [preview, setPreview] = useState<LocalFile | null>(null);
  const [height, setHeight] = useState(180);
  const [busy, setBusy] = useState(photo);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!photo) return;
    const controller = new AbortController();
    let file: LocalFile | undefined;
    loadDriveChatFile(reference, controller.signal).then(result => {
      if (controller.signal.aborted) return result.dispose();
      file = result;
      setPreview(result);
      Image.getSize(
        result.uri,
        (w, h) => {
          if (!controller.signal.aborted && w > 0 && h > 0) {
            setHeight(Math.round(Math.min(MAX_HEIGHT, Math.max(MIN_HEIGHT, (DRIVE_PHOTO_WIDTH * h) / w))));
          }
        },
        () => {},
      );
    }).catch(() => {
      if (!controller.signal.aborted) setFailed(true);
    }).finally(() => {
      if (!controller.signal.aborted) setBusy(false);
    });
    return () => {
      controller.abort();
      file?.dispose();
    };
  }, [photo, reference]);

  const open = async () => {
    if (photo && preview && onViewPhoto) {
      onViewPhoto(preview.uri);
      return;
    }
    setBusy(true);
    let file: LocalFile | undefined;
    try {
      file = preview || await loadDriveChatFile(reference);
      await shareDriveChatFile(file);
    } catch {
      Alert.alert('Drive attachment unavailable', 'Connect could not open this attachment.');
    } finally {
      if (file && file !== preview) setTimeout(file.dispose, 60000);
      setBusy(false);
    }
  };

  if (photo) {
    // Only the picture: the message card is exactly as wide as it.
    return (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={failed ? 'Drive photo unavailable' : 'View photo'}
        onPress={open}
        onLongPress={onLongPress}
        delayLongPress={250}
        disabled={busy || failed}
        style={{
          width: DRIVE_PHOTO_WIDTH,
          height: failed ? 96 : height,
          borderRadius: 18,
          overflow: 'hidden',
          backgroundColor: 'rgba(255,255,255,0.08)',
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        {preview && !failed ? (
          <Image source={{ uri: preview.uri }} style={{ width: '100%', height: '100%' }} resizeMode="cover" />
        ) : failed ? (
          <View style={{ alignItems: 'center', gap: 6 }}>
            <Icon name="broken-image" size={26} color={color} />
            <Text style={{ color, fontSize: 12 }}>Photo unavailable</Text>
          </View>
        ) : (
          <ActivityIndicator color={color} />
        )}
      </Pressable>
    );
  }

  return (
    <TouchableOpacity
      accessibilityRole="button"
      onPress={open}
      onLongPress={onLongPress}
      delayLongPress={250}
      disabled={busy}
      style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 4, minWidth: 160, maxWidth: bubbleCardMaxWidth(screenWidth) }}
    >
      <View
        style={{
          width: 36,
          height: 36,
          borderRadius: 10,
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: 'rgba(255,255,255,0.12)',
        }}
      >
        {busy ? <ActivityIndicator color={color} size="small" /> : <Icon name="insert-drive-file" size={20} color={color} />}
      </View>
      <Text style={{ color, fontSize: 14, fontWeight: '600', flexShrink: 1 }} numberOfLines={1}>
        {preview?.name || 'Open file'}
      </Text>
    </TouchableOpacity>
  );
}
