/**
 * Listening settings of the Media Player: shuffle, repeat one song and
 * playback speed. Remembered on this device. "Repeat playlist" stays in
 * playerRepeat.ts because the pop-out player shares it.
 */
import { useSyncExternalStore } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';

const STORAGE_KEY = 'mediaPlayerSettings';

export const PLAYBACK_RATES = [0.5, 0.75, 1, 1.25, 1.5, 2] as const;

export type PlayerSettings = {
  shuffle: boolean;
  repeatOne: boolean;
  rate: number;
};

const DEFAULTS: PlayerSettings = { shuffle: false, repeatOne: false, rate: 1 };

let settings: PlayerSettings = DEFAULTS;
let loaded = false;
let changed = false;
const listeners = new Set<() => void>();

const emit = () => listeners.forEach(listener => listener());

const cleanRate = (value: unknown) => {
  const rate = Number(value);
  return (PLAYBACK_RATES as readonly number[]).includes(rate) ? rate : 1;
};

function load() {
  if (loaded) return;
  loaded = true;
  AsyncStorage.getItem(STORAGE_KEY)
    .then(raw => {
      // Leave it alone if the user already changed something meanwhile.
      if (!raw || changed) return;
      const saved = JSON.parse(raw) || {};
      settings = {
        shuffle: saved.shuffle === true,
        repeatOne: saved.repeatOne === true,
        rate: cleanRate(saved.rate),
      };
      emit();
    })
    .catch(() => {});
}

export function setPlayerSettings(patch: Partial<PlayerSettings>) {
  const next = { ...settings, ...patch };
  next.rate = cleanRate(next.rate);
  if (
    next.shuffle === settings.shuffle &&
    next.repeatOne === settings.repeatOne &&
    next.rate === settings.rate
  ) {
    return;
  }
  changed = true;
  settings = next;
  emit();
  AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(next)).catch(() => {});
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  load();
  return () => {
    listeners.delete(listener);
  };
};

export const usePlayerSettings = (): PlayerSettings =>
  useSyncExternalStore(subscribe, () => settings);

/** "1×", "1.25×", "0.5×". */
export const formatRate = (rate: number) => `${rate}×`;

/**
 * A play order for shuffle: every index once, in random order, starting with
 * `first` so the song playing now does not jump.
 */
export function makeShuffleOrder(length: number, first: number): number[] {
  const rest: number[] = [];
  for (let i = 0; i < length; i += 1) if (i !== first) rest.push(i);
  for (let i = rest.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [rest[i], rest[j]] = [rest[j], rest[i]];
  }
  return first >= 0 && first < length ? [first, ...rest] : rest;
}

/**
 * Index `step` songs away from `current` (1 = next, -1 = previous), in list
 * order or in `order` when shuffling. Returns -1 past either end unless `wrap`.
 */
export function stepIndex(
  length: number,
  current: number,
  step: number,
  wrap: boolean,
  order?: number[] | null,
): number {
  if (length <= 0) return -1;
  const useOrder = order && order.length === length ? order : null;
  const position = useOrder ? Math.max(0, useOrder.indexOf(current)) : current;
  let next = position + step;
  if (next < 0 || next >= length) {
    if (!wrap) return -1;
    next = ((next % length) + length) % length;
  }
  return useOrder ? useOrder[next] : next;
}

/**
 * Like stepIndex, passing over the songs that can't play (still downloading).
 * -1 when there is none left.
 */
export function stepToPlayable(
  length: number,
  current: number,
  step: number,
  wrap: boolean,
  order: number[] | null | undefined,
  canPlay: (index: number) => boolean,
): number {
  let next = current;
  for (let passed = 0; passed < length; passed += 1) {
    next = stepIndex(length, next, step, wrap, order);
    if (next < 0 || canPlay(next)) return next;
  }
  return -1;
}
