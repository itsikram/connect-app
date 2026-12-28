import React, { useEffect, useMemo, useRef } from 'react';
import { Animated, Easing, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import type { SheetContent } from './ChessSheet';
import { Pair } from './ChessSheet';
import { PieceArt } from './PieceArt';
import { C, shortName } from './theme';
import { Avatar, Btn } from './ui';
import type { ChessColor, ChessPlayer, ChessState, GameName } from './types';

const COLORS = ['#12C8EA', '#58D8F0', '#FFD45E', '#F3F7FC', '#34D399', '#F0616D'];

export const Confetti: React.FC = () => {
  const { width, height } = useWindowDimensions();
  const fall = useRef(new Animated.Value(0)).current;
  const bits = useMemo(
    () =>
      Array.from({ length: 34 }, (_, i) => {
        const seed = Math.abs(Math.sin(i * 91.7) * 1000) % 1;
        const from = ((i * 0.618) % 1) * 0.35; // when it starts, of the whole fall
        return { left: (Math.abs(Math.sin(i * 47.3) * 713) % 1) * width, from, to: Math.min(1, from + 0.5 + seed * 0.15), sway: (seed - 0.5) * 120, spin: `${360 + seed * 720}deg`, size: 7 + seed * 6, color: COLORS[i % COLORS.length] };
      }),
    [width],
  );
  useEffect(() => {
    Animated.timing(fall, { toValue: 1, duration: 5200, easing: Easing.linear, useNativeDriver: true }).start();
  }, [fall]);
  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="none">
      {bits.map((bit, i) => {
        const go = (outputRange: any[]) => fall.interpolate({ inputRange: [bit.from, bit.to], outputRange, extrapolate: 'clamp' });
        return (
          <Animated.View
            key={i}
            style={[
              styles.bit,
              { left: bit.left, width: bit.size, height: bit.size * 1.6, backgroundColor: bit.color },
              { transform: [{ translateY: go([0, height + 60]) }, { translateX: go([0, bit.sway]) }, { rotate: go(['0deg', bit.spin]) }] },
            ]}
          />
        );
      })}
    </View>
  );
};

/** The winner's king drops in; a draw brings both. */
const Kings: React.FC<{ winner?: ChessColor | null; reduceMotion?: boolean }> = ({ winner, reduceMotion }) => {
  const drop = useRef(new Animated.Value(reduceMotion ? 1 : 0)).current;
  useEffect(() => {
    if (!reduceMotion) Animated.spring(drop, { toValue: 1, friction: 5, tension: 70, useNativeDriver: true }).start();
  }, [drop, reduceMotion]);
  return (
    <View style={styles.art}>
      <View style={[styles.glow, !winner && { backgroundColor: 'rgba(148, 180, 210, 0.16)' }]} />
      <Animated.View
        style={[
          styles.kings,
          {
            opacity: drop.interpolate({ inputRange: [0, 0.4], outputRange: [0, 1], extrapolate: 'clamp' }),
            transform: [
              { translateY: drop.interpolate({ inputRange: [0, 1], outputRange: [-60, 0] }) },
              { rotate: drop.interpolate({ inputRange: [0, 1], outputRange: ['-14deg', '0deg'] }) },
            ],
          },
        ]}
      >
        {winner ? (
          <PieceArt type="k" color={winner} size={100} />
        ) : (
          <>
            <PieceArt type="k" color="w" size={78} />
            <PieceArt type="k" color="b" size={78} />
          </>
        )}
      </Animated.View>
    </View>
  );
};

/** How the game ended, and what to do next. */
export const resultCard = ({
  title,
  reason,
  outcome,
  winner,
  players,
  score,
  rematch,
  busy,
  reduceMotion,
  onRematch,
  onNewGame,
  onShare,
  onClose,
  game = 'chess',
  art,
}: {
  title: string;
  reason: string;
  outcome: 'won' | 'lost' | 'drawn';
  winner?: ChessColor | null;
  players: ChessPlayer[];
  score: ChessState['score'];
  rematch: { label: string; waiting?: boolean } | null;
  busy: boolean;
  reduceMotion: boolean;
  onRematch: () => void;
  onNewGame: () => void;
  onShare: (() => void) | null;
  onClose: () => void;
  game?: GameName;
  /** In place of the kings. */
  art?: React.ReactNode;
}): SheetContent => ({
  id: 'result',
  title,
  text: reason,
  onClose,
  behind: outcome === 'won' && !reduceMotion ? <Confetti /> : null,
  art: art ?? <Kings winner={winner} reduceMotion={reduceMotion} />,
  body: (
    <View style={styles.score}>
      {[0, 1].map((seat) => (
        <React.Fragment key={seat}>
          {seat === 1 && (
            <View style={styles.points}>
              <Text style={styles.number}>
                {score.wins[0]} – {score.wins[1]}
              </Text>
              {score.draws > 0 && <Text style={styles.draws}>{score.draws === 1 ? '1 draw' : `${score.draws} draws`}</Text>}
            </View>
          )}
          <View style={styles.side}>
            <Avatar player={players[seat]} size={46} />
            <Text style={styles.name} numberOfLines={1}>
              {shortName(players[seat])}
            </Text>
          </View>
        </React.Fragment>
      ))}
    </View>
  ),
  actions: (
    <>
      {rematch && <Btn tone="main" label={rematch.label} onPress={onRematch} disabled={busy || rematch.waiting} testID={`${game}-rematch`} />}
      <Pair>
        <Btn label="See the board" onPress={onClose} style={styles.narrow} testID={`${game}-look`} />
        {onShare ? <Btn label="Share win" onPress={onShare} testID={`${game}-share-win`} /> : <Btn label="New game" onPress={onNewGame} testID={`${game}-new`} />}
      </Pair>
    </>
  ),
});

const styles = StyleSheet.create({
  bit: { position: 'absolute', top: -30, borderRadius: 2 },
  art: { height: 116, alignItems: 'center', justifyContent: 'center', marginBottom: 8 },
  glow: { position: 'absolute', width: 112, height: 112, borderRadius: 56, backgroundColor: 'rgba(18, 200, 234, 0.2)' },
  kings: { flexDirection: 'row' },
  score: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', padding: 12, borderRadius: 16, backgroundColor: 'rgba(255, 255, 255, 0.05)' },
  side: { width: '34%', alignItems: 'center', gap: 6 },
  name: { color: C.text, fontSize: 13, fontWeight: '700' },
  points: { alignItems: 'center' },
  number: { color: C.text, fontSize: 27, fontWeight: '800' },
  draws: { color: C.muted, fontSize: 12, fontWeight: '600', marginTop: 2 },
  narrow: { paddingHorizontal: 6 },
});
