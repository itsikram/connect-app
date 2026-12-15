/**
 * "Repeat playlist" for the Media Player screen and its pop-out: after the
 * last song the list starts again from the first one. On unless it is turned
 * off, and remembered.
 */
import { useSyncExternalStore } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';

const STORAGE_KEY = 'mediaPlayerRepeat';

let repeat = true;
let loaded = false;
let chosen = false;
const listeners = new Set<() => void>();

const emit = () => listeners.forEach(listener => listener());

function load() {
  if (loaded) return;
  loaded = true;
  AsyncStorage.getItem(STORAGE_KEY)
    .then(saved => {
      // Leave it alone if the user already switched meanwhile.
      if (chosen || saved !== 'off') return;
      repeat = false;
      emit();
    })
    .catch(() => {});
}

export function getRepeatPlaylist() {
  load();
  return repeat;
}

export function setRepeatPlaylist(next: boolean) {
  chosen = true;
  if (next === repeat) return;
  repeat = next;
  emit();
  AsyncStorage.setItem(STORAGE_KEY, next ? 'on' : 'off').catch(() => {});
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  load();
  return () => {
    listeners.delete(listener);
  };
};

export const useRepeatPlaylist = (): boolean => useSyncExternalStore(subscribe, () => repeat);
