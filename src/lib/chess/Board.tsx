import React, { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Easing, PanResponder, Pressable, StyleSheet, Text, View } from 'react-native';
import { isLightSquare, kingSquare, placementOf, targetsFrom } from './boardFeed';
import { BoardFx, type BoardBurst } from './BoardFx';
import { BoardPiece, placeOf, type MovingStyle, type Released } from './BoardPiece';
import { PieceArt, pieceName } from './PieceArt';
import { C } from './theme';
import type { BoardSnapshot, ChessColor, ChessResult, ChessStep, PieceType } from './types';

const FILES = 'abcdefgh';
const DRAG_AFTER = 6;
const PROMOTIONS: PieceType[] = ['q', 'r', 'b', 'n'];
const SAME_TAP_MS = 350;
const TURN_MS = 420;

const squareAt = (x: number, y: number, flipped: boolean) => {
  if (x < 0 || y < 0 || x > 7 || y > 7) return null;
  return `${FILES[flipped ? 7 - x : x]}${flipped ? y + 1 : 8 - y}`;
};

type Mark = 'none' | 'target' | 'capture';

interface SquareProps {
  square: string;
  cell: number;
  tint: 'none' | 'last' | 'picked' | 'over';
  mark: Mark;
  label: string;
  onChoose: (square: string) => void;
}

/** One square: its colour, what is marked on it, and its words for screen readers. */
const Square: React.FC<SquareProps> = memo(({ square, cell, tint, mark, label, onChoose }) => {
  const light = isLightSquare(square);
  const { x, y } = placeOf(square, false);
  return (
    <View
      accessible
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ selected: tint === 'picked' }}
      accessibilityActions={[{ name: 'activate' }]}
      onAccessibilityAction={() => onChoose(square)}
      testID={`chess-square-${square}`}
      style={[styles.square, { left: x * cell, top: y * cell, width: cell, height: cell, backgroundColor: light ? C.boardLight : C.boardDark }]}
    >
      {tint !== 'none' && <View style={[StyleSheet.absoluteFill, styles[tint]]} />}
      {mark === 'target' && <View style={[styles.dot, { width: cell * 0.3, height: cell * 0.3, borderRadius: cell * 0.15 }]} />}
      {mark === 'capture' && (
        <View style={[styles.capture, { width: cell * 0.92, height: cell * 0.92, borderRadius: cell * 0.46, borderWidth: Math.max(3, cell * 0.08) }]} />
      )}
    </View>
  );
});
Square.displayName = 'Square';

/** The numbers along the left edge and the letters along the bottom. */
const Coordinates: React.FC<{ cell: number; flipped: boolean }> = memo(({ cell, flipped }) => {
  const look = (square: string) => ({ fontSize: Math.max(8, cell * 0.2), color: isLightSquare(square) ? C.coordLight : C.boardLight });
  return (
    <>
      {[0, 1, 2, 3, 4, 5, 6, 7].map((i) => {
        const left = squareAt(0, i, flipped) as string;
        const bottom = squareAt(i, 7, flipped) as string;
        return (
          <React.Fragment key={i}>
            <Text allowFontScaling={false} style={[styles.coord, { left: 3, top: i * cell + 2 }, look(left)]}>
              {left[1]}
            </Text>
            <Text allowFontScaling={false} style={[styles.coord, { right: (7 - i) * cell + 3, bottom: 1 }, look(bottom)]}>
              {bottom[0]}
            </Text>
          </React.Fragment>
        );
      })}
    </>
  );
});
Coordinates.displayName = 'Coordinates';

/** The king in check glows until the check is dealt with. */
const CheckGlow: React.FC<{ x: number; y: number; cell: number; reduceMotion: boolean }> = ({ x, y, cell, reduceMotion }) => {
  const beat = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (reduceMotion) return undefined;
    const loop = Animated.loop(Animated.timing(beat, { toValue: 1, duration: 1100, easing: Easing.inOut(Easing.quad), useNativeDriver: true }));
    loop.start();
    return () => loop.stop();
  }, [beat, reduceMotion]);
  return (
    <Animated.View
      pointerEvents="none"
      style={[styles.check, { left: x * cell, top: y * cell, width: cell, height: cell }, { opacity: beat.interpolate({ inputRange: [0, 0.5, 1], outputRange: [1, 0.55, 1] }) }]}
    >
      <View style={[styles.checkRing, { borderRadius: cell / 2 }]} />
      <View style={[styles.checkCore, { borderRadius: cell / 2 }]} />
    </Animated.View>
  );
};

