import React, { memo, useEffect, useRef } from 'react';
import { Animated, Easing, StyleSheet, TouchableOpacity, View } from 'react-native';
import Svg, { Circle, Defs, Ellipse, LinearGradient, Path, Stop } from 'react-native-svg';
import ProfileImage from '../../components/ProfileImage';
import { SEAT_THEME } from './constants';

/** Where a token stands: waiting in its yard, on the track, or finished in the centre. */
export type TokenPlace = 'yard' | 'track' | 'done';

// The pin is drawn on a 100 x 122 grid with its tip at the bottom centre. Its
// head is wide, so the player's photo can fill it.
const PIN_RATIO = 1.22;
const HEAD_Y = 48;
const PIN_PATH = 'M50 118 C 50 118 6 88 6 48 A 44 44 0 1 1 94 48 C 94 88 50 118 50 118 Z';
// Across the photo, as a part of the pin's width. What is left of the head is a
// white line and the player's colour around it.
const FACE = 0.69;

/** One token: a glossy map-pin in the player's colour. */
export const TokenArt = memo(function TokenArt({
  seat,
  width,
  plain = false,
}: {
  seat: number;
  width: number;
  /** Leave the middle empty (a photo goes on top). */
  plain?: boolean;
}) {
  const theme = SEAT_THEME[seat] || SEAT_THEME[0];
  const id = `ludoPin${seat}`;
  return (
    <Svg width={width} height={width * PIN_RATIO} viewBox="0 0 100 122">
      <Defs>
        <LinearGradient id={id} x1="0.15" y1="0" x2="0.85" y2="1">
          <Stop offset="0" stopColor={theme.light} />
          <Stop offset="0.5" stopColor={theme.base} />
          <Stop offset="1" stopColor={theme.dark} />
        </LinearGradient>
      </Defs>
      {/* A soft edge, so the white outline shows on a white square and on another token. */}
      <Path d={PIN_PATH} fill="none" stroke="rgba(10,16,28,0.22)" strokeWidth={7.5} strokeLinejoin="round" />
      <Path d={PIN_PATH} fill={`url(#${id})`} stroke="#FFFFFF" strokeWidth={4} strokeLinejoin="round" />
      <Circle cx={50} cy={HEAD_Y} r={plain ? 36.5 : 24} fill="#FFFFFF" />
      {plain ? null : <Circle cx={50} cy={HEAD_Y} r={13.5} fill={theme.dark} />}
      {plain ? null : (
        <Ellipse cx={30} cy={23} rx={13} ry={6} fill="rgba(255,255,255,0.5)" transform="rotate(-38 30 23)" />
      )}
    </Svg>
  );
});

interface TokenViewProps {
  tokenId: string;
  /** Top-left corner of the token's square on the board, in pixels. */
  x: number;
  y: number;
  /** Side of that square (about one board cell). */
  size: number;
  /** Board corner, which decides the colour. */
  seat: number;
  place: TokenPlace;
  avatar?: string | null;
  canMove: boolean;
  zIndex: number;
  stepMs: number;
  /** Smaller when several tokens share a square. */
  scale?: number;
  /** Shared 0..1 loop that makes movable tokens breathe together. */
  pulse: Animated.Value;
  /** Size of the board: when it changes, tokens are simply put in their new place. */
  board?: number;
  reduceMotion?: boolean;
  onSelect: () => void;
}

/**
 * A token on the board. It hops from square to square, leaps out of its yard,
 * spins back when captured, and bobs over a pulsing ring while it can move.
 */
