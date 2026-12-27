// Is the app lock screen (components/AppLock.tsx) up right now?
// Things that open by themselves (the share sheet, a screen share request,
// shake-to-talk) wait for it: they are modals and would open on top of it.
import { useSyncExternalStore } from 'react';

let shown = false;
// Whether to lock is only known a moment after the app starts or comes back.
let decided = false;
const listeners = new Set<() => void>();
const changed = () => [...listeners].forEach(listener => listener());

export const setAppLockShown = (value: boolean): void => {
  if (shown === value) return;
  shown = value;
  changed();
};

/** false from the moment the app is left, until it is known whether it locks. */
export const setAppLockDecided = (value: boolean): void => {
  if (decided === value) return;
  decided = value;
  changed();
};

/** Not locked, and not about to be. */
export const isAppLockClear = (): boolean => decided && !shown;

export const subscribeAppLockState = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};
const getShown = () => shown;

export const useAppLockShown = (): boolean =>
  useSyncExternalStore(subscribeAppLockState, getShown, getShown);
