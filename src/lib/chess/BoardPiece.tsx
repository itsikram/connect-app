import React, { memo, useEffect, useMemo, useRef } from 'react';
import { Animated, Easing, StyleSheet, View } from 'react-native';
import { PieceArt } from './PieceArt';
import { SLIDE_MS } from './theme';
import { fileIndex, rankIndex } from './boardFeed';
import type { BoardPieceView } from './types';

/** Column and row of a square as the player sees the board. */
export const placeOf = (square: string, flipped: boolean) => {
  const file = fileIndex(square);
  const rank = rankIndex(square);
  return { x: flipped ? 7 - file : file, y: flipped ? rank : 7 - rank };
};

/** `square` is the one it was picked up from. */
export type Released = { square: string; x: number; y: number };
/** The style of something animated, for styles that are built once and kept. */
export type MovingStyle = React.ComponentProps<typeof Animated.View>['style'];
export type PieceMood = 'none' | 'landed' | 'fallen' | 'cheering';

interface Props {
  piece: BoardPieceView;
  /** Size of a square. */
  cell: number;
  /** Keeps the piece standing while the board under it turns. */
  upright: Animated.AnimatedInterpolation<string>;
  /** Where the finger holds it, in points on the board; the board moves this value itself. */
  held: Animated.ValueXY | null;
  /** Where the piece in hand was let go, so it glides on from there. */
  released: React.MutableRefObject<Released | null>;
  mood: PieceMood;
  reduceMotion: boolean;
}

const slideEase = Easing.bezier(0.22, 0.8, 0.3, 1);

/**
 * A piece on the board, laid out from White's side. It keeps its place in the list from move to move, so a
 * new square is a slide; on top of that it hops, lands, falls or leaves.
 */