export const TokenView = memo(function TokenView({
  tokenId,
  x,
  y,
  size,
  seat,
  place,
  avatar,
  canMove,
  zIndex,
  stepMs,
  scale = 1,
  pulse,
  board = 0,
  reduceMotion = false,
  onSelect,
}: TokenViewProps) {
  const offset = useRef(new Animated.ValueXY({ x: 0, y: 0 })).current;
  const hop = useRef(new Animated.Value(0)).current; // a step: small arc
  const leap = useRef(new Animated.Value(0)).current; // leaving or returning to the yard: big arc
  const spin = useRef(new Animated.Value(0)).current; // captured: tumbles home
  const squash = useRef(new Animated.Value(0)).current; // landing
  const last = useRef({ x, y, place, board });

  useEffect(() => {
    const previous = last.current;
    const dx = previous.x - x;
    const dy = previous.y - y;
    last.current = { x, y, place, board };
    if (previous.board !== board) {
      [offset, hop, leap, spin, squash].forEach((value) => value.stopAnimation());
      offset.setValue({ x: 0, y: 0 });
      [hop, leap, spin, squash].forEach((value) => value.setValue(0));
      return;
    }
    if (!dx && !dy) return;
    const captured = place === 'yard' && previous.place === 'track';
    const leaving = place === 'track' && previous.place === 'yard';
    const finishing = place === 'done' && previous.place !== 'done';
    const duration = captured ? 520 : leaving ? 300 : finishing ? 380 : Math.max(90, Math.min(stepMs, 170));
    offset.setValue({ x: dx, y: dy });
    hop.setValue(0);
    leap.setValue(0);
    spin.setValue(0);
    squash.setValue(0);
    const glide = Animated.timing(offset, {
      toValue: { x: 0, y: 0 },
      duration,
      easing: captured ? Easing.inOut(Easing.cubic) : Easing.inOut(Easing.quad),
      useNativeDriver: true,
    });
    if (reduceMotion) {
      glide.start();
      return;
    }
    const arc = captured || leaving ? leap : hop;
    const moves: Animated.CompositeAnimation[] = [
      glide,
      Animated.sequence([
        Animated.timing(arc, { toValue: 1, duration: duration * 0.48, easing: Easing.out(Easing.quad), useNativeDriver: true }),
        Animated.timing(arc, { toValue: 0, duration: duration * 0.52, easing: Easing.in(Easing.quad), useNativeDriver: true }),
      ]),
    ];
    if (captured) {
      moves.push(Animated.timing(spin, { toValue: 1, duration, easing: Easing.out(Easing.quad), useNativeDriver: true }));
    }
    Animated.parallel(moves).start(({ finished }) => {
      if (!finished) return;
      squash.setValue(1);
      Animated.spring(squash, { toValue: 0, friction: 4, tension: 240, useNativeDriver: true }).start();
    });
  }, [x, y, place, board, stepMs, reduceMotion, offset, hop, leap, spin, squash]);

  const done = place === 'done';
  // Taller than its square, so the head stands over the square above.
  const pinW = size * (done ? 0.88 : 1.1) * scale;
  const pinH = pinW * PIN_RATIO;
  // The tip stands a little below the middle of the square.
  const baseY = size * (done ? 0.95 : 0.9);
  const pinLeft = (size - pinW) / 2;
  const pinTop = baseY - pinH;
  const ring = size * 1.02;
  const face = pinW * FACE;

  return (
    <TouchableOpacity
      testID={tokenId}
      activeOpacity={0.8}
      onPress={onSelect}
      disabled={!canMove}
      hitSlop={canMove ? { top: size * 0.45, bottom: size * 0.2, left: size * 0.2, right: size * 0.2 } : undefined}
      accessibilityLabel={canMove ? 'Move this token' : undefined}
      style={{ position: 'absolute', left: x, top: y, width: size, height: size, zIndex }}
    >
      <Animated.View
        pointerEvents="none"
        style={[StyleSheet.absoluteFill, { transform: [{ translateX: offset.x }, { translateY: offset.y }] }]}
      >
        {canMove ? (
          <Animated.View
            style={[
              styles.ring,
              {
                width: ring,
                height: ring,
                borderRadius: ring / 2,
                left: (size - ring) / 2,
                top: baseY - ring * 0.62,
                borderColor: '#FFFFFF',
                backgroundColor: (SEAT_THEME[seat] || SEAT_THEME[0]).light,
                opacity: pulse.interpolate({ inputRange: [0, 1], outputRange: [0.75, 0.2] }),
                transform: [{ scale: pulse.interpolate({ inputRange: [0, 1], outputRange: [0.72, 1.18] }) }],
              },
            ]}
          />
        ) : null}
        {done ? null : (
          <Animated.View
            style={[
              styles.shadow,
              {
                width: pinW * 0.62,
                height: pinW * 0.24,
                left: (size - pinW * 0.62) / 2,
                top: baseY - pinW * 0.14,
                transform: [
                  { scale: hop.interpolate({ inputRange: [0, 1], outputRange: [1, 0.7] }) },
                  { scale: leap.interpolate({ inputRange: [0, 1], outputRange: [1, 0.45] }) },
                ],
              },
            ]}
          />
        )}
        <Animated.View
          style={{
            position: 'absolute',
            left: pinLeft,
            top: pinTop,
            width: pinW,
            height: pinH,
            transform: [
              { translateY: hop.interpolate({ inputRange: [0, 1], outputRange: [0, -size * 0.42] }) },
              { translateY: leap.interpolate({ inputRange: [0, 1], outputRange: [0, -size * 1.15] }) },
              ...(canMove && !reduceMotion
                ? [{ translateY: pulse.interpolate({ inputRange: [0, 1], outputRange: [0, -size * 0.13] }) }]
                : []),
              { translateY: squash.interpolate({ inputRange: [0, 1], outputRange: [0, pinH * 0.07] }) },
              { rotate: spin.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '-360deg'] }) },
              { scaleX: squash.interpolate({ inputRange: [0, 1], outputRange: [1, 1.14] }) },
              { scaleY: squash.interpolate({ inputRange: [0, 1], outputRange: [1, 0.86] }) },
            ],
          }}
        >
          <TokenArt seat={seat} width={pinW} plain={Boolean(avatar)} />
          {avatar ? (
            <View
              style={{
                position: 'absolute',
                left: (pinW - face) / 2,
                top: pinW * (HEAD_Y / 100) - face / 2,
                width: face,
                height: face,
                borderRadius: face / 2,
                overflow: 'hidden',
              }}
            >
              <ProfileImage uri={avatar} pixelSize={Math.round(face * 3)} style={{ width: face, height: face, borderRadius: face / 2 }} />
            </View>
          ) : null}
        </Animated.View>
      </Animated.View>
    </TouchableOpacity>
  );
});

const styles = StyleSheet.create({
  ring: { position: 'absolute', borderWidth: 2 },
  shadow: { position: 'absolute', borderRadius: 999, backgroundColor: 'rgba(10, 16, 28, 0.32)' },
});
