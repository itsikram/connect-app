import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View, useWindowDimensions } from 'react-native';
import { bubbleCardMaxWidth } from '../lib/chatBubbleWidth';
import { GAMES, gameTitle, type GameId } from '../lib/games';
import { MaterialIcons } from './icons/ConnectIcon';

/** An invitation to a game, in the chat of the two. */
const GameInviteCard: React.FC<{
  game: GameId;
  isMine: boolean;
  textColor: string;
  metaColor: string;
  accentColor: string;
  onOpen: () => void;
}> = ({ game, isMine, textColor, metaColor, accentColor, onOpen }) => {
  const { width } = useWindowDimensions();
  const label = isMine ? 'Open' : 'Join';
  return (
    <View style={[styles.card, { maxWidth: bubbleCardMaxWidth(width) }]} testID="game-invite">
      <View style={[styles.icon, { backgroundColor: isMine ? 'rgba(255,255,255,0.2)' : `${accentColor}26` }]}>
        <MaterialIcons name={GAMES[game].icon as any} size={24} color={isMine ? textColor : accentColor} />
      </View>
      <View style={styles.words}>
        <Text style={[styles.name, { color: textColor }]} numberOfLines={1}>
          {gameTitle(game)}
        </Text>
        <Text style={[styles.note, { color: metaColor }]} numberOfLines={2}>
          {isMine ? 'You sent an invitation' : 'Invited you to play'}
        </Text>
      </View>
      <TouchableOpacity
        onPress={onOpen}
        accessibilityRole="button"
        accessibilityLabel={`${label} ${gameTitle(game)}`}
        testID="game-invite-open"
        style={[styles.button, { backgroundColor: isMine ? 'rgba(255,255,255,0.92)' : accentColor }]}
      >
        <Text style={styles.buttonText}>{label}</Text>
      </TouchableOpacity>
    </View>
  );
};

const styles = StyleSheet.create({
  card: { flexDirection: 'row', alignItems: 'center', gap: 10, minWidth: 220, paddingVertical: 4 },
  icon: { width: 42, height: 42, borderRadius: 13, alignItems: 'center', justifyContent: 'center' },
  words: { flex: 1, minWidth: 0 },
  name: { fontSize: 15.5, fontWeight: '800' },
  note: { fontSize: 12, marginTop: 1 },
  button: { minHeight: 40, minWidth: 62, paddingHorizontal: 14, borderRadius: 13, alignItems: 'center', justifyContent: 'center' },
  // Dark on both backgrounds: every chat colour is a light shade.
  buttonText: { color: '#04212B', fontSize: 14.5, fontWeight: '800' },
});

export default GameInviteCard;
