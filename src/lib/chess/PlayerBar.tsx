import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { ChessIcon } from './icons';
import { PieceArt } from './PieceArt';
import { C, LEVEL_NAMES, shortName } from './theme';
import { Avatar, Dots } from './ui';
import type { ChessPlayer, PieceType } from './types';

interface Props {
  player?: ChessPlayer;
  status: string;
  active: boolean;
  thinking: boolean;
  tray?: { taken: PieceType[]; lead: number };
  score: number | null;
  onEdit?: () => void;
  reduceMotion?: boolean;
  /** Lower, so the board of a short screen gets the room. */
  slim?: boolean;
}

/** One player: who, whose turn, what they captured, and the score so far. */
export const PlayerBar: React.FC<Props> = ({ player, status, active, thinking, tray, score, onEdit, reduceMotion, slim }) => {
  if (!player) return <View style={[styles.bar, slim && styles.slim]} />;
  const other = player.color === 'w' ? 'b' : 'w';
  const taken = tray?.taken || [];
  // Many captured pieces stand closer together, so they stay on one line.
  const step = taken.length > 9 ? 7 : 10;
  return (
    <View style={[styles.bar, slim && styles.slim, active && styles.active, player.isOffline && { opacity: 0.72 }]} testID={`chess-player-${player.color}`}>
      <Pressable
        style={styles.who}
        onPress={onEdit}
        disabled={!onEdit}
        accessibilityRole={onEdit ? 'button' : undefined}
        accessibilityLabel={onEdit ? `Edit ${shortName(player)}` : undefined}
        testID={onEdit ? `chess-edit-${player.color}` : undefined}
      >
        <View>
          <Avatar player={player} size={slim ? 34 : 42} />
          <View style={[styles.side, { backgroundColor: player.color === 'w' ? '#F6F2E8' : '#2C3848' }]} />
        </View>
        <View style={styles.words}>
          <View style={styles.nameRow}>
            <Text style={styles.name} numberOfLines={1}>
              {shortName(player)}
            </Text>
            {player.kind === 'bot' && (
              <View style={styles.tag}>
                <Text style={styles.tagText}>{LEVEL_NAMES[player.level || 'medium']}</Text>
              </View>
            )}
            {onEdit && <ChessIcon name="edit" size={13} color={C.muted} />}
          </View>
          <View style={[styles.statusRow, slim && { marginTop: 0 }]}>
            <Text style={[styles.status, active && { color: C.accent2 }]} numberOfLines={1}>
              {status}
            </Text>
            {thinking && <Dots still={reduceMotion} />}
          </View>
        </View>
      </Pressable>
      {(taken.length > 0 || (tray?.lead || 0) > 0) && (
        <View style={[styles.tray, other === 'b' && styles.trayLight]} accessible accessibilityLabel={`${taken.length} pieces captured`}>
          {taken.map((type, index) => (
            <View key={`${type}-${index}`} style={{ width: index === taken.length - 1 ? 19 : taken[index + 1] !== type ? step + 4 : step }}>
              <PieceArt type={type} color={other} size={19} />
            </View>
          ))}
          {(tray?.lead || 0) > 0 && <Text style={[styles.lead, other === 'b' && { color: '#24435A' }]}>+{tray?.lead}</Text>}
        </View>
      )}
      {score != null && (
        <View style={styles.score} accessible accessibilityLabel={`${score} games won`}>
          <Text style={styles.scoreText}>{score}</Text>
        </View>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  bar: {
    alignSelf: 'stretch',
    minHeight: 58,
    paddingVertical: 7,
    paddingHorizontal: 8,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: 'transparent',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  slim: { minHeight: 46, paddingVertical: 3, borderRadius: 15 },
  active: { borderColor: 'rgba(18, 200, 234, 0.42)', backgroundColor: 'rgba(18, 200, 234, 0.12)' },
  who: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 11 },
  side: { position: 'absolute', right: -4, bottom: -4, width: 15, height: 15, borderRadius: 8, borderWidth: 2, borderColor: '#0A111C' },
  words: { flex: 1, minWidth: 0 },
  nameRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  name: { flexShrink: 1, color: C.text, fontSize: 15.5, fontWeight: '800' },
  tag: { paddingHorizontal: 7, paddingVertical: 2, borderRadius: 7, backgroundColor: 'rgba(18, 200, 234, 0.16)' },
  tagText: { color: C.accent2, fontSize: 10.5, fontWeight: '800' },
  statusRow: { flexDirection: 'row', alignItems: 'center', marginTop: 2 },
  status: { color: C.muted, fontSize: 12.5, fontWeight: '600' },
  tray: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 5, paddingVertical: 3, borderRadius: 9 },
  // Dark pieces need something light to stand on.
  trayLight: { backgroundColor: 'rgba(190, 214, 230, 0.86)' },
  lead: { marginLeft: 5, color: C.muted, fontSize: 12, fontWeight: '800' },
  score: { minWidth: 32, height: 32, paddingHorizontal: 8, borderRadius: 10, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255, 255, 255, 0.08)' },
  scoreText: { color: C.text, fontSize: 14, fontWeight: '800' },
});
