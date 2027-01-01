import AsyncStorage from '@react-native-async-storage/async-storage';
import { useSyncExternalStore } from 'react';
import type { BugReport } from './reportText';

/* The bug button: on or off on this phone, where it stands, and how to call it. */
const ON_KEY = 'connect_bug_button';
const PLACE_KEY = 'connect_bug_button_place';

export type ButtonPlace = { side: 'left' | 'right'; y: number };
type State = { on: boolean; place: ButtonPlace };

let state: State = { on: false, place: { side: 'right', y: 0.62 } };
let loading: Promise<void> | null = null;
const listeners = new Set<() => void>();
const set = (next: Partial<State>) => {
  state = { ...state, ...next };
  listeners.forEach(listener => listener());
};

const placeFrom = (json: string | null): ButtonPlace | null => {
  try {
    const place = JSON.parse(json || 'null');
    return place && Number.isFinite(place.y) ? { side: place.side === 'left' ? 'left' : 'right', y: place.y } : null;
  } catch {
    return null;
  }
};
const load = () => {
  loading =
    loading ||
    Promise.all([AsyncStorage.getItem(ON_KEY), AsyncStorage.getItem(PLACE_KEY)])
      .then(([on, place]) => set({ on: on === '1', place: placeFrom(place) || state.place }))
      .catch(() => {});
};
const keep = (key: string, value: string) => {
  AsyncStorage.setItem(key, value).catch(() => {});
};

const subscribe = (listener: () => void) => {
  load();
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};
const current = () => state;
export const useReporterState = () => useSyncExternalStore(subscribe, current, current);

export const setBugButtonOn = (on: boolean) => {
  set({ on });
  keep(ON_KEY, on ? '1' : '0');
};
export const keepButtonPlace = (place: ButtonPlace) => {
  set({ place });
  keep(PLACE_KEY, JSON.stringify(place));
};

export type BugRequest = { kind: 'video' | 'note' | 'choose' } | { kind: 'edit'; report: BugReport };
const requests = new Set<(request: BugRequest) => void>();
export const requestBugReport = (request: BugRequest) => requests.forEach(listener => listener(request));
export const onBugRequest = (listener: (request: BugRequest) => void) => {
  requests.add(listener);
  return () => {
    requests.delete(listener);
  };
};
