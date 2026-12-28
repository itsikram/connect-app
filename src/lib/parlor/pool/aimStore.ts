// The aim, outside of React's state: a finger changes it many times a second,
// and only the stick, the guide, the cue ball and the power bar are drawn again.
import { useSyncExternalStore } from 'react';

export interface Aim {
  /** 0 and 0: nothing to show. */
  dx: number;
  dy: number;
  power: number;
  top: number;
  side: number;
  /** Where the cue ball is put when it is in hand. */
  x: number | null;
  y: number | null;
  call: number | null;
}

export const NO_AIM: Aim = { dx: 0, dy: 0, power: 0, top: 0, side: 0, x: null, y: null, call: null };

export const createAimStore = () => {
  let now = NO_AIM;
  const listeners = new Set<() => void>();
  return {
    get: () => now,
    set: (next: Partial<Aim>) => {
      if ((Object.keys(next) as (keyof Aim)[]).every((key) => next[key] === now[key])) return;
      now = { ...now, ...next };
      listeners.forEach((listener) => listener());
    },
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
  };
};
export type AimStore = ReturnType<typeof createAimStore>;

export const useAim = (store: AimStore) => useSyncExternalStore(store.subscribe, store.get, store.get);

const SEND_EVERY_MS = 90;
const SEND_AGAIN_MS = 300;

/** What is sent to the other player: only what is set. */
export const aimMessage = (aim: Aim) => {
  const message: Record<string, number> = { dx: aim.dx, dy: aim.dy, power: aim.power, top: aim.top, side: aim.side };
  if (aim.x !== null && aim.y !== null) Object.assign(message, { x: aim.x, y: aim.y });
  if (aim.call !== null) message.call = aim.call;
  return message;
};

/** At most one every 90 ms, always ending with the last one, which goes twice as any one may get lost. */
export const createAimSender = (store: AimStore, send: (aim: Record<string, number>) => void) => {
  let last = -Infinity;
  let waiting: ReturnType<typeof setTimeout> | null = null;
  let again: ReturnType<typeof setTimeout> | undefined;
  const go = () => {
    waiting = null;
    last = Date.now();
    const aim = store.get();
    if (!aim.dx && !aim.dy) return;
    send(aimMessage(aim));
    again = setTimeout(() => send(aimMessage(aim)), SEND_AGAIN_MS);
  };
  const push = () => {
    clearTimeout(again);
    if (waiting) return;
    const left = last + SEND_EVERY_MS - Date.now();
    if (left <= 0) go();
    else waiting = setTimeout(go, left);
  };
  const unsubscribe = store.subscribe(push);
  push();
  return () => {
    unsubscribe();
    clearTimeout(again);
    if (waiting) clearTimeout(waiting);
  };
};
