/**
 * Media player mode: "video", or "audio" with the cover art in its place.
 * Shared by the Media Player screen and its pop-out, and remembered.
 */
import { useSyncExternalStore } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';

export type PlayerMode = 'audio' | 'video';

const STORAGE_KEY = 'mediaPlayerMode';

let mode: PlayerMode = 'video';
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
      if (chosen || (saved !== 'audio' && saved !== 'video')) return;
      mode = saved;
      emit();
    })
    .catch(() => {});
}

export function setPlayerMode(next: PlayerMode) {
  chosen = true;
  if (next === mode) return;
  mode = next;
  emit();
  AsyncStorage.setItem(STORAGE_KEY, next).catch(() => {});
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  load();
  return () => {
    listeners.delete(listener);
  };
};

export const usePlayerMode = (): PlayerMode => useSyncExternalStore(subscribe, () => mode);
