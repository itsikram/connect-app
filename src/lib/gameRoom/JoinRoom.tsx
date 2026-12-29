import React, { useCallback, useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useNavigation, useRoute } from '@react-navigation/native';
import { useSocket } from '../../contexts/SocketContext';
import KeyboardSafeView from '../../components/KeyboardSafeView';
import type { SheetContent } from '../chess/ChessSheet';
import { ChessIcon } from '../chess/icons';
import { C } from '../chess/theme';
import { GAMES, type GameId } from '../games';
import { RoomEntry } from './RoomEntry';

/**
 * "Join with room ID" of a game's menu: `content` goes into the menu's one
 * dialog. A link or the app's search opens it with the route's `room`
 * ("" or the ID).
 */
export const useJoinRoom = ({ game, onOpenGame }: { game: GameId; onOpenGame: (gameId: string) => void }) => {
  const navigation = useNavigation<any>();
  const route = useRoute<any>();
  const { emit, isConnected } = useSocket();
  const given: unknown = route?.params?.room;
  const [code, setCode] = useState<string | null>(null); // open with this ID filled in
  useEffect(() => {
    if (typeof given !== 'string') return;
    setCode(given);
    navigation.setParams?.({ room: undefined });
  }, [given, navigation]);

  const open = useCallback(() => setCode(''), []);
  const close = useCallback(() => setCode(null), []);
  const onEntered = (entered: GameId, gameId: string) => {
    close();
    if (entered === game) onOpenGame(gameId);
    else if (GAMES[entered]) navigation.push(GAMES[entered].screen, { gameId });
  };
  const content: SheetContent | null =
    code === null
      ? null
      : {
          id: 'join-room',
          title: 'Join with room ID',
          text: 'Ask the host for the ID on their screen.',
          onClose: close,
          body: <RoomEntry key={code} emit={emit} connected={isConnected} code={code} onEntered={onEntered} onCancel={close} />,
        };
  return { open, close, content };
};

/** The way in, on a game's menu. */
export const JoinRoomRow: React.FC<{ onPress: () => void; game: GameId }> = ({ onPress, game }) => (
  <Pressable
    onPress={onPress}
    accessibilityRole="button"
    accessibilityLabel="Join with room ID. Type the ID a friend gave you"
    testID={`${game}-join-room`}
    style={({ pressed }) => [styles.row, pressed && { opacity: 0.8 }]}
  >
    <ChessIcon name="key" size={22} color={C.accent} />
    <View style={styles.words}>
      <Text style={styles.title}>Join with room ID</Text>
      <Text style={styles.text}>Type the ID a friend gave you</Text>
    </View>
  </Pressable>
);

/** Instead of a game that was opened by its link: the host set a password. */
export const LockedRoom: React.FC<{ game: GameId; gameId: string; onEntered: () => void; onBack: () => void }> = ({ game, gameId, onEntered, onBack }) => {
  const { emit, isConnected } = useSocket();
  return (
    <KeyboardSafeView nested extraOffset={56}>
      <View style={styles.page} testID={`${game}-room-password`}>
        <View style={styles.card}>
          <ChessIcon name="lock" size={34} color={C.accent} />
          <Text style={styles.heading} accessibilityRole="header">
            This room has a password
          </Text>
          <Text style={styles.note}>Ask the host for it to join the game.</Text>
          <RoomEntry emit={emit} connected={isConnected} target={{ game, gameId }} onEntered={onEntered} onCancel={onBack} cancelLabel="Back" />
        </View>
      </View>
    </KeyboardSafeView>
  );
};

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 13,
    minHeight: 56,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: 'rgba(18, 200, 234, 0.45)',
    backgroundColor: 'rgba(18, 200, 234, 0.08)',
  },
  words: { flex: 1, minWidth: 0 },
  title: { color: C.text, fontSize: 15.5, fontWeight: '800' },
  text: { color: C.muted, fontSize: 12.5, marginTop: 1 },
  page: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 18 },
  card: { width: '100%', maxWidth: 380, alignItems: 'center', padding: 20, borderRadius: 24, borderWidth: 1, borderColor: C.line2, backgroundColor: C.raised },
  heading: { color: C.text, fontSize: 20, fontWeight: '800', textAlign: 'center', marginTop: 12 },
  note: { color: C.muted, fontSize: 14.5, textAlign: 'center', marginTop: 6, marginBottom: 16 },
});
