/**
 * Uses less internet on an iPhone while it is on mobile data.
 *
 * One answer for the whole app: isSavingData() / useDataSaver(). Videos then
 * wait to be played and load only a little ahead, pictures come smaller, and
 * video calls send a lighter picture. On Wi-Fi nothing changes.
 *
 * The person chooses in Settings › Storage › "Use less data" (kept on this
 * phone): on mobile data (the default), always, or off.
 *
 * iPhone only: elsewhere it is never started and always answers "no".
 */
import { useSyncExternalStore } from 'react';
import { Platform } from 'react-native';

export type DataSaverMode = 'mobile' | 'always' | 'off';

const STORAGE_KEY = 'connect.dataSaver';
/** How far ahead of the picture a video may load while saving. */
export const SAVING_BUFFER_SECONDS = 12;
/** A repeating video nobody touches stops after this many times while saving. */
export const SAVING_MAX_ROUNDS = 3;

let mode: DataSaverMode = 'mobile';
let modeChosen = false;
/** Mobile data, a phone's hotspot, or Low Data Mode is on. */
let costly = false;
let saving = false;
let started = false;
const listeners = new Set<() => void>();

const cleanMode = (value: unknown): DataSaverMode =>
  value === 'always' || value === 'off' ? value : 'mobile';

export const dataSaverAvailable = () => Platform.OS === 'ios';

function update() {
  const next = started && (mode === 'always' || (mode === 'mobile' && costly));
  if (next === saving) return;
  saving = next;
  listeners.forEach(listener => listener());
}

/** What the system says about the connection, from our own module or NetInfo. */
export function isCostly(net: any): boolean {
  if (!net) return false;
  if (net.expensive === true || net.constrained === true) return true;
  return net.type === 'cellular' || net.details?.isConnectionExpensive === true;
}

function setConnection(net: any) {
  costly = isCostly(net);
  update();
}

/**
 * Starts watching the connection (index.js, once). The native parts are loaded
 * here, not at import: pictures ask this file for their size on every platform.
 */
export function startDataSaver() {
  if (started || !dataSaverAvailable()) return;
  started = true;

  try {
    const AsyncStorage = require('@react-native-async-storage/async-storage').default;
    AsyncStorage.getItem(STORAGE_KEY)
      .then((saved: string | null) => {
        if (modeChosen) return;
        mode = cleanMode(saved);
        update();
        listeners.forEach(listener => listener());
      })
      .catch(() => {});
  } catch {
    // The default stands.
  }

  // Our module also knows a phone's hotspot and Low Data Mode; NetInfo on an
  // iPhone only knows mobile data. Builds without the module, and Expo Go,
  // use NetInfo.
  try {
    const native = require('expo-modules-core').requireOptionalNativeModule('ConnectDataUse');
    if (native) {
      native.addListener('onChange', setConnection);
      setConnection(native.getState());
      return;
    }
  } catch {
    // NetInfo below.
  }
  try {
    require('@react-native-community/netinfo').default.addEventListener(setConnection);
  } catch {
    // Not known: nothing is saved unless the person chose "Always".
  }
}

/** True while the app should use as little internet as it can. */
export const isSavingData = () => saving;

export function subscribeDataSaver(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export const useDataSaver = () => useSyncExternalStore(subscribeDataSaver, isSavingData);

const getMode = () => mode;
export const useDataSaverMode = () => useSyncExternalStore(subscribeDataSaver, getMode);

export function setDataSaverMode(next: DataSaverMode) {
  modeChosen = true;
  mode = cleanMode(next);
  update();
  listeners.forEach(listener => listener());
  try {
    const AsyncStorage = require('@react-native-async-storage/async-storage').default;
    AsyncStorage.setItem(STORAGE_KEY, mode).catch(() => {});
  } catch {
    // Still used until the app closes.
  }
}

/**
 * Counts how often a repeating video has played to its end, from the player's
 * status updates. True once it has had enough while saving data: a phone left
 * on the Videos screen must not play (and maybe load) one video for ever.
 */
export function createRoundCounter() {
  let last = 0;
  let rounds = 0;
  return {
    reset() {
      last = 0;
      rounds = 0;
    },
    tick(status: any): boolean {
      if (!status?.isPlaying) return false;
      const at = Number(status.positionMillis) || 0;
      const length = Number(status.durationMillis) || 0;
      // Back at the start from near the end: a new round, not a seek.
      if (length > 0 && last > length * 0.7 && at < length * 0.3) rounds += 1;
      last = at;
      if (!saving || rounds < SAVING_MAX_ROUNDS) return false;
      rounds = 0;
      return true;
    },
  };
}

/** For tests. */
export function resetDataSaver() {
  mode = 'mobile';
  modeChosen = false;
  costly = false;
  saving = false;
  started = false;
}
