// Device security: the phone's own lock (fingerprint, face, PIN, pattern or
// password) guards secure messages, device sign-in, account changes and, when
// turned on, the whole app (components/AppLock.tsx).
//
// On Android the prompt is the phone's own and opens straight on the
// fingerprint or face sensor (android/.../security/DirectUnlockModule.kt), with
// the PIN, pattern or password one tap away. Settings → Account → "Unlock with
// fingerprint" turns the sensor off for all of these at once
// (lib/biometricSettings.ts). iPhones already start with Face ID / Touch ID.
//
// Device sign-in (server: utils/deviceCredentials.js): after the user turns it
// on, the server hands this device a random secret once. It lives in the
// phone's secure storage (Android Keystore / iOS Keychain, this device only)
// and is only read back after the phone's lock has been passed.
import { Alert, AppState, Linking, NativeModules, Platform } from 'react-native';
import * as LocalAuthentication from 'expo-local-authentication';
import * as SecureStore from 'expo-secure-store';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { getBiometricUnlockEnabled } from './biometricSettings';

const DEVICE_ID_KEY = 'connect.deviceId';
const DEVICE_LOGIN_KEY = 'connect.deviceLogin';

const STORE_OPTIONS: SecureStore.SecureStoreOptions = {
  keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
};

export type DeviceSecurityStatus = {
  /** The platform has a lock API at all (not web). */
  supported: boolean;
  /** Some lock is set up: biometrics, PIN, pattern or password. */
  hasLock: boolean;
  /** The phone has a fingerprint or face reader apps can use. */
  hasBiometricHardware: boolean;
  /** A fingerprint / face is enrolled (not just a PIN). */
  hasBiometrics: boolean;
  /** What the reader reads, for "Unlock with ...". */
  biometricName: 'fingerprint' | 'face';
  /** The setting "Unlock with fingerprint" can be offered here. */
  canChooseBiometrics: boolean;
  /** Connect asks for the fingerprint / face first (enrolled and not turned off). */
  usesBiometrics: boolean;
  /** What Connect will ask for: "Fingerprint", "Face ID", "Screen lock", ... */
  label: string;
  /** Ionicons name for the label. */
  icon: 'finger-print' | 'scan' | 'lock-closed';
};

// A flat shape: the app compiles without strictNullChecks, where a
// discriminated union on `ok` doesn't narrow.
export type DeviceAuthFailure =
  | 'cancelled'
  | 'no_lock'
  | 'unavailable'
  | 'lockout'
  | 'failed';
export type DeviceAuthResult = {
  ok: boolean;
  /** Set when ok is false. */
  reason?: DeviceAuthFailure;
  message?: string;
};

export type SavedDeviceLogin = {
  credentialId: string;
  secret: string;
  userId: string;
  firstName?: string;
  surname?: string;
};

const NOT_SUPPORTED: DeviceSecurityStatus = {
  supported: false,
  hasLock: false,
  hasBiometricHardware: false,
  hasBiometrics: false,
  biometricName: 'fingerprint',
  canChooseBiometrics: false,
  usesBiometrics: false,
  label: 'Screen lock',
  icon: 'lock-closed',
};

type DirectUnlock = {
  authenticate(
    title: string,
    biometrics: boolean,
    screenLockLabel: string,
  ): Promise<{ success: boolean; error?: string }>;
  cancel(): void;
};

/** Android's own prompt without a library in between; Android 9 and newer. */
const directUnlock = (): DirectUnlock | null =>
  Platform.OS === 'android' && Number(Platform.Version) >= 28
    ? NativeModules.DirectUnlock || null
    : null;

