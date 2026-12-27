import React, { memo, useEffect, useMemo, useRef } from 'react';
import { Animated, Easing, StyleSheet, View } from 'react-native';
import { placeOf } from './BoardPiece';
import { C } from './theme';
import type { ChessColor } from './types';

export interface BoardBurst {
  id: number;
  kind: 'capture' | 'promote';
  square: string;
  /** Colour of the bits: the captured piece's. */
  color: ChessColor;
}

const BITS = 10;

const Burst: React.FC<{ burst: BoardBurst; cell: number; onDone: (id: number) => void }> = ({ burst, cell, onDone }) => {
  const time = useRef(new Animated.Value(0)).current;
  const promote = burst.kind === 'promote';
  useEffect(() => {
    Animated.timing(time, { toValue: 1, duration: promote ? 900 : 620, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start(() => onDone(burst.id));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const bits = useMemo(
    () =>
      Array.from({ length: BITS }, (_, i) => {
        const angle = (i / BITS) * Math.PI * 2 + 0.3;
        const far = cell * (0.63 + (i % 3) * 0.23);
        return { x: Math.cos(angle) * far, y: Math.sin(angle) * far, turn: `${(i % 2 ? 1 : -1) * (90 + i * 24)}deg` };
      }),
    [cell],
  );
  const { x, y } = placeOf(burst.square, false);
  const bit = cell * 0.15;
  const tint = promote ? C.gold : burst.color === 'w' ? '#F1E9D6' : '#2F4256';
  return (
    <View style={[styles.spot, { left: x * cell, top: y * cell, width: cell, height: cell }]}>
      <Animated.View
        style={[
          styles.ring,
          { width: cell, height: cell, borderRadius: cell / 2, borderColor: promote ? C.gold : 'rgba(255, 255, 255, 0.9)' },
          {
            opacity: time.interpolate({ inputRange: [0, 0.85, 1], outputRange: [1, 0, 0] }),
            transform: [{ scale: time.interpolate({ inputRange: [0, 1], outputRange: [0.35, 1.7] }) }],
          },
        ]}
      />
      {bits.map((to, i) => (
        <Animated.View
          key={i}
          style={[
            styles.bit,
            { width: bit, height: bit, left: (cell - bit) / 2, top: (cell - bit) / 2, borderRadius: promote ? bit / 2 : 2, backgroundColor: tint },
            {
              opacity: time.interpolate({ inputRange: [0, 0.6, 1], outputRange: [1, 1, 0] }),
              transform: [
                { translateX: time.interpolate({ inputRange: [0, 1], outputRange: [0, to.x] }) },
                { translateY: time.interpolate({ inputRange: [0, 1], outputRange: [0, to.y] }) },
                { rotate: time.interpolate({ inputRange: [0, 1], outputRange: ['0deg', to.turn] }) },
                { scale: time.interpolate({ inputRange: [0, 1], outputRange: [1, 0.4] }) },
              ],
            },
          ]}
        />
      ))}
    </View>
  );
};

/** Short bursts on a square: a capture, a promotion. Laid out from White's side; the board turns them. */
export const BoardFx: React.FC<{ bursts: BoardBurst[]; cell: number; onDone: (id: number) => void }> = memo(
  ({ bursts, cell, onDone }) => (
    <View style={[StyleSheet.absoluteFill, styles.layer]} pointerEvents="none">
      {bursts.map((burst) => (
        <Burst key={burst.id} burst={burst} cell={cell} onDone={onDone} />
      ))}
    </View>
  ),
);
BoardFx.displayName = 'BoardFx';

const styles = StyleSheet.create({
  // Over the pieces, which go up to 5.
  layer: { zIndex: 6 },
  spot: { position: 'absolute' },
  ring: { position: 'absolute', borderWidth: 3 },
  bit: { position: 'absolute' },
});
