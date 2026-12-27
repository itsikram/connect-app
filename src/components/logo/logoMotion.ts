import { BALL_R, FAR, LETTERS, MAIN, STUB } from './logoArt';

// How the logo moves. Every movement is a plain function of time in seconds;
// it is sampled into an interpolation, so the native driver can play springs
// and bounces from one linear clock. Lengths are in the logo's 100-unit grid.

export interface Track {
  inputRange: number[];
  outputRange: number[];
}

/** The entrance. A loading logo plays the same one faster. */
export const INTRO_S = 2.8;
export const BUSY_INTRO_S = 1.3;
export const LOOP_S = 5.4;
export const BUSY_LOOP_S = 2.4;

const clamp = (x: number) => Math.min(1, Math.max(0, x));
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
/** 0 before `from`, 1 after `to`. */
const part = (t: number, from: number, to: number) => clamp((t - from) / (to - from));
/** Rises between a and b, falls between c and d. */
const fade = (t: number, a: number, b: number, c: number, d: number) =>
  clamp(Math.min((t - a) / (b - a), (d - t) / (d - c)));
const easeCubic = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const easeSine = (t: number) => 0.5 - 0.5 * Math.cos(Math.PI * t);
const easeOut = (t: number) => 1 - Math.pow(1 - t, 3);
/** 0 to 1 with a natural overshoot. */
const spring = (t: number, speed: number, damping: number) => {
  if (t <= 0) return 0;
  const w = speed * Math.sqrt(1 - damping * damping);
  return (
    1 -
    Math.exp(-damping * speed * t) *
      (Math.cos(w * t) + ((damping * speed) / w) * Math.sin(w * t))
  );
};
/** A hit that swings back to rest. */
const kick = (t: number, amount: number, speed = 17, damping = 0.3) =>
  t <= 0 ? 0 : amount * Math.exp(-damping * speed * t) * Math.sin(speed * t);

const sampler =
  (total: number) =>
  (from: number, to: number, fn: (t: number) => number, steps = 24): Track => {
    const inputRange: number[] = [];
    const outputRange: number[] = [];
    for (let i = 0; i <= steps; i += 1) {
      const t = from + ((to - from) * i) / steps;
      inputRange.push(t / total);
      outputRange.push(fn(t));
    }
    return { inputRange, outputRange };
  };

export const direction = (to: { x: number; y: number }) => {
  const dx = to.x - MAIN.x;
  const dy = to.y - MAIN.y;
  const length = Math.hypot(dx, dy);
  return { dx, dy, length, ux: dx / length, uy: dy / length, angle: (Math.atan2(dy, dx) * 180) / Math.PI };
};
export const TO_FAR = direction(FAR);
export const TO_STUB = direction(STUB);

/** Where the sweep that draws the ring begins: top left. */
export const SWEEP_FROM = -45;

const buildIntro = () => {
  const s = sampler(INTRO_S);
  const sweep = (t: number) => easeCubic(part(t, 0.12, 1.12));
  const farOut = (t: number) => spring(t - 0.86, 12.5, 0.52);
  const push = (t: number) => kick(t - 0.86, -2.3, 13, 0.34);
  const pull = (t: number) => kick(t - 1.08, -1.5, 13, 0.34);
  return {
    faceScale: s(0, 0.9, t => mix(0.35, 1, spring(t, 13, 0.68))),
    faceOpacity: s(0, 0.12, t => t / 0.12, 1),
    // The ring is drawn by two half windows, one after the other.
    firstHalf: s(0.12, 0.62, t => -180 + 360 * Math.min(0.5, sweep(t)), 16),
    secondHalf: s(0.62, 1.12, t => -180 + 360 * Math.max(0, sweep(t) - 0.5), 16),
    secondOpacity: s(0.61, 0.62, t => part(t, 0.61, 0.62), 1),
    sweepOpacity: s(1.2, 1.22, t => 1 - part(t, 1.2, 1.22), 1),
    ringOpacity: s(1.14, 1.16, t => part(t, 1.14, 1.16), 1),
    cometRotate: s(0.1, 1.7, t => -134.3 + 361.4 * sweep(t) + 46 * easeOut(part(t, 1, 1.7)), 40),
    cometOpacity: s(0.14, 1.55, t => fade(t, 0.14, 0.3, 1, 1.55), 12),
    mainScale: s(0.46, 1.4, t => Math.max(0.001, spring(t - 0.46, 15, 0.5))),
    mainOpacity: s(0.46, 0.51, t => part(t, 0.46, 0.51), 1),
    farX: s(0.86, 1.9, t => (farOut(t) - 1) * TO_FAR.dx),
    farY: s(0.86, 1.9, t => (farOut(t) - 1) * TO_FAR.dy),
    farScale: s(0.86, 1.12, t => mix(0.55, 1, easeOut(part(t, 0.86, 1.12))), 8),
    farOpacity: s(0.86, 0.87, t => part(t, 0.86, 0.87), 1),
    linkScale: s(0.86, 1.9, t => Math.max(0.001, farOut(t))),
    linkOpacity: s(0.87, 0.9, t => part(t, 0.87, 0.9), 1),
    stubScale: s(1.08, 2, t => Math.max(0.001, spring(t - 1.08, 13.5, 0.55))),
    stubOpacity: s(1.09, 1.12, t => part(t, 1.09, 1.12), 1),
    // The main dot recoils as it throws each link out.
    recoilX: s(0.86, 2.1, t => push(t) * TO_FAR.ux + pull(t) * TO_STUB.ux, 30),
    recoilY: s(0.86, 2.1, t => push(t) * TO_FAR.uy + pull(t) * TO_STUB.uy, 30),
    rippleScale: s(1.02, 1.82, t => mix(1, 1.9, easeOut(part(t, 1.02, 1.82))), 10),
    rippleOpacity: s(1.02, 1.82, t => 0.8 * fade(t, 1.02, 1.07, 1.07, 1.82), 16),
    letters: LETTERS.map((_, i) => {
      const start = 1.2 + i * 0.05;
      return {
        y: s(start, start + 0.7, t => 18 * (1 - spring(t - start, 13, 0.74)), 18),
        opacity: s(start, start + 0.06, t => part(t, start, start + 0.06), 1),
      };
    }),
    shine: s(1.95, 2.75, t => mix(-50, 120, easeSine(part(t, 1.95, 2.75))), 10),
  };
};