export async function getDeviceSecurityStatus(): Promise<DeviceSecurityStatus> {
  if (Platform.OS === 'web') return NOT_SUPPORTED;
  try {
    const [hasHardware, enrolled, level, types, wanted] = await Promise.all([
      LocalAuthentication.hasHardwareAsync(),
      LocalAuthentication.isEnrolledAsync(),
      LocalAuthentication.getEnrolledLevelAsync(),
      LocalAuthentication.supportedAuthenticationTypesAsync(),
      getBiometricUnlockEnabled(),
    ]);
    const hasBiometrics = hasHardware && enrolled;
    const hasLock = level !== LocalAuthentication.SecurityLevel.NONE || hasBiometrics;
    const { AuthenticationType } = LocalAuthentication;
    const ios = Platform.OS === 'ios';
    const canChooseBiometrics = directUnlock() !== null;
    const usesBiometrics = hasBiometrics && (wanted || !canChooseBiometrics);
    const readsFingerprint = types.includes(AuthenticationType.FINGERPRINT);
    const readsFace = types.includes(AuthenticationType.FACIAL_RECOGNITION);
    let label = 'Screen lock';
    let icon: DeviceSecurityStatus['icon'] = 'lock-closed';
    if (usesBiometrics && readsFingerprint) {
      label = ios ? 'Touch ID' : 'Fingerprint';
      icon = 'finger-print';
    } else if (usesBiometrics && readsFace) {
      label = ios ? 'Face ID' : 'Face unlock';
      icon = 'scan';
    } else if (ios && hasLock) {
      label = 'Passcode';
    }
    return {
      supported: true,
      hasLock,
      hasBiometricHardware: hasHardware,
      hasBiometrics,
      biometricName: readsFace && !readsFingerprint ? 'face' : 'fingerprint',
      canChooseBiometrics,
      usesBiometrics,
      label,
      icon,
    };
  } catch (error) {
    console.warn('[device-security] status check failed:', (error as Error)?.message);
    return NOT_SUPPORTED;
  }
}

// One unlock covers the next few secure actions (e.g. two secure messages
// read back to back). Leaving the app ends it.
let lastUnlockAt = 0;
/** Ends the "unlocked a moment ago" window (logout, leaving the app). */
export function forgetRecentUnlock() {
  lastUnlockAt = 0;
}
AppState.addEventListener('change', state => {
  if (state !== 'active') forgetRecentUnlock();
});

// The unlock being asked for right now, if any.
let pendingUnlock: Promise<DeviceAuthResult> | null = null;

/**
 * Asks for the phone's lock: fingerprint or face first (unless turned off in
 * Settings), with PIN / pattern / password instead. `reuseWithinMs` skips the
 * prompt when the user unlocked that recently in this app session.
 */
export function authenticateWithDevice(
  promptMessage: string,
  options: { reuseWithinMs?: number } = {},
): Promise<DeviceAuthResult> {
  const attempt = askForDeviceLock(promptMessage, options);
  if (!pendingUnlock) {
    pendingUnlock = attempt;
    attempt.finally(() => {
      pendingUnlock = null;
    });
  }
  return attempt;
}

/**
 * Whether the phone's lock was passed in the last `withinMs`. A prompt that is
 * still closing counts: on older Android the PIN screen is another app, so
 * Connect comes back to the front at about the moment the answer arrives.
 */
export async function passedDeviceLockWithin(withinMs: number): Promise<boolean> {
  if (pendingUnlock) {
    await Promise.race([
      pendingUnlock,
      new Promise<void>(resolve => setTimeout(resolve, 1500)),
    ]);
  }
  return Date.now() - lastUnlockAt < withinMs;
}

/**
 * Takes the lock prompt off the screen, e.g. when a call starts ringing. The
 * attempt then ends as cancelled. Android only: iOS has no way to do it.
 */
export function dismissDevicePrompt() {
  if (Platform.OS !== 'android' || !pendingUnlock) return;
  const direct = directUnlock();
  if (direct) direct.cancel();
  else LocalAuthentication.cancelAuthenticate().catch(() => {});
}

/**
 * Asks for the phone's lock before an account change and tells the user when
 * it fails. Unlike secure messages, a phone with no lock set up may go ahead:
 * otherwise its owner could not change their password or delete the account.
 */
