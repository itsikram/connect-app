// The balls. A finger never draws them again: only the cue ball in hand follows it.
import React, { memo } from 'react';
import { Animated, StyleSheet } from 'react-native';
import { useAim, type AimStore } from './aimStore';
import { BALL_UNITS, BallArt } from './art';
import type { Ball } from './engine';
import type { Motion } from './flight';
import { toScreen, type View2D } from './geometry';

const Body = ({ id, size, x, y, motion }: { id: number; size: number; x: number; y: number; motion?: Motion }) => (
  <Animated.View
    testID={`pool-ball-${id}`}
    style={[
      styles.ball,
      {
        left: -size / 2,
        top: -size / 2,
        width: size,
        height: size,
        opacity: motion?.opacity ?? 1,
        transform: [{ translateX: motion?.x ?? x }, { translateY: motion?.y ?? y }, { scale: motion?.scale ?? 1 }],
      },
    ]}
  >
    <BallArt id={id} size={size} />
  </Animated.View>
);

/** `flight` marks one shot: new views for each, as a phone keeps animated places on old ones. */
export const Balls = memo(({ balls, view, motions, flight, cue }: { balls: Ball[]; view: View2D; motions: Record<number, Motion> | null; flight: number; cue: boolean }) => (
  <>
    {balls.map((spot, id) => {
      if (!spot || (id === 0 && !cue)) return null;
      const [x, y] = toScreen(spot[0], spot[1], view);
      return <Body key={`${id}.${flight}`} id={id} size={BALL_UNITS * view.u} x={x} y={y} motion={motions?.[id]} />;
    })}
  </>
));
Balls.displayName = 'Balls';

/** The cue ball between shots: where it lies, or where it is being put. */
export const CueBall = memo(({ store, lies, view }: { store: AimStore; lies: Ball; view: View2D }) => {
  const aim = useAim(store);
  const spot = aim.x !== null && aim.y !== null ? [aim.x, aim.y] : lies;
  if (!spot) return null;
  const [x, y] = toScreen(spot[0], spot[1], view);
  return <Body id={0} size={BALL_UNITS * view.u} x={x} y={y} />;
});
CueBall.displayName = 'CueBall';

const styles = StyleSheet.create({ ball: { position: 'absolute' } });
