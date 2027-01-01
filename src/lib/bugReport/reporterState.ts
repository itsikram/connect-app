import AsyncStorage from '@react-native-async-storage/async-storage';
import { useSyncExternalStore } from 'react';
import api from '../api';
import type { BugReport } from './reportText';

/*
 * The bug button: who gets it, on or off on this phone, where it stands, and
 * how to call it. The people are chosen in the admin panel (Settings > Bug
 * button). For them it is on until they hide it; nobody else sees any of it.
 * Same as the website's src/bugReport/reporterState.js.
 */
const ALLOWED_KEY = 'connect_bug_button_for'; // the last account seen on the list
const ON_KEY = 'connect_bug_button';
const PLACE_KEY = 'connect_bug_button_place';
const ASK_AGAIN_MS = 5 * 60 * 1000;

export type ButtonPlace = { side: 'left' | 'right'; y: number };
type State = { allowed: boolean; on: boolean; place: ButtonPlace };

let state: State = { allowed: false, on: false, place: { side: 'right', y: 0.62 } };
let loading: Promise<void> | null = null;
let hidden = false;
let lastAllowed = '';
let account = '';
let askedAt = 0;
const listeners = new Set<() => void>();
const set = (next: Partial<Omit<State, 'on'>>) => {
  state = { ...state, ...next };
  state.on = state.allowed && !hidden;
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
    Promise.all([AsyncStorage.getItem(ON_KEY), AsyncStorage.getItem(PLACE_KEY), AsyncStorage.getItem(ALLOWED_KEY)])
      .then(([on, place, allowedFor]) => {
        hidden = on === '0';
        lastAllowed = allowedFor || '';
        set({ place: placeFrom(place) || state.place });
      })
      .catch(() => {});
  return loading;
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
  hidden = !on;
  set({});
  keep(ON_KEY, on ? '1' : '0');
};

/** Asks the server about the signed-in account; without an answer the last one stands. */
export const checkBugAccess = async (again = false) => {
  const asked = account;
  if (!asked || (!again && Date.now() - askedAt < ASK_AGAIN_MS)) return;
  askedAt = Date.now();
  try {
    const { data } = await api.get('/bug-reports/access');
    if (asked !== account || typeof data?.allowed !== 'boolean') return;
    if (data.allowed || lastAllowed === asked) {
      lastAllowed = data.allowed ? asked : '';
      keep(ALLOWED_KEY, lastAllowed);
    }
    set({ allowed: data.allowed });
  } catch {
    if (asked === account) askedAt = 0;
  }
};

export const setReporterAccount = async (id: string) => {
  if (id === account) return;
  account = id;
  set({ allowed: false });
  await load();
  if (id !== account) return;
  set({ allowed: Boolean(id) && lastAllowed === id });
  await checkBugAccess(true);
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