export async function confirmWithDeviceLock(
  promptMessage: string,
  title: string,
): Promise<boolean> {
  const result = await authenticateWithDevice(promptMessage);
  if (result.ok || result.reason === 'no_lock') return true;
  explainDeviceAuthFailure(title, result);
  return false;
}

const NO_LOCK: DeviceAuthResult = {
  ok: false,
  reason: 'no_lock',
  message:
    'Set up a screen lock (fingerprint, face, PIN, pattern or password) on this phone first.',
};

async function askForDeviceLock(
  promptMessage: string,
  { reuseWithinMs = 0 }: { reuseWithinMs?: number },
): Promise<DeviceAuthResult> {
  if (Platform.OS === 'web') return { ok: true };
  if (reuseWithinMs > 0 && Date.now() - lastUnlockAt < reuseWithinMs) {
    return { ok: true };
  }
  try {
    const direct = directUnlock();
    let result: { success: boolean; error?: string };
    if (direct) {
      // Goes straight to the prompt, which answers "not_enrolled" by itself
      // when the phone has no lock.
      result = await direct.authenticate(
        promptMessage,
        await getBiometricUnlockEnabled(),
        'Use screen lock',
      );
    } else {
      const status = await getDeviceSecurityStatus();
      if (!status.hasLock) return NO_LOCK;
      result = await LocalAuthentication.authenticateAsync({
        promptMessage,
        cancelLabel: 'Cancel',
        disableDeviceFallback: false,
        requireConfirmation: false,
      });
    }
    if (result.success) {
      lastUnlockAt = Date.now();
      return { ok: true };
    }
    switch (result.error) {
      case 'user_cancel':
      case 'system_cancel':
      case 'app_cancel':
        return { ok: false, reason: 'cancelled', message: 'Unlock cancelled.' };
      case 'not_enrolled':
      case 'passcode_not_set':
        return NO_LOCK;
      case 'lockout':
        return {
          ok: false,
          reason: 'lockout',
          message:
            'Too many attempts. Unlock your phone with its PIN, pattern or password, then try again.',
        };
      case 'not_available':
        return {
          ok: false,
          reason: 'unavailable',
          message: "This phone's lock isn't available right now.",
        };
      default:
        return {
          ok: false,
          reason: 'failed',
          message: "Couldn't verify it's you. Please try again.",
        };
    }
  } catch (error) {
    console.warn('[device-security] authenticate failed:', (error as Error)?.message);
    return {
      ok: false,
      reason: 'unavailable',
      message: "This phone's lock isn't available right now.",
    };
  }
}

/** Opens the phone's security settings so the user can set up a lock. */
export async function openLockSettings() {
  try {
    if (Platform.OS === 'android') {
      await Linking.sendIntent('android.settings.SECURITY_SETTINGS');
      return;
    }
  } catch (_) {
    // fall through
  }
  Linking.openSettings().catch(() => {});
}

/** Opens the phone's own page for adding a fingerprint or face. */
export async function openBiometricSetup() {
  // Android 11 has a page just for this; a few makers leave it out.
  if (Platform.OS === 'android' && Number(Platform.Version) >= 30) {
    try {
      await Linking.sendIntent('android.settings.BIOMETRIC_ENROLL');
      return;
    } catch (_) {
      // fall through
    }
  }
  await openLockSettings();
}

/** Tells the user why the unlock failed; nothing for a plain cancel. */
export function explainDeviceAuthFailure(title: string, result: DeviceAuthResult) {
  if (result.ok || result.reason === 'cancelled') return;
  if (result.reason === 'no_lock') {
    Alert.alert(title, result.message, [
      { text: 'Not now', style: 'cancel' },
      { text: 'Open settings', onPress: () => openLockSettings() },
    ]);
    return;
  }
  Alert.alert(title, result.message);
}

// ---- Device id and saved device sign-in ----

const randomId = () => {
  const bytes = new Uint8Array(24);
  const cryptoApi = (globalThis as any).crypto;
  if (cryptoApi?.getRandomValues) cryptoApi.getRandomValues(bytes);
  else for (let i = 0; i < bytes.length; i += 1) bytes[i] = Math.floor(Math.random() * 256);
  return Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
};

