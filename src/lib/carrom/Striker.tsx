import React, { memo, useEffect, useMemo, useState } from 'react';
import { Animated, Easing, StyleSheet } from 'react-native';
import { nativeValue, placeStyle, useBodyStyle, useEnter } from './Piece';
import { halfOf, PieceArt } from './PieceArt';
import { onScreen, type Motion } from './flight';
import { BASE_Y, SIZE } from './physics';
import type { AimStore } from './aim';

/** From one place of the other player's striker to the next. */
export const GLIDE_MS = 120;

interface Props {
  store: AimStore;
  /** Whose line it stands on. */
  seat: number;
  unit: number;
  turned: boolean;
  motion?: Motion;
  still: boolean;
}

/** The striker: on the line of whoever plays, where the store says, and off with the shot. */
export const Striker: React.FC<Props> = memo(({ store, seat, unit, turned, motion, still }) => {
  const at = useState(() => nativeValue(store.get().x))[0];
  const enter = useEnter(still);
  const body = useBodyStyle(enter, motion);

  // Moved without drawing anything again: a finger on the slider is fast.
  useEffect(() => {
    let last = store.get().x;
    at.setValue(last);
    return store.subscribe(() => {
      const { x, mine } = store.get();
      if (x === last) return;
      last = x;
      if (mine || still) at.setValue(x);
      else Animated.timing(at, { toValue: x, duration: GLIDE_MS, easing: Easing.out(Easing.quad), useNativeDriver: true }).start();
    });
  }, [at, store, still]);

  const size = halfOf('s') * 2 * unit;
  const place = useMemo(() => {
    if (motion) return placeStyle(motion.x, motion.y);
    const view = { unit, turned };
    const [left] = onScreen(0, 0, view);
    const [right] = onScreen(SIZE, 0, view);
    return placeStyle(at.interpolate({ inputRange: [0, SIZE], outputRange: [left, right] }), onScreen(0, BASE_Y[seat], view)[1]);
  }, [at, motion, seat, turned, unit]);
  return (
    <Animated.View pointerEvents="none" testID="carrom-striker" style={[styles.body, { width: size, height: size, left: -size / 2, top: -size / 2 }, place]}>
      <Animated.View style={body}>
        <PieceArt kind="s" size={size} />
      </Animated.View>
    </Animated.View>
  );
});
Striker.displayName = 'Striker';

const styles = StyleSheet.create({
  body: { position: 'absolute' },
});
