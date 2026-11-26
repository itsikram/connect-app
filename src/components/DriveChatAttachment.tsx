import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Image, Text, TouchableOpacity, View } from 'react-native';
import { driveChatFile, loadDriveChatFile, shareDriveChatFile } from '../lib/privateChatFiles';

type LocalFile = Awaited<ReturnType<typeof loadDriveChatFile>>;

export default function DriveChatAttachment({ reference, color }: { reference: string; color: string }) {
  const photo = driveChatFile(reference)?.[2] === 'image';
  const [preview, setPreview] = useState<LocalFile | null>(null);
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

  if (failed) return <Text style={{ color }}>Drive photo unavailable</Text>;

  return (
    <View>
      {preview && (
        <Image source={{ uri: preview.uri }} style={{ width: 180, height: 130, borderRadius: 8 }} resizeMode="cover" />
      )}
      <TouchableOpacity accessibilityRole="button" onPress={open} disabled={busy} style={{ paddingVertical: 8 }}>
        {busy ? <ActivityIndicator color={color} /> : <Text style={{ color }}>{preview?.name || 'Open Drive attachment'}</Text>}
      </TouchableOpacity>
    </View>
  );
}
