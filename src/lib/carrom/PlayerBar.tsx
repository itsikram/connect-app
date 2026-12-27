import React, { useEffect, useRef } from 'react';
import { Animated, Easing, Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { ChessIcon } from '../chess/icons';
import { C, LEVEL_NAMES, shortName } from '../chess/theme';
import { Avatar, Dots } from '../chess/ui';
import { PIECES } from './art';
import { POINTS_TO_WIN } from './rules';
import type { CarromPlayer, CarromState, PieceKind } from './types';

const EACH = 9; // pieces of a colour

/** A place in the tray: empty, or with the piece that was pocketed. */
const Place: React.FC<{ kind: PieceKind; full: boolean; size: number; waiting?: boolean }> = ({ kind, full, size, waiting }) => {
  const look = PIECES[kind];
  return (
    <View
      style={{
        width: size,
        height: size,
        borderRadius: size / 2,
        borderWidth: 1.5,
        borderColor: full ? look.ring : waiting ? look.light : 'rgba(148, 180, 210, 0.34)',
        backgroundColor: full ? look.face : waiting ? 'rgba(217, 44, 58, 0.35)' : 'transparent',
      }}
    />
  );
};

/** The glow around whoever plays now. */
const TurnRing: React.FC<{ size: number; still?: boolean }> = ({ size, still }) => {
  const beat = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (still) return undefined;
    const loop = Animated.loop(Animated.timing(beat, { toValue: 1, duration: 1700, easing: Easing.inOut(Easing.quad), useNativeDriver: true }));
    loop.start();
    return () => loop.stop();
  }, [beat, still]);
  return (
    <Animated.View
      pointerEvents="none"
      style={[
        styles.ring,
        { borderRadius: size * 0.3 + 4 },
        {
          opacity: still ? 1 : beat.interpolate({ inputRange: [0, 0.5, 1], outputRange: [1, 0.45, 1] }),
          transform: [{ scale: still ? 1 : beat.interpolate({ inputRange: [0, 0.5, 1], outputRange: [1, 1.05, 1] }) }],
        },
      ]}
    />
  );
};

interface Props {
  player?: CarromPlayer;
  state?: Pick<CarromState, 'variant' | 'queen'>;
  status: string;
  active: boolean;
  thinking: boolean;
  /** Games won so far, once there is more than one. */
  wins: number | null;
  onEdit?: () => void;
  reduceMotion?: boolean;
  /** Lower, so the board of a short screen gets the room. */
  slim?: boolean;
}

/** One player: who, whose turn, what they pocketed, and the games won. */
export const PlayerBar: React.FC<Props> = ({ player, state, status, active, thinking, wins, onEdit, reduceMotion, slim }) => {
  const { width } = useWindowDimensions();
  if (!player || !state) return <View style={[styles.bar, slim && styles.slim]} />;
  const classic = state.variant === 'classic';
  const queen = state.queen.seat === player.seat ? state.queen.at : 'board';
  const size = slim ? 34 : 42;
  // On a small phone the words next to the level matter more.
  const roomy = width - (wins != null ? 38 : 0) >= 340;
  const counted = classic ? `${player.score} of ${EACH} pieces` : `${player.score} of ${POINTS_TO_WIN} points`;
  return (
    <View style={[styles.bar, slim && styles.slim, active && styles.active, player.isOffline && { opacity: 0.72 }]} testID={`carrom-player-${player.seat}`}>
      <Pressable
        style={styles.who}
        onPress={onEdit}
        disabled={!onEdit}
        accessibilityRole={onEdit ? 'button' : undefined}
        accessibilityLabel={onEdit ? `Edit ${shortName(player)}` : undefined}
        testID={onEdit ? `carrom-edit-${player.seat}` : undefined}
      >
        <View>
          <Avatar player={player} size={size} />
          {active && <TurnRing size={size} still={reduceMotion} />}
          {player.kind === 'human' && <View style={[styles.dot, { backgroundColor: player.isOffline ? '#5E6E80' : C.success }]} />}
        </View>
        <View style={styles.words}>
          <View style={styles.nameRow}>
            <Text style={styles.name} numberOfLines={1}>
              {shortName(player)}
            </Text>
            {onEdit && <ChessIcon name="edit" size={13} color={C.muted} />}
          </View>
          <View style={[styles.statusRow, slim && { marginTop: 0 }]}>
            {player.kind === 'bot' && roomy && (
              <View style={styles.tag}>
                <Text style={styles.tagText}>{LEVEL_NAMES[player.level || 'medium']}</Text>
              </View>
            )}
            <Text style={[styles.status, active && { color: C.accent2 }]} numberOfLines={1}>
              {status}
            </Text>
            {thinking && <Dots still={reduceMotion} />}
          </View>
        </View>
      </Pressable>
      <View
        style={styles.tray}
        accessible
        accessibilityLabel={`${counted}${queen === 'covered' ? ' and the queen' : queen === 'held' ? '. The queen still has to be covered' : ''}`}
        testID={`carrom-tray-${player.seat}`}
      >
        {classic ? (
          <View style={styles.places}>
            {Array.from({ length: EACH }, (_, i) => (
              <View key={i} style={i ? styles.next : null}>
                <Place kind={player.color} full={i < player.score} size={13} />
              </View>
            ))}
          </View>
        ) : (
          <View style={styles.points}>
            <Text style={styles.pointsText}>
              {player.score}
              <Text style={styles.of}> / {POINTS_TO_WIN}</Text>
            </Text>
            <View style={styles.line}>
              <View style={[styles.done, { width: `${Math.min(100, (player.score / POINTS_TO_WIN) * 100)}%` }]} />
            </View>
          </View>
        )}
        <Place kind="q" full={queen === 'covered'} waiting={queen === 'held'} size={17} />
      </View>
      {wins != null && (
        <View style={styles.wins} accessible accessibilityLabel={`${wins} games won`}>
          <Text style={styles.winsText}>{wins}</Text>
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
  ring: { position: 'absolute', top: -4, left: -4, right: -4, bottom: -4, borderWidth: 2.5, borderColor: C.accent },
  dot: { position: 'absolute', right: -4, bottom: -4, width: 14, height: 14, borderRadius: 7, borderWidth: 2, borderColor: '#0A111C' },
  words: { flex: 1, minWidth: 0 },
  nameRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  name: { flexShrink: 1, color: C.text, fontSize: 15.5, fontWeight: '800' },
  tag: { paddingHorizontal: 7, paddingVertical: 2, borderRadius: 7, backgroundColor: 'rgba(18, 200, 234, 0.16)' },
  tagText: { color: C.accent2, fontSize: 10.5, fontWeight: '800' },
  statusRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 2 },
  status: { flexShrink: 1, color: C.muted, fontSize: 12.5, fontWeight: '600' },
  tray: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  places: { flexDirection: 'row' },
  next: { marginLeft: -3 },
  points: { minWidth: 74, alignItems: 'flex-end' },
  pointsText: { color: C.text, fontSize: 17, fontWeight: '800' },
  of: { color: C.muted, fontSize: 11.5, fontWeight: '700' },
  line: { alignSelf: 'stretch', height: 3, marginTop: 3, borderRadius: 2, overflow: 'hidden', backgroundColor: 'rgba(148, 180, 210, 0.22)' },
  done: { height: 3, borderRadius: 2, backgroundColor: C.accent },
  wins: { minWidth: 30, height: 30, paddingHorizontal: 7, borderRadius: 10, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255, 255, 255, 0.08)' },
  winsText: { color: C.text, fontSize: 14, fontWeight: '800' },
});
