import { Animated } from 'react-native';
import { SIZE } from './physics';
import type { Simulation, Spot } from './types';

/** A pocketed piece shrinks and sinks in this time. */
export const SINK_MS = 160;
const RING_MS = 170; // the ring around the pocket; the feed stops the clock 180 ms after the last piece
/** Every point is looked at in every frame by the phone's animation code. */
export const MOST_POINTS = 160;

type Point = [time: number, x: number, y: number];
export interface Path {
  times: number[];
  xs: number[];
  ys: number[];
}

/** How the board lies on the screen: points on the screen for each unit, turned for the player at the top. */
export interface View2D {
  unit: number;
  turned: boolean;
}
export const onScreen = (x: number, y: number, { unit, turned }: View2D): Spot => (turned ? [(SIZE - x) * unit, (SIZE - y) * unit] : [x * unit, y * unit]);

/** How far a piece would be off at the time of `p` when it went straight from `a` to `b`. */
const offLine = (p: Point, a: Point, b: Point) => {
  const part = (p[0] - a[0]) / (b[0] - a[0]);
  return Math.hypot(a[1] + (b[1] - a[1]) * part - p[1], a[2] + (b[2] - a[2]) * part - p[2]);
};

/** The points that are needed to stay within `slack` of the whole path all the time. */
const needed = (points: Point[], slack: number) => {
  const keep = new Set([0, points.length - 1]);
  const spans: Spot[] = [[0, points.length - 1]];
  while (spans.length) {
    const [from, to] = spans.pop() as Spot;
    let worst = slack;
    let at = -1;
    for (let i = from + 1; i < to; i += 1) {
      const off = offLine(points[i], points[from], points[to]);
      if (off > worst) {
        worst = off;
        at = i;
      }
    }
    if (at < 0) continue;
    keep.add(at);
    spans.push([from, at], [at, to]);
  }
  return points.filter((_, i) => keep.has(i));
};

/**
 * A track of physics.js ([ms, x, y, ms, x, y, ...]) as an animation can follow
 * it: times that only go up, at least two points and at most `most`. Points on
 * a straight and steady part go first, so the corners stay. `then` is one more
 * place to go to after the end.
 */
export const pathOf = (track: number[], view: View2D, { then, most = MOST_POINTS }: { then?: { x: number; y: number; ms: number }; most?: number } = {}): Path => {
  const points: Point[] = [];
  const add = (time: number, x: number, y: number) => {
    if (points.length && time <= points[points.length - 1][0]) return;
    points.push([time, ...onScreen(x, y, view)]);
  };
  for (let i = 0; i + 2 < track.length; i += 3) add(track[i], track[i + 1], track[i + 2]);
  if (then) add(track[track.length - 3] + then.ms, then.x, then.y);
  if (points.length === 1) points.push([points[0][0] + 1, points[0][1], points[0][2]]);
  // A third of a point on the screen can't be seen.
  let slack = 0.3;
  let kept = needed(points, slack);
  while (kept.length > Math.max(2, most)) {
    slack *= 1.5;
    kept = needed(points, slack);
  }
  return { times: kept.map((p) => p[0]), xs: kept.map((p) => p[1]), ys: kept.map((p) => p[2]) };
};

type Moving = Animated.AnimatedInterpolation<number>;
/** What moves one body during a shot. `scale` and `opacity` only when it falls. */
export interface Motion {
  x: Moving;
  y: Moving;
  scale?: Moving;
  opacity?: Moving;
}
export interface Fall {
  key: string;
  /** The pocket, on the screen. */
  x: number;
  y: number;
  scale: Moving;
  opacity: Moving;
}

/**
 * A shot as animations of one clock (milliseconds since the shot). The phone's
 * own animation code runs the clock, so nothing here is done frame by frame.
 */
export const flightOf = (sim: Pick<Simulation, 'tracks' | 'events'>, clock: Animated.Value, view: View2D) => {
  const at = (inputRange: number[], outputRange: number[]) => clock.interpolate({ inputRange, outputRange, extrapolate: 'clamp' });
  const pockets = new Map(sim.events.filter((event) => event.type === 'pocket').map((event) => [event.a, event]));
  const motions: Record<number, Motion> = {};
  Object.entries(sim.tracks).forEach(([key, track]) => {
    const pocket = pockets.get(Number(key));
    const path = pathOf(track, view, pocket ? { then: { x: pocket.x, y: pocket.y, ms: SINK_MS * 0.6 } } : {});
    motions[Number(key)] = {
      x: at(path.times, path.xs),
      y: at(path.times, path.ys),
      ...(pocket
        ? {
            scale: at([pocket.t, pocket.t + SINK_MS], [1, 0.3]),
            opacity: at([pocket.t, pocket.t + SINK_MS * 0.5, pocket.t + SINK_MS], [1, 0.85, 0]),
          }
        : {}),
    };
  });
  const falls: Fall[] = [...pockets.values()].map((event) => {
    const [x, y] = onScreen(event.x, event.y, view);
    return {
      key: `${event.a}`,
      x,
      y,
      scale: at([event.t, event.t + RING_MS], [0.7, 1.75]),
      opacity: at([event.t - 1, event.t, event.t + RING_MS], [0, 0.9, 0]),
    };
  });
  return { motions, falls };
};
