import React, { memo, useEffect, useMemo, useState } from 'react';
import { Animated, Easing, StyleSheet } from 'react-native';
import { halfOf, PieceArt } from './PieceArt';
import type { Motion } from './flight';
import type { PieceKind } from './types';

/**
 * A number the phone's own animation code holds from the start. Once that code
 * has moved a view, React Native ignores plain numbers for the same part of its
 * style: a piece would stay drawn where its last shot took it when a shot is
 * refused, the board turns or a new game begins. So whatever moves in a shot is
 * always given as a value like this, also while it lies still.
 */
export const nativeValue = (value: number) => new Animated.Value(value, { useNativeDriver: true });

type BodyStyle = React.ComponentProps<typeof Animated.View>['style'];
/** A body's place, or its way during a shot. */
export const placeStyle = (x: Animated.Value | Motion['x'], y: number | Animated.Value | Motion['y']): BodyStyle => ({ transform: [{ translateX: x }, { translateY: y }] });

/** What a body shows of a fall and of its arrival, on top of its place. */
export const useBodyStyle = (enter: Animated.Value, motion?: Motion) =>
  useMemo(() => {
    const seen = enter.interpolate({ inputRange: [0, 0.5], outputRange: [0, 1], extrapolate: 'clamp' });
    const land = enter.interpolate({ inputRange: [0, 1], outputRange: [1.7, 1] });
    return {
      opacity: motion?.opacity ? Animated.multiply(seen, motion.opacity) : seen,
      transform: [{ scale: land }, ...(motion?.scale ? [{ scale: motion.scale }] : [])],
    };
  }, [enter, motion]);

/** 0 -> 1 once, when a body comes on the board. */
export const useEnter = (still: boolean, delay = 0) => {
  const enter = useState(() => nativeValue(still ? 1 : 0))[0];
  useEffect(() => {
    if (still) return;
    Animated.timing(enter, { toValue: 1, duration: 320, delay, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return enter;
};

interface Props {
  id: number;
  kind: PieceKind;
  /** Its middle, in points on the screen. */
  x: number;
  y: number;
  unit: number;
  /** Its way during the shot on screen; the same object for as long as the shot lasts. */
  motion?: Motion;
  /** How it comes on the board: after so many milliseconds, or `still`: simply there. */
  delay: number;
  still: boolean;
}

const PieceView: React.FC<Props> = ({ id, kind, x, y, unit, motion, delay, still }) => {
  const enter = useEnter(still, delay);
  const body = useBodyStyle(enter, motion);
  const size = halfOf(kind) * 2 * unit;
  const rest = useMemo(() => placeStyle(nativeValue(x), nativeValue(y)), [x, y]);
  const place = useMemo(() => (motion ? placeStyle(motion.x, motion.y) : rest), [motion, rest]);
  return (
    <Animated.View pointerEvents="none" testID={`carrom-piece-${id}`} style={[styles.body, { width: size, height: size, left: -size / 2, top: -size / 2 }, place]}>
      <Animated.View style={body}>
        <PieceArt kind={kind} size={size} />
      </Animated.View>
    </Animated.View>
  );
};

/**
 * A piece. It is drawn again only when it has a new place or starts to move:
 * with 19 of them on the board that is what keeps a shot smooth. (How it came
 * on the board counts only once.)
 */
export const Piece = memo(PieceView, (was, now) => was.x === now.x && was.y === now.y && was.unit === now.unit && was.motion === now.motion);

const styles = StyleSheet.create({
  body: { position: 'absolute' },
});
