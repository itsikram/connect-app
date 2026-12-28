import { useEffect, useState } from 'react';

/** On by itself; the switch is in Settings › Privacy and stays on this phone. */
export const useLanAllowed = () => {
  const [allowed, setAllowed] = useState(lanAllowed.value());
  useEffect(() => lanAllowed.subscribe(() => setAllowed(lanAllowed.value())), []);
  return allowed;
};

/** As written in Settings › Privacy and in the header search. */
export const LAN_SETTING_LABEL = 'Works without internet';
const KEY = 'connect.nearbyWithoutInternet';
const listeners = new Set<() => void>();
let value: boolean | null = null;
export const lanAllowed = {
  /** null until it is known. */
  value: () => value,
  subscribe(fn: () => void) {
    listeners.add(fn);
    return () => void listeners.delete(fn);
  },
  async load() {
    if (value !== null) return;
    const { default: AsyncStorage } = await import('@react-native-async-storage/async-storage');
    const kept = await AsyncStorage.getItem(KEY).catch(() => null);
    if (value !== null) return;
    value = kept !== 'off';
    listeners.forEach((fn) => fn());
  },
  set(on: boolean) {
    value = on;
    listeners.forEach((fn) => fn());
    void import('@react-native-async-storage/async-storage').then(({ default: AsyncStorage }) => AsyncStorage.setItem(KEY, on ? 'on' : 'off')).catch(() => {});
  },
};
