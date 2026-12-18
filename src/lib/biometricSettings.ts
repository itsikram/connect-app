// "Unlock with fingerprint / face" (Settings → Account → This phone). On unless
// it was turned off. Kept on this phone only, like the app lock: fingerprints
// belong to the device, not the account. lib/deviceSecurity.ts reads it for
// every place that asks for the phone's lock.
import AsyncStorage from '@react-native-async-storage/async-storage';

const KEY = 'connect.biometricUnlock.off';

let current: boolean | null = null;

export const getBiometricUnlockEnabled = async (): Promise<boolean> => {
  if (current !== null) return current;
  try {
    current = (await AsyncStorage.getItem(KEY)) !== '1';
  } catch {
    // Not remembered, so the next question reads it again.
    return true;
  }
  return current;
};

/** Rejects, changing nothing, when the choice could not be saved. */
export const setBiometricUnlockEnabled = async (enabled: boolean): Promise<void> => {
  if (enabled) await AsyncStorage.removeItem(KEY);
  else await AsyncStorage.setItem(KEY, '1');
  current = enabled;
};
