import { BASE_MAX_X, BASE_MIN_X, MAX_POWER, SIZE, nearestFree, wholeAim } from './physics';
import type { Aim, AimEvent, Spot } from './types';

/** A pull of this part of the board's width is a shot of full power. */
export const FULL_PULL = 0.42;
/** A pull shorter than this part of a full one is no shot. */
export const LEAST_PULL = 0.06;
const SEND_EVERY_MS = 90;
const SEND_AGAIN_MS = 300;

/**
 * The shot a pull stands for: the other way, like a slingshot. `dx`, `dy` are
 * how far the finger went, `width` the width of the board in the same unit;
 * `turned` when the board is turned for the player at the top.
 */
export const aimFrom = ({ dx, dy, width, seat, turned }: { dx: number; dy: number; width: number; seat: number; turned: boolean }): Aim | null => {
  const pull = Math.hypot(dx, dy) / (width * FULL_PULL);
  if (!(pull >= LEAST_PULL)) return null;
  const way = turned ? 1 : -1;
  const aim = wholeAim(seat, dx * way, dy * way);
  return aim && { ...aim, power: Math.min(MAX_POWER, Math.round(pull * MAX_POWER)) };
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
}

/**
 * The striker's place and the aim, outside of React's state: a finger moves
 * them many times a second, and only the striker, the line and the slider may
 * be drawn again then, never the pieces.
 */
export const createAimStore = () => {
  let now: AimView = { x: SIZE / 2, aim: null, mine: true };
  const listeners = new Set<() => void>();
  return {
    get: () => now,
    set: (next: Partial<AimView>) => {
      const view = { ...now, ...next };
      if (view.x === now.x && view.aim === now.aim && view.mine === now.mine) return;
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
  let waiting: AimView | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let again: ReturnType<typeof setTimeout> | undefined;
  const sendNow = ({ x, aim }: AimView) => {
    last = now();
    send({ x, ...(aim || {}) });
  };
  const go = (view: AimView) => {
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
    push(view: AimView) {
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
