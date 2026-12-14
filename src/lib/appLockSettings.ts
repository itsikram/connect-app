// "Lock Connect with this phone's lock" (Settings → Account). Kept on this
// phone only: the device lock belongs to the device, not the account.
import AsyncStorage from '@react-native-async-storage/async-storage';

const KEY = 'connect.appLock.enabled';

type Listener = (enabled: boolean) => void;
const listeners = new Set<Listener>();
let current: boolean | null = null;

export const getAppLockEnabled = async (): Promise<boolean> => {
  if (current !== null) return current;
  try {
    current = (await AsyncStorage.getItem(KEY)) === '1';
  } catch {
    current = false;
  }
  return current;
};

/** Rejects, changing nothing, when the choice could not be saved. */
export const setAppLockEnabled = async (enabled: boolean): Promise<void> => {
  if (enabled) await AsyncStorage.setItem(KEY, '1');
  else await AsyncStorage.removeItem(KEY);
  current = enabled;
  listeners.forEach(listener => listener(enabled));
};

export const subscribeAppLock = (listener: Listener): (() => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};