const buildLoop = (busy: boolean) => {
  const total = busy ? BUSY_LOOP_S : LOOP_S;
  const s = sampler(total);
  const [go, hit, back, home] = busy
    ? [[0.1, 0.52], 0.5, [1.3, 1.72], 1.7]
    : [[0.2, 0.66], 0.64, [1.3, 1.76], 1.74];
  const out = [1.86, 2.24];
  const beat = busy ? 0.11 : 0.13;
  const start = busy ? 0 : 0.1;
  const run = (length: number, [from, to]: number[], end: number, reverse = false) => ({
    x: s(from, to, t => {
      const p = easeSine(part(t, from, to));
      return mix(BALL_R - 4, length - end, reverse ? 1 - p : p);
    }, 10),
    opacity: s(from, to, t => fade(t, from, from + 0.03, to - 0.03, to), 14),
  });
  const ripple = (from: number, scaleTo: number, length: number, strength: number) => ({
    scale: s(from, from + length, t => mix(1, scaleTo, easeOut(part(t, from, from + length))), 10),
    opacity: s(from, from + length, t => strength * fade(t, from, from + 0.05, from + 0.05, from + length), 16),
  });
  // One turn of the clock, returning to rest with no jump at either end.
  const turn = (t: number) => (2 * Math.PI * t) / total;
  const shimmer = busy ? [0.25, 1.45] : [3.7, 4.9];
  return {
    mainBeat: s(0, total, t => 1 + kick(t - start, beat) + kick(t - home, beat * 1.1) + (busy ? kick(t + total - home, beat * 1.1) : 0), busy ? 60 : 110),
    farBeat: s(hit, hit + 1.6, t => 1 + kick(t - hit, beat * 1.25) + kick(t - 1.2, beat * 0.7), 44),
    signalOut: run(TO_FAR.length, go, BALL_R - 4),
    signalBack: run(TO_FAR.length, back, BALL_R - 4, true),
    signalStub: run(TO_STUB.length, out, 0),
    farRipple: ripple(hit, 1.62, 0.8, 0.8),
    mainRipple: ripple(home, 1.62, busy ? 0.66 : 0.8, 0.7),
    stubRipple: ripple(out[1] - 0.04, 3, 0.8, 1),
    float: s(0, total, t => (-(busy ? 0.55 : 1) * (1 - Math.cos(turn(t)))) / 2, 20),
    sway: s(0, total, t => (busy ? 1.1 : 1.7) * Math.pow(Math.sin(turn(t)), 3), 28),
    shimmer: s(shimmer[0], shimmer[1], t => mix(-30, 104, easeSine(part(t, shimmer[0], shimmer[1]))), 14),
    // Loading: two turns, a little faster and slower within each.
    trail: s(0, total, t => -90 + (720 * t) / total + 26 * Math.sin((4 * Math.PI * t) / total), 48),
    cometRotate: s(2.3, 4.1, t => -150 + 390 * easeSine(part(t, 2.3, 4.1)), 20),
    cometOpacity: s(2.35, 4.05, t => fade(t, 2.35, 2.7, 3.65, 4.05), 10),
  };
};

export const INTRO = buildIntro();
export const LOOP = buildLoop(false);
export const BUSY_LOOP = buildLoop(true);
