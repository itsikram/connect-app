import { BASE_MAX_X, BASE_MIN_X, BASE_Y, MAX_POWER, SIZE, STRIKER_R, aimLine, nearestFree, wholeAim } from './physics';
import type { Aim, AimEvent, Spot } from './types';

/** A pull of this part of the board's width is a shot of full power. */
export const FULL_PULL = 0.42;
/** A pull shorter than this part of a full one is no shot. */
export const LEAST_PULL = 0.06;
/** Less power than this on the bar, and the shot is off. */
export const LEAST_POWER = LEAST_PULL * MAX_POWER;
/** This close to the striker a finger points nowhere. */
const NEAR = STRIKER_R * 1.5;
const SEND_EVERY_MS = 90;
const SEND_AGAIN_MS = 300;

/**
 * The shot a pull stands for: the other way, like a slingshot. `dx`, `dy` are
 * how far the finger went, `width` the width of the board in the same unit;
 * `turned` when the board is turned for the player at the top.
 */
export const aimFrom = ({ dx, dy, width, turned }: { dx: number; dy: number; width: number; turned: boolean }): Aim | null => {
  const pull = Math.hypot(dx, dy) / (width * FULL_PULL);
  if (!(pull >= LEAST_PULL)) return null;
  const way = turned ? 1 : -1;
  const aim = wholeAim(dx * way, dy * way);
  return aim && { ...aim, power: Math.min(MAX_POWER, Math.round(pull * MAX_POWER)) };
};

/** A way to shoot, without the power. */
export type Way = Pick<Aim, 'dx' | 'dy'>;

/** From the striker at `x` towards a spot on the board; null when that is too near to say. */
export const wayTo = (seat: number, x: number, [toX, toY]: Spot, near = NEAR): Way | null => {
  const dx = toX - x;
  const dy = toY - BASE_Y[seat];
  return Math.hypot(dx, dy) < near ? null : wholeAim(dx, dy);
};

/** The same way, turned a little: clockwise as seen, for either side of the board. */
export const turnWay = ({ dx, dy }: Way, degrees: number): Way => {
  const a = (degrees * Math.PI) / 180;
  return wholeAim(dx * Math.cos(a) - dy * Math.sin(a), dx * Math.sin(a) + dy * Math.cos(a)) || { dx, dy };
};

/** Where the striker meets something. Moved along its line it goes on aiming there. */
export const pinOf = (pieces: (Spot | null)[], seat: number, x: number, way: Way): Spot => {
  const meet = aimLine(pieces, seat, { x, ...way });
  return [meet.x, meet.y];
};

/** The next free place `step` units further along the line; `x` itself when there is none. */
export const stepAlong = (pieces: (Spot | null)[], seat: number, x: number, step: number) => {
  // A piece in the way is jumped over.
  for (let to = x + step; to >= BASE_MIN_X && to <= BASE_MAX_X; to += step) {
    const free = nearestFree(pieces, seat, to);
    if (free !== null && (free - x) * step > 0) return free;
  }
  const end = nearestFree(pieces, seat, step > 0 ? BASE_MAX_X : BASE_MIN_X);
  return end !== null && (end - x) * step > 0 ? end : x;
};

export interface AimView {
  /** Where the striker stands on the line of whoever plays. */
  x: number;
  aim: Aim | null;
  /** This player's own finger moves it: no gliding, and the ghost shows. */
  mine: boolean;
  /** What the aim is kept on while the striker is moved. */
  pin: Spot | null;
  /** Goes up with every change by the player's hand: time to look closely. */
  look: number;
  /** A finger is on the board. */
  held: boolean;
}

/**
 * The striker's place and the aim, outside of React's state: a finger moves
 * them many times a second, and only the striker, the line and the slider may
 * be drawn again then, never the pieces.
 */
export const createAimStore = () => {
  let now: AimView = { x: SIZE / 2, aim: null, mine: true, pin: null, look: 0, held: false };
  const listeners = new Set<() => void>();
  return {
    get: () => now,
    set: (next: Partial<AimView>) => {
      const view = { ...now, ...next };
      if ((Object.keys(next) as (keyof AimView)[]).every((key) => view[key] === now[key])) return;
      now = view;
      listeners.forEach((listener) => listener());
    },
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
};
export type AimStore = ReturnType<typeof createAimStore>;

/**
 * Passes the aim on to the other player: at most every 90 ms, and always the
 * last one. That goes twice, because any single one may get lost on its way.
 */
export const createAimSender = (send: (view: Pick<AimEvent, 'x' | 'dx' | 'dy' | 'power'>) => void, now = () => Date.now()) => {
  let last = -Infinity;
  let waiting: Pick<AimView, 'x' | 'aim'> | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let again: ReturnType<typeof setTimeout> | undefined;
  const sendNow = ({ x, aim }: Pick<AimView, 'x' | 'aim'>) => {
    last = now();
    // Without any power it would count as no aim at all.
    send({ x, ...(aim ? { ...aim, power: Math.max(1, aim.power) } : {}) });
  };
  const go = (view: Pick<AimView, 'x' | 'aim'>) => {
    sendNow(view);
    again = setTimeout(() => sendNow(view), SEND_AGAIN_MS);
  };
  const stop = () => {
    clearTimeout(again);
    if (timer) clearTimeout(timer);
    timer = null;
    waiting = null;
  };
  return {
    push(view: Pick<AimView, 'x' | 'aim'>) {
      clearTimeout(again);
      waiting = view;
      if (timer) return;
      const left = last + SEND_EVERY_MS - now();
      if (left <= 0) {
        waiting = null;
        go(view);
        return;
      }
      timer = setTimeout(() => {
        timer = null;
        const next = waiting;
        waiting = null;
        if (next) go(next);
      }, left);
    },
    /** The shot is off: what still waits must not show up as the next aim. */
    stop,
  };
};
