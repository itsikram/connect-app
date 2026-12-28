// A simulated shot as animations of one clock, run by the phone's own animation code.
import { Animated } from 'react-native';
import { pathOf } from '../../carrom/flight';
import type { Simulation } from './engine';
import { toScreen, type View2D } from './geometry';

/** The cue goes forward before the balls start. */
export const LEAD_MS = 130;
/** A pocketed ball shrinks away in this time. */
export const SINK_MS = 160;

export interface Motion {
  x: Animated.AnimatedInterpolation<number>;
  y: Animated.AnimatedInterpolation<number>;
  scale?: Animated.AnimatedInterpolation<number>;
  opacity?: Animated.AnimatedInterpolation<number>;
}

export const flightOf = (sim: Simulation, clock: Animated.Value, view: View2D) => {
  const at = (inputRange: number[], outputRange: number[]) => clock.interpolate({ inputRange, outputRange, extrapolate: 'clamp' });
  const motions: Record<number, Motion> = {};
  Object.entries(sim.tracks).forEach(([key, track]) => {
    const id = Number(key);
    const screen: number[] = [];
    for (let i = 0; i + 2 < track.length; i += 3) screen.push(track[i] + LEAD_MS, ...toScreen(track[i + 1], track[i + 2], view));
    const path = pathOf(screen, { unit: 1, turned: false });
    const fall = sim.events.find((event) => event.type === 'pocket' && event.a === id);
    motions[id] = { x: at(path.times, path.xs), y: at(path.times, path.ys) };
    if (fall) {
      const t = fall.t + LEAD_MS;
      motions[id].scale = at([t, t + SINK_MS], [1, 0.4]);
      motions[id].opacity = at([t, t + SINK_MS * 0.5, t + SINK_MS], [1, 0.8, 0]);
    }
  });
  return motions;
};