export const BoardPiece: React.FC<Props> = memo(({ piece, cell, upright, held, released, mood, reduceMotion }) => {
  const { x, y } = placeOf(piece.square, false);
  const at = useRef(new Animated.ValueXY({ x: x * cell, y: y * cell })).current;
  const enter = useRef(new Animated.Value(reduceMotion ? 1 : 0)).current;
  const act = useRef(new Animated.Value(0)).current; // hop or landing, 0 -> 1
  const leave = useRef(new Animated.Value(0)).current;
  const fall = useRef(new Animated.Value(0)).current;
  const cheer = useRef(new Animated.Value(0)).current;
  const drawn = useRef({ x, y, cell, square: piece.square, first: true });

  // The pieces come in one after the other when the board opens.
  useEffect(() => {
    if (reduceMotion) return;
    Animated.timing(enter, {
      toValue: 1,
      duration: 380,
      delay: (x + (7 - y)) * 20,
      easing: Easing.out(Easing.back(1.6)),
      useNativeDriver: true,
    }).start();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const before = drawn.current;
    drawn.current = { x, y, cell, square: piece.square, first: false };
    if (before.first) return;
    const to = { x: x * cell, y: y * cell };
    if (before.cell !== cell || reduceMotion) {
      at.setValue(to);
      return;
    }
    const letGo = !held && released.current?.square === before.square;
    if (letGo) {
      at.setValue({ x: released.current!.x, y: released.current!.y });
      released.current = null;
    }
    if (before.x === x && before.y === y && !letGo) return;
    Animated.timing(at, { toValue: to, duration: letGo ? 130 : SLIDE_MS, easing: slideEase, useNativeDriver: true }).start();
    if (before.square !== piece.square && !letGo) {
      act.setValue(0);
      Animated.timing(act, { toValue: 1, duration: piece.type === 'n' ? 300 : SLIDE_MS, easing: Easing.out(Easing.quad), useNativeDriver: true }).start();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [x, y, cell, piece.square, reduceMotion]);

  // Put back on its own square after a drag that led nowhere.
  useEffect(() => {
    if (held || released.current?.square !== drawn.current.square) return;
    at.setValue({ x: released.current.x, y: released.current.y });
    released.current = null;
    Animated.timing(at, {
      toValue: { x: drawn.current.x * cell, y: drawn.current.y * cell },
      duration: reduceMotion ? 0 : 180,
      easing: slideEase,
      useNativeDriver: true,
    }).start();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [held]);

  const taken = Boolean(piece.taken);
  useEffect(() => {
    if (!taken) return;
    // It stays until the piece that takes it has arrived.
    Animated.timing(leave, { toValue: 1, duration: 300, delay: 150, easing: Easing.in(Easing.quad), useNativeDriver: true }).start();
  }, [taken, leave]);

  useEffect(() => {
    if (mood === 'fallen') {
      Animated.timing(fall, { toValue: 1, duration: reduceMotion ? 0 : 900, delay: reduceMotion ? 0 : 260, easing: Easing.linear, useNativeDriver: true }).start();
      return undefined;
    }
    fall.setValue(0);
    if (mood === 'cheering' && !reduceMotion) {
      cheer.setValue(0);
      const loop = Animated.sequence([
        Animated.delay(700),
        Animated.loop(Animated.timing(cheer, { toValue: 1, duration: 900, easing: Easing.inOut(Easing.quad), useNativeDriver: true }), { iterations: 2 }),
      ]);
      loop.start();
      return () => loop.stop();
    }
    return undefined;
  }, [mood, reduceMotion, fall, cheer]);

  const knight = piece.type === 'n';
  const art = cell * 0.94;
  const position = held || at;
  const lifted = Boolean(held);
  // Built once: wiring these animations up again is most of the work of drawing a piece.
  const place = useMemo(() => ({ transform: [{ translateX: position.x }, { translateY: position.y }] }) as MovingStyle, [position]);
  const motion = useMemo(
    () => ({
      opacity: Animated.multiply(
        enter.interpolate({ inputRange: [0, 0.4], outputRange: [0, 1], extrapolate: 'clamp' }),
        leave.interpolate({ inputRange: [0, 0.35, 1], outputRange: [1, 1, 0] }),
      ),
      transform: [
        { rotate: upright },
        { translateY: act.interpolate({ inputRange: [0, 0.45, 0.9, 1], outputRange: [0, knight ? -cell * 0.34 : 0, 0, 0] }) },
        { translateY: leave.interpolate({ inputRange: [0, 1], outputRange: [0, cell * 0.18] }) },
        { translateY: cheer.interpolate({ inputRange: [0, 0.3, 0.55, 1], outputRange: [0, -cell * 0.14, 0, 0] }) },
        { scale: enter.interpolate({ inputRange: [0, 1], outputRange: [0.4, 1] }) },
        { scale: act.interpolate({ inputRange: [0, 0.45, 0.88, 1], outputRange: [1, knight ? 1.14 : 1.1, 0.97, 1] }) },
        { scale: leave.interpolate({ inputRange: [0, 0.35, 1], outputRange: [1, 1.12, 0.35] }) },
        { scale: lifted ? 1.22 : 1 },
        // The beaten king tips over on its foot.
        { translateY: art * 0.38 },
        {
          rotate: fall.interpolate({
            inputRange: [0, 0.22, 0.72, 0.84, 1],
            outputRange: ['0deg', '-9deg', '84deg', '76deg', '82deg'],
          }),
        },
        { translateY: -art * 0.38 },
        { rotate: leave.interpolate({ inputRange: [0, 0.35, 1], outputRange: ['0deg', '-8deg', '34deg'] }) },
      ],
    }) as MovingStyle,
    [upright, enter, leave, act, cheer, fall, knight, cell, art, lifted],
  );
  return (
    <Animated.View
      pointerEvents="none"
      testID={taken ? undefined : `chess-piece-${piece.square}`}
      style={[styles.piece, { width: cell, height: cell, zIndex: held ? 5 : taken ? 1 : mood === 'landed' ? 3 : 2 }, place]}
    >
      <Animated.View style={motion}>
        <View style={[styles.shade, { width: art * 0.62, left: art * 0.19, height: art * 0.13, top: art * 0.83, borderRadius: art * 0.1 }]} />
        <PieceArt type={piece.type} color={piece.color} size={art} />
      </Animated.View>
    </Animated.View>
  );
});
BoardPiece.displayName = 'BoardPiece';

const styles = StyleSheet.create({
  piece: { position: 'absolute', left: 0, top: 0, alignItems: 'center', justifyContent: 'center' },
  shade: { position: 'absolute', backgroundColor: 'rgba(6, 18, 28, 0.24)' },
});
