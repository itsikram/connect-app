import { useEffect, useState } from 'react';
import { AccessibilityInfo, Animated, Easing } from 'react-native';

/**
 * Small motion helpers shared by the moving reactions (components/post/ReactIcons)
 * and the moving icons (components/icons). Everything runs on the native driver
 * (transform and opacity only), so the JS thread does nothing while it plays.
 *
 * Key frames come from the website's scripts (make-reactions.py and
 * scripts/icons/motions.js): [time 0..1, { x, y, r, s, sx, sy, o }], eased in and
 * out between frames, the same curve as the website's CSS.
 */
export type Frame = [number, { x?: number; y?: number; r?: number; s?: number; sx?: number; sy?: number; o?: number }];
export type Motion = { dur: number; origin?: [number, number]; frames: Frame[] };

// ---- Less motion ---------------------------------------------------------------
let reduceMotion = false;
const listeners = new Set<(value: boolean) => void>();
let watching = false;
const watch = () => {
  if (watching) return;
  watching = true;
  AccessibilityInfo.isReduceMotionEnabled?.()
    .then((value) => {
      reduceMotion = !!value;
      listeners.forEach((listener) => listener(reduceMotion));
    })
    .catch(() => {});
  AccessibilityInfo.addEventListener?.('reduceMotionChanged', (value: boolean) => {
    reduceMotion = !!value;
    listeners.forEach((listener) => listener(reduceMotion));
  });
};

/** True while the phone is set to reduce motion ("Remove animations"). */
export const isReduceMotion = () => {
  watch();
  return reduceMotion;
};

export const useReduceMotion = () => {
  const [value, setValue] = useState(isReduceMotion);
  useEffect(() => {
    listeners.add(setValue);
    setValue(reduceMotion);
    return () => {
      listeners.delete(setValue);
    };
  }, []);
  return value;
};

// ---- Key frames to interpolations ------------------------------------------
const ease = Easing.bezier(0.42, 0, 0.58, 1);
const channelsOf = (frames: Frame[]) => {
  const keys = new Set(frames.flatMap(([, f]) => Object.keys(f)));
  return {
    x: keys.has('x'),
    y: keys.has('y'),
    r: keys.has('r'),
    sx: keys.has('s') || keys.has('sx'),
    sy: keys.has('s') || keys.has('sy'),
    o: keys.has('o'),
  };
};
const valueOf = (f: Frame[1], key: 'x' | 'y' | 'r' | 'sx' | 'sy' | 'o') => {
  if (key === 'sx') return f.sx ?? f.s ?? 1;
  if (key === 'sy') return f.sy ?? f.s ?? 1;
  if (key === 'o') return f.o ?? 1;
  return f[key] ?? 0;
};
/** The value of one channel at time t (0..1). */
const sample = (frames: Frame[], key: 'x' | 'y' | 'r' | 'sx' | 'sy' | 'o', t: number) => {
  for (let i = 1; i < frames.length; i += 1) {
    const [t1, f1] = frames[i];
    const [t0, f0] = frames[i - 1];
    if (t <= t1) {
      const k = t1 > t0 ? ease((t - t0) / (t1 - t0)) : 1;
      return valueOf(f0, key) + (valueOf(f1, key) - valueOf(f0, key)) * k;
    }
  }
  return valueOf(frames[frames.length - 1][1], key);
};

const cache = new Map<string, { inputs: number[]; t: number[] }>();
/** Sample times for a motion started `phase` of the way in (0..1). */
const timesOf = (frames: Frame[], phase: number) => {
  const key = `${JSON.stringify(frames)}|${phase}`;
  let hit = cache.get(key);
  if (!hit) {
    const marks = new Set<number>([0, 1]);
    frames.forEach(([t]) => marks.add((((t - phase) % 1) + 1) % 1));
    const sorted = [...marks].sort((a, b) => a - b);
    const inputs: number[] = [];
    sorted.forEach((t, i) => {
      if (i === 0) return inputs.push(t);
      const from = sorted[i - 1];
      // Six steps between frames are plenty for an eased curve this small.
      for (let step = 1; step <= 6; step += 1) inputs.push(from + ((t - from) * step) / 6);
      return undefined;
    });
    // Without a phase the motion runs 0..1 as written (a full turn ends at 360);
    // with one it wraps round, which is fine because loops end where they start.
    hit = { inputs, t: inputs.map((v) => (phase ? (v + phase) % 1 : v)) };
    cache.set(key, hit);
  }
  return hit;
};

/**
 * The transform (and opacity) of a part driven by `progress` (0 to 1).
 * `unit` turns key frame x and y into points; the part turns around its
 * transformOrigin, which the caller sets.
 */
export const motionStyle = (
  progress: Animated.Value,
  frames: Frame[],
  { unit = 1, phase = 0 }: { unit?: number; phase?: number } = {},
) => {
  const use = channelsOf(frames);
  const { inputs, t } = timesOf(frames, phase);
  const of = (key: 'x' | 'y' | 'r' | 'sx' | 'sy' | 'o', scale = 1) =>
    progress.interpolate({ inputRange: inputs, outputRange: t.map((time) => sample(frames, key, time) * scale) });
  const transform: any[] = [];
  if (use.x) transform.push({ translateX: of('x', unit) });
  if (use.y) transform.push({ translateY: of('y', unit) });
  if (use.r) {
    transform.push({
      rotate: progress.interpolate({ inputRange: inputs, outputRange: t.map((time) => `${sample(frames, 'r', time)}deg`) }),
    });
  }
  if (use.sx) transform.push({ scaleX: of('sx') });
  if (use.sy) transform.push({ scaleY: of('sy') });
  const style: any = { transform };
  if (use.o) style.opacity = of('o');
  return style;
};

/** Plays `progress` from 0 to 1 once (or for ever with `loop`). Returns a stop function. */
export const play = (progress: Animated.Value, ms: number, { loop = false, delay = 0 } = {}) => {
  progress.setValue(0);
  const run = Animated.timing(progress, {
    toValue: 1,
    duration: ms,
    delay,
    easing: Easing.linear,
    useNativeDriver: true,
  });
  const animation = loop ? Animated.loop(run) : run;
  animation.start();
  return () => animation.stop();
};

// ---- Things that are new on screen ---------------------------------------------
const seen = new Map<string, { at: number; fresh: boolean }>();
/**
 * Whether something seen for the first time just now counts as new: `candidate`
 * says if it could be (say, a message sent a moment ago). It stays new for a
 * few seconds, so a list that draws the row twice still shows it once, and
 * scrolling back to it later does not move it again.
 */
export const isFresh = (key: string, candidate: boolean, ms = 3000) => {
  const now = Date.now();
  let entry = seen.get(key);
  if (!entry) {
    entry = { at: now, fresh: candidate };
    seen.set(key, entry);
    if (seen.size > 4000) seen.delete(seen.keys().next().value as string);
  }
  return entry.fresh && now - entry.at < ms;
};
const taken = new Set<string>();
/** True the first time it is asked for a key, then false: something moves only once. */
export const takeOnce = (key: string) => {
  if (taken.has(key)) return false;
  taken.add(key);
  if (taken.size > 4000) taken.delete(taken.values().next().value as string);
  return true;
};
/** When this key was first asked about (ms since 1970). */
export const firstSeenAt = (key: string) => {
  isFresh(key, false);
  return seen.get(key)!.at;
};
