// Is the app lock screen (components/AppLock.tsx) up right now?
// Things that open by themselves (the share sheet, a screen share request,
// shake-to-talk) wait for it: they are modals and would open on top of it.
import { useSyncExternalStore } from 'react';

let shown = false;
const listeners = new Set<() => void>();

export const setAppLockShown = (value: boolean): void => {
  if (shown === value) return;
  shown = value;
  listeners.forEach(listener => listener());
};

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};
const getShown = () => shown;

export const useAppLockShown = (): boolean =>
  useSyncExternalStore(subscribe, getShown, getShown);