export interface BoardProps {
  snapshot: BoardSnapshot;
  /** Width of the board. */
  size: number;
  flipped: boolean;
  /** The colour this player may move now, or null. */
  movable: ChessColor | null;
  onMove: (step: ChessStep) => void;
  onRefuse?: () => void;
  bursts: BoardBurst[];
  onBurstDone: (id: number) => void;
  result: ChessResult | null;
  /** 0 -> 1: the board jolts. */
  shake: Animated.Value;
  reduceMotion?: boolean;
  children?: React.ReactNode;
}

/** The board: tap a piece and then a square, or drag it there. */
export const Board: React.FC<BoardProps> = ({
  snapshot,
  size,
  flipped,
  movable,
  onMove,
  onRefuse,
  bursts,
  onBurstDone,
  result,
  shake,
  reduceMotion = false,
  children,
}) => {
  const { pieces, fen, lastMove, check } = snapshot;
  const cell = size / 8;
  const [selected, setSelected] = useState<string | null>(null);
  const [dragging, setDragging] = useState<string | null>(null); // the square of the piece in hand
  const [over, setOver] = useState<string | null>(null);
  const [promoting, setPromoting] = useState<{ from: string; to: string; color: ChessColor } | null>(null);
  const hand = useRef(new Animated.ValueXY()).current;
  // Squares and pieces are always laid out from White's side. For Black the
  // whole board turns around, with the pieces upright: one animation, and
  // nothing on the board has to be drawn again.
  const side = useRef(new Animated.Value(flipped ? 1 : 0)).current; // 0 White's, 1 Black's
  const sideNow = useRef(flipped);
  useEffect(() => {
    if (sideNow.current === flipped) return;
    sideNow.current = flipped;
    const toValue = flipped ? 1 : 0;
    if (reduceMotion) side.setValue(toValue);
    else Animated.timing(side, { toValue, duration: TURN_MS, easing: Easing.inOut(Easing.cubic), useNativeDriver: true }).start();
  }, [flipped, reduceMotion, side]);
  const { turned, upright, coordsOpacity } = useMemo(
    () => ({
      turned: {
        transform: [
          { rotate: side.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '180deg'] }) },
          // Smaller on the way, so the corners stay inside the frame at every angle.
          { scale: side.interpolate({ inputRange: [0, 1 / 24, 1 / 12, 1 / 6, 1 / 4, 3 / 4, 5 / 6, 11 / 12, 23 / 24, 1], outputRange: [1, 0.9, 0.82, 0.74, 0.71, 0.71, 0.74, 0.82, 0.9, 1] }) },
        ],
      } as MovingStyle,
      upright: side.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '-180deg'] }),
      coordsOpacity: side.interpolate({ inputRange: [0, 0.1, 0.9, 1], outputRange: [1, 0, 0, 1] }),
    }),
    [side],
  );
  const handAt = useRef({ x: 0, y: 0 });
  const released = useRef<Released | null>(null);
  const askedAt = useRef(0);
  const press = useRef<{ square: string; x: number; y: number; wasSelected: boolean; dragging: boolean } | null>(null);

  const occupied = useMemo(() => new Map(placementOf(fen).map((piece) => [piece.square, piece])), [fen]);
  const targets = useMemo(() => new Map(targetsFrom(selected ? fen : null, selected).map((t) => [t.to, t])), [fen, selected]);

  // The position changed or it is no longer our turn: nothing stays picked up.
  useEffect(() => {
    setSelected(null);
    setDragging(null);
    setOver(null);
    setPromoting(null);
    press.current = null;
  }, [fen, movable]);

  const isMine = (square: string | null) => Boolean(movable && square && occupied.get(square)?.color === movable);

  const attempt = (from: string, to: string) => {
    const target = targetsFrom(fen, from).find((t) => t.to === to);
    if (!target) return false;
    setSelected(null);
    if (target.promotion) {
      askedAt.current = Date.now();
      setPromoting({ from, to, color: movable as ChessColor });
    } else onMove({ from, to });
    return true;
  };

  /** A tap on a square, or its button for a screen reader. */
  const choose = (square: string) => {
    if (!movable || promoting) return;
    if (selected && selected !== square && attempt(selected, square)) return;
    if (isMine(square)) setSelected(square === selected ? null : square);
    else {
      if (selected) onRefuse?.();
      setSelected(null);
    }
  };

  const live = useRef<any>({});
  live.current = { cell, flipped, movable, promoting, selected, isMine, choose, attempt, onRefuse };
  const onChoose = useCallback((square: string) => live.current.choose(square), []);

  const responder = useMemo(() => {
    const squareOf = (x: number, y: number) => {
      const now = live.current;
      return squareAt(Math.floor(x / now.cell), Math.floor(y / now.cell), now.flipped);
    };
    const holdAt = (x: number, y: number) => {
      const { cell: c } = live.current;
      // The piece floats above the finger that hides it.
      const to = { x: Math.max(-c / 2, Math.min(c * 7.5, x - c / 2)), y: Math.max(-c, Math.min(c * 7.5, y - c * 1.25)) };
      // From the player's side to White's, which the pieces are laid out from.
      const at = live.current.flipped ? { x: c * 7 - to.x, y: c * 7 - to.y } : to;
      handAt.current = at;
      hand.setValue(at);
    };
    const drop = () => {
      setDragging(null);
      setOver(null);
    };
    return PanResponder.create({
      onStartShouldSetPanResponder: () => Boolean(live.current.movable && !live.current.promoting),
      onMoveShouldSetPanResponder: () => false,
      // A piece in hand is not given up to a scrolling page.
      onPanResponderTerminationRequest: () => !press.current?.dragging && !live.current.isMine(press.current?.square || null),
      onPanResponderGrant: (event) => {
        const { locationX, locationY } = event.nativeEvent;
        const square = squareOf(locationX, locationY);
        if (!square) return;
        const now = live.current;
        press.current = { square, x: locationX, y: locationY, wasSelected: now.selected === square, dragging: false };
        if (now.isMine(square) && now.selected !== square) setSelected(square);
      },
      onPanResponderMove: (_event, move) => {
        const held = press.current;
        if (!held || !live.current.isMine(held.square)) return;
        if (!held.dragging) {
          if (Math.hypot(move.dx, move.dy) < DRAG_AFTER) return;
          held.dragging = true;
          setDragging(held.square);
        }
        const x = held.x + move.dx;
        const y = held.y + move.dy;
        holdAt(x, y);
        setOver(squareOf(x, y));
      },
      onPanResponderRelease: (_event, move) => {
        const held = press.current;
        press.current = null;
        if (!held) return;
        const now = live.current;
        if (held.dragging) {
          const to = squareOf(held.x + move.dx, held.y + move.dy);
          released.current = { square: held.square, ...handAt.current };
          drop();
          if (to && to !== held.square && !now.attempt(held.square, to)) now.onRefuse?.();
          return;
        }
        if (now.isMine(held.square)) {
          if (held.wasSelected) setSelected(null);
          return;
        }
        now.choose(held.square);
      },
      onPanResponderTerminate: () => {
        if (press.current?.dragging) released.current = { square: press.current.square, ...handAt.current };
        press.current = null;
        drop();
      },
    });
  }, [hand]);

  const answer = (type: PieceType | null) => {
    // The tap that asked must not also answer.
    if (Date.now() - askedAt.current < SAME_TAP_MS || !promoting) return;
    const { from, to } = promoting;
    setPromoting(null);
    if (type) onMove({ from, to, promotion: type });
  };

  const squares = [];
  for (let y = 0; y < 8; y += 1) {
    for (let x = 0; x < 8; x += 1) {
      const square = squareAt(x, y, false) as string;
      const piece = occupied.get(square);
      const target = targets.get(square);
      const last = lastMove && (lastMove.from === square || lastMove.to === square);
      const words = [square, piece ? pieceName(piece.type, piece.color) : 'empty'];
      if (target) words.push(target.capture ? 'can capture' : 'can move here');
      squares.push(
        <Square
          key={square}
          square={square}
          cell={cell}
          tint={over === square && target ? 'over' : selected === square ? 'picked' : last ? 'last' : 'none'}
          mark={target ? (target.capture ? 'capture' : 'target') : 'none'}
          label={words.join(', ')}
          onChoose={onChoose}
        />,
      );
    }
  }

  const turn = String(fen || '').split(' ')[1] as ChessColor;
  const checked = check && fen ? kingSquare(fen, turn) : null;
  const beaten = result?.winner ? kingSquare(fen, result.winner === 'w' ? 'b' : 'w') : null;
  const winning = result?.winner ? kingSquare(fen, result.winner) : null;
  const choice = promoting ? placeOf(promoting.to, flipped) : null;

  return (
    <Animated.View
      style={[
        styles.frame,
        { width: size + 14, height: size + 14 },
        {
          transform: [
            { translateX: shake.interpolate({ inputRange: [0, 0.15, 0.32, 0.52, 0.74, 1], outputRange: [0, -5, 5, -3, 2, 0] }) },
            { translateY: shake.interpolate({ inputRange: [0, 0.15, 0.32, 0.52, 1], outputRange: [0, 3, -2, 1, 0] }) },
          ],
        },
      ]}
    >
      <View style={{ width: size, height: size }}>
        <Animated.View style={[styles.squares, turned]}>{squares}</Animated.View>
        <Animated.View
          style={[StyleSheet.absoluteFill, { opacity: coordsOpacity }]}
          pointerEvents="none"
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
        >
          <Coordinates cell={cell} flipped={flipped} />
        </Animated.View>
        <Animated.View style={[StyleSheet.absoluteFill, turned]} pointerEvents="none">
          {checked && <CheckGlow {...placeOf(checked, false)} cell={cell} reduceMotion={reduceMotion} />}
          {pieces.map((piece) => (
            <BoardPiece
              key={piece.id}
              piece={piece}
              cell={cell}
              upright={upright}
              held={!piece.taken && dragging === piece.square ? hand : null}
              released={released}
              mood={
                piece.taken ? 'none' : beaten === piece.square ? 'fallen' : winning === piece.square ? 'cheering' : lastMove?.to === piece.square ? 'landed' : 'none'
              }
              reduceMotion={reduceMotion}
            />
          ))}
          <BoardFx bursts={bursts} cell={cell} onDone={onBurstDone} />
        </Animated.View>
        {/* Fingers land here, so a touch is always measured from the board's corner. */}
        <View
          style={StyleSheet.absoluteFill}
          testID="chess-touch"
          accessible={false}
          importantForAccessibility="no"
          pointerEvents={movable && !promoting ? 'auto' : 'none'}
          {...responder.panHandlers}
        />
        {promoting && choice && (
          <View style={[StyleSheet.absoluteFill, styles.promotion]} testID="chess-promotion">
            <Pressable style={StyleSheet.absoluteFill} onPress={() => answer(null)} accessibilityLabel="Cancel" />
            <View style={[styles.choices, { width: cell, left: choice.x * cell }, choice.y > 3 ? { bottom: 0, flexDirection: 'column-reverse' } : { top: 0 }]}>
              {PROMOTIONS.map((type) => (
                <Pressable
                  key={type}
                  onPress={() => answer(type)}
                  accessibilityRole="button"
                  accessibilityLabel={pieceName(type, promoting.color)}
                  testID={`chess-promote-${type}`}
                  style={({ pressed }) => [{ width: cell, height: cell, alignItems: 'center', justifyContent: 'center' }, pressed && styles.choicePressed]}
                >
                  <PieceArt type={type} color={promoting.color} size={cell * 0.9} />
                </Pressable>
              ))}
            </View>
          </View>
        )}
        {children}
      </View>
    </Animated.View>
  );
};