/** A random id for this installation, kept in secure storage. */
export async function getDeviceId(): Promise<string> {
  const existing = await SecureStore.getItemAsync(DEVICE_ID_KEY, STORE_OPTIONS).catch(
    () => null,
  );
  if (existing && /^[A-Za-z0-9_-]{16,64}$/.test(existing)) return existing;
  const id = randomId();
  await SecureStore.setItemAsync(DEVICE_ID_KEY, id, STORE_OPTIONS);
  return id;
}

export function getDeviceName(): string {
  const constants: any = Platform.constants || {};
  if (Platform.OS === 'android') {
    const brand = String(constants.Brand || constants.Manufacturer || '').trim();
    const model = String(constants.Model || '').trim();
    const name = [brand && !model.toLowerCase().startsWith(brand.toLowerCase()) ? brand : '', model]
      .filter(Boolean)
      .join(' ');
    return name || 'Android phone';
  }
  if (Platform.OS === 'ios') return constants.interfaceIdiom === 'pad' ? 'iPad' : 'iPhone';
  return 'Device';
}

/**
 * The saved device sign-in, read without asking for the lock. Only the
 * account name is shown from it; the secret is sent after an unlock.
 */
export async function getSavedDeviceLogin(): Promise<SavedDeviceLogin | null> {
  if (Platform.OS === 'web') return null;
  try {
    const raw = await SecureStore.getItemAsync(DEVICE_LOGIN_KEY, STORE_OPTIONS);
    const parsed = raw ? JSON.parse(raw) : null;
    if (parsed?.credentialId && parsed?.secret && parsed?.userId) return parsed;
  } catch (error) {
    console.warn('[device-security] could not read device sign-in:', (error as Error)?.message);
  }
  return null;
}

export async function saveDeviceLogin(login: SavedDeviceLogin) {
  await SecureStore.setItemAsync(DEVICE_LOGIN_KEY, JSON.stringify(login), STORE_OPTIONS);
}

export async function clearDeviceLogin() {
  await SecureStore.deleteItemAsync(DEVICE_LOGIN_KEY, STORE_OPTIONS).catch(() => {});
}

// ---- Offer after a password / Google / face login ----

const OFFER_DISMISSED_KEY = 'deviceLoginOfferDismissed:';

/**
 * After a normal login, asks once per account whether to sign in with the
 * phone's lock next time. `enable` is AuthContext.enableDeviceLogin.
 */
export async function offerDeviceLogin(
  userId: string | undefined,
  enable: (options?: { alreadyUnlocked?: boolean }) => Promise<{ success: boolean; error?: string; unlock?: DeviceAuthResult }>,
) {
  if (!userId || Platform.OS === 'web') return;
  const [status, saved, dismissed] = await Promise.all([
    getDeviceSecurityStatus(),
    getSavedDeviceLogin(),
    AsyncStorage.getItem(`${OFFER_DISMISSED_KEY}${userId}`).catch(() => null),
  ]);
  if (!status.hasLock || dismissed || saved?.userId === String(userId)) return;

  Alert.alert(
    `Sign in with ${status.label}?`,
    `Next time, sign in to Connect on this phone with your ${status.label.toLowerCase()} instead of your password.`,
    [
      {
        text: 'Not now',
        style: 'cancel',
        onPress: () => {
          AsyncStorage.setItem(`${OFFER_DISMISSED_KEY}${userId}`, '1').catch(() => {});
        },
      },
      {
        text: 'Turn on',
        onPress: async () => {
          const result = await enable();
          if (result.success) {
            Alert.alert('Device sign-in is on', `You can now sign in with your ${status.label.toLowerCase()}.`);
          } else if (result.unlock && !result.unlock.ok) {
            explainDeviceAuthFailure('Device sign-in', result.unlock);
          } else if (result.error) {
            Alert.alert('Device sign-in', result.error);
          }
        },
      },
    ],
  );
}
