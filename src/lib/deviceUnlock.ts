// Ask for the phone's own lock (Face ID, Touch ID, fingerprint, or the
// device PIN / pattern / passcode) before showing something private.
//
// This is a local gate: it proves someone unlocked *this phone*; nothing is
// sent to the server. When the phone has no lock set up, or the installed
// build predates the native module, there is nothing to check against and
// the call resolves true, so the app behaves exactly as it did before.
import { AppState, Platform } from 'react-native';

export type DeviceUnlockCode = 'cancelled' | 'failed' | 'lockout';

export class DeviceUnlockError extends Error {
  code: DeviceUnlockCode;
  constructor(code: DeviceUnlockCode, message: string) {
    super(message);
    this.name = 'DeviceUnlockError';
    this.code = code;
  }
}

type LocalAuth = typeof import('expo-local-authentication');

// Loaded lazily: an over-the-air JS update can land on a build that doesn't
// have the native module yet, and a top-level import would crash there.
let cached: LocalAuth | null | undefined;
const loadLocalAuth = (): LocalAuth | null => {
  if (cached !== undefined) return cached;
  try {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const { requireOptionalNativeModule } = require('expo');
    cached = requireOptionalNativeModule('ExpoLocalAuthentication')
      ? (require('expo-local-authentication') as LocalAuth)
      : null;
  } catch {
    cached = null;
  }
  return cached;
};

/** True when the phone has a lock (biometric or PIN) we can ask for. */
export const isDeviceUnlockAvailable = async (): Promise<boolean> => {
  if (Platform.OS === 'web') return false;
  const auth = loadLocalAuth();
  if (!auth) return false;
  try {
    const level = await auth.getEnrolledLevelAsync();
    return level !== auth.SecurityLevel.NONE;
  } catch {
    return false;
  }
};

// The system prompt briefly moves the app out of "active" (Face ID sheet,
// Android's PIN screen). Wait for it to come back so a screen that closes
// itself when the app leaves the foreground doesn't see that late event.
const waitUntilActive = (timeoutMs = 1500) =>
  new Promise<void>(resolve => {
    if (AppState.currentState === 'active') {
      resolve();
      return;
    }
    const timer = setTimeout(done, timeoutMs);
    const sub = AppState.addEventListener('change', state => {
      if (state === 'active') done();
    });
    function done() {
      clearTimeout(timer);
      sub.remove();
      resolve();
    }
  });

let pending: Promise<true> | null = null;

/**
 * Resolves true once the phone's owner is verified (or when there is no lock
 * to check). Rejects with DeviceUnlockError when the prompt is cancelled or
 * fails. Concurrent calls share one prompt.
 */
export const requireDeviceUnlock = (
  promptMessage = 'Unlock to continue',
): Promise<true> => {
  if (pending) return pending;
  pending = (async (): Promise<true> => {
    if (!(await isDeviceUnlockAvailable())) return true;
    const auth = loadLocalAuth() as LocalAuth;
    let result: Awaited<ReturnType<LocalAuth['authenticateAsync']>>;
    try {
      result = await auth.authenticateAsync({
        promptMessage,
        cancelLabel: 'Cancel',
        // Let people use the device PIN / passcode if biometrics fail.
        disableDeviceFallback: false,
      });
    } catch {
      throw new DeviceUnlockError('failed', "Couldn't use your phone's lock");
    }
    await waitUntilActive();
    if (result.success) return true;
    const error = (result as { error?: string }).error;
    if (
      error === 'user_cancel' ||
      error === 'system_cancel' ||
      error === 'app_cancel'
    ) {
      throw new DeviceUnlockError('cancelled', 'Unlock was cancelled');
    }
    if (error === 'lockout') {
      throw new DeviceUnlockError(
        'lockout',
        'Too many attempts. Unlock your phone with its PIN, then try again.',
      );
    }
    throw new DeviceUnlockError('failed', "Your phone didn't confirm it was you");
  })().finally(() => {
    pending = null;
  });
  return pending;
};

/**
 * For sensitive actions: asks for the phone's lock and resolves whether the
 * action may go ahead. A cancelled prompt resolves false quietly; any other
 * failure is passed to onError so the screen can show it.
 */
export const confirmWithDeviceLock = async (
  promptMessage: string,
  onError?: (message: string) => void,
): Promise<boolean> => {
  try {
    await requireDeviceUnlock(promptMessage);
    return true;
  } catch (error: any) {
    if (error?.code !== 'cancelled') {
      onError?.(error?.message || "Couldn't verify it's you on this phone.");
    }
    return false;
  }
};