const styles = StyleSheet.create({
  frame: {
    direction: 'ltr', // the a-file is on White's left in every language
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 14,
    backgroundColor: '#1A2A3F',
    borderWidth: 1,
    borderColor: 'rgba(148, 190, 220, 0.22)',
  },
  squares: { ...StyleSheet.absoluteFill, overflow: 'hidden', borderRadius: 8 },
  square: { position: 'absolute', alignItems: 'center', justifyContent: 'center' },
  last: { backgroundColor: 'rgba(31, 199, 230, 0.42)' },
  picked: { backgroundColor: 'rgba(255, 212, 94, 0.62)' },
  over: { backgroundColor: 'rgba(18, 200, 234, 0.55)' },
  none: {},
  coord: { position: 'absolute', fontWeight: '700' },
  dot: { backgroundColor: 'rgba(9, 38, 56, 0.34)' },
  capture: { borderColor: 'rgba(9, 38, 56, 0.4)' },
  check: { position: 'absolute', alignItems: 'center', justifyContent: 'center' },
  checkRing: { position: 'absolute', width: '96%', height: '96%', backgroundColor: 'rgba(240, 50, 65, 0.5)' },
  checkCore: { width: '66%', height: '66%', backgroundColor: 'rgba(255, 40, 55, 0.85)' },
  promotion: { backgroundColor: 'rgba(8, 18, 28, 0.5)', zIndex: 8 },
  choices: { position: 'absolute', borderRadius: 10, overflow: 'hidden', backgroundColor: '#F4F8FB', elevation: 12 },
  choicePressed: { backgroundColor: '#B9ECF7' },
});
