import React, { useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import api from '../api';
import { requestPhotoPermission } from '../photoPermission';
import { compatibleImagePickerOptions, normalizeImageAsset } from '../../utils/imageUpload';
import { useConnectSearch } from '../ludo/useConnectSearch';
import type { SheetContent } from './ChessSheet';
import { Field, LevelPicker, PeoplePicker } from './pickers';
import { C, shortName } from './theme';
import { Avatar, Btn } from './ui';
import type { ChessLevel, ChessPlayer, GameName } from './types';

/** Name, photo and level of a seat this player looks after: the computer, or the second player here. */
export const useSeatEditor = ({
  player,
  me,
  busy,
  onSave,
  onClose,
  game = 'chess',
  levelTexts,
}: {
  player: ChessPlayer | null;
  me: string;
  busy: boolean;
  onSave: (seat: Record<string, any>) => void;
  onClose: () => void;
  game?: GameName;
  levelTexts?: Record<ChessLevel, string>;
}): SheetContent | null => {
  const [name, setName] = useState('');
  const [avatar, setAvatar] = useState('');
  const [level, setLevel] = useState<ChessLevel>('medium');
  const [problem, setProblem] = useState('');
  const [uploading, setUploading] = useState(false);
  const local = player?.kind === 'local';
  const search = useConnectSearch(me, Boolean(local));
  const seat = player?.seat ?? -1;

  useEffect(() => {
    if (!player) return;
    setName(shortName(player));
    setAvatar(player.avatar || '');
    setLevel(player.level || 'medium');
    setProblem('');
    // Only when the editor opens: the game goes on behind it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [seat]);

  if (!player) return null;

  // The game is saved on the server, so a photo needs an address of its own.
  const pickPhoto = async () => {
    setProblem('');
    const permission = await requestPhotoPermission();
    if (permission.status !== 'granted') return;
    const picked = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ImagePicker.MediaTypeOptions.Images,
      ...compatibleImagePickerOptions,
      allowsEditing: true,
      aspect: [1, 1],
      quality: 0.7,
    });
    if (picked.canceled || !picked.assets?.[0]?.uri) return;
    setUploading(true);
    try {
      const asset = normalizeImageAsset(picked.assets[0]);
      const form = new FormData();
      form.append('image', { uri: asset.uri, name: asset.fileName, type: asset.mimeType } as any);
      const result = await api.post('/upload/', form);
      const url = result.data?.secure_url || result.data?.url;
      if (!url) throw new Error('no address');
      setAvatar(url);
    } catch {
      setProblem("The photo couldn't be uploaded. Check your connection and try again.");
    } finally {
      setUploading(false);
    }
  };

  return {
    id: 'seat-editor',
    kind: 'sheet',
    title: local ? 'Second player' : 'Computer',
    onClose,
    body: (
      <>
        <View style={styles.row}>
          <Avatar player={{ ...player, name, avatar }} size={68} />
          <View style={styles.fields}>
            <Field value={name} onChangeText={setName} placeholder="Name" accessibilityLabel="Player name" testID={`${game}-seat-name`} />
            <View style={styles.photo}>
              <Btn small label="Choose photo" onPress={pickPhoto} busy={uploading} />
              {Boolean(avatar) && <Btn small tone="quiet" label="Remove" onPress={() => setAvatar('')} />}
            </View>
          </View>
        </View>
        {Boolean(problem) && <Text style={styles.problem}>{problem}</Text>}
        {local ? (
          <PeoplePicker
            search={search}
            action="Use"
            game={game}
            onPick={(person) => {
              if (!person) return;
              setName(person.fullName || '');
              setAvatar(person.profilePic || '');
            }}
          />
        ) : (
          <LevelPicker level={level} onChange={setLevel} game={game} texts={levelTexts} />
        )}
      </>
    ),
    actions: (
      <Btn
        tone="main"
        label="Save"
        testID={`${game}-seat-save`}
        busy={busy}
        disabled={uploading}
        onPress={() => {
          const typed = name.trim();
          onSave({
            // Only a new name: the computer's own follows its level.
            ...(typed && typed !== shortName(player) ? { name: typed } : {}),
            avatar: avatar || null,
            ...(local ? {} : { level }),
          });
        }}
      />
    ),
  };
};

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  fields: { flex: 1, minWidth: 0, gap: 8 },
  photo: { flexDirection: 'row', gap: 6 },
  problem: { color: '#FFC9CD', fontSize: 13.5 },
});
