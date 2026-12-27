// Android: the phone's own prompt, straight on the fingerprint or face sensor
// (lib/deviceSecurity.ts over DirectUnlockModule.kt), and the one setting that
// turns the sensor off everywhere (lib/biometricSettings.ts, Settings → Account).
import React from 'react';
import renderer, { act } from 'react-test-renderer';
import { Alert, AppState, Linking, NativeModules, Platform } from 'react-native';

const mockPhone = { hardware: true, enrolled: true, level: 3, types: [1] };
jest.mock('expo-local-authentication', () => ({
  AuthenticationType: { FINGERPRINT: 1, FACIAL_RECOGNITION: 2, IRIS: 3 },
  SecurityLevel: { NONE: 0, SECRET: 1, BIOMETRIC_WEAK: 2, BIOMETRIC_STRONG: 3 },
  hasHardwareAsync: async () => mockPhone.hardware,
  isEnrolledAsync: async () => mockPhone.enrolled,
  getEnrolledLevelAsync: async () => mockPhone.level,
  supportedAuthenticationTypesAsync: async () => mockPhone.types,
  authenticateAsync: jest.fn(async () => ({ success: true })),
  cancelAuthenticate: jest.fn(async () => {}),
}));
jest.mock('expo-secure-store', () => ({}));
const mockStorage = new Map<string, string>();
const mockDisk = { full: false };
jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: {
    getItem: jest.fn(async (k: string) => mockStorage.get(k) ?? null),
    setItem: jest.fn(async (k: string, v: string) => {
      if (mockDisk.full) throw new Error('disk full');
      mockStorage.set(k, v);
    }),
    removeItem: jest.fn(async (k: string) => { mockStorage.delete(k); }),
  },
}));
jest.mock('react-redux', () => ({
  useSelector: (pick: any) => pick({ profile: { _id: 'p1', user: { email: 'ann@example.com' } } }),
  useDispatch: () => jest.fn(),
}));
jest.mock('../src/reducers/profileReducer', () => ({ updateProfileField: (x: any) => x }));
jest.mock('../src/contexts/AuthContext', () => ({
  AuthContext: require('react').createContext({ user: { user_id: 'u1' } }),
}));
jest.mock('../src/contexts/ThemeContext', () => {
  const deep: any = new Proxy({}, { get: () => new Proxy({}, { get: () => '#111111' }) });
  return { useTheme: () => ({ colors: deep, isDarkMode: true }) };
});
const mockToast = { showSuccess: jest.fn(), showError: jest.fn() };
jest.mock('../src/contexts/ToastContext', () => ({ useToast: () => mockToast }));
jest.mock('../src/lib/api', () => ({
  __esModule: true,
  default: { post: jest.fn(), get: jest.fn(async () => ({ data: null })) },
  authAPI: {},
  clearTokenCache: jest.fn(),
}));
jest.mock('../src/lib/push', () => ({ registerTokenWithServer: jest.fn(async () => 'token') }));
jest.mock('../src/components/FaceCapture', () => 'FaceCapture');
jest.mock('../src/components/settings/AccountsCard', () => 'AccountsCard');
jest.mock('../src/components/settings/settingsUi', () => ({
  SettingsCard: ({ children }: any) => children,
  SettingsButtons: ({ children }: any) => children,
  SettingsRow: 'Row',
  SettingsButton: 'Btn',
  SettingsSwitchRow: 'SwitchRow',
  SettingsTextRow: 'TextRow',
}));

import * as LocalAuthentication from 'expo-local-authentication';
import AccountSettings from '../src/components/settings/AccountSettings';
import { getBiometricUnlockEnabled, setBiometricUnlockEnabled } from '../src/lib/biometricSettings';
import {
  authenticateWithDevice,
  confirmWithDeviceLock,
  dismissDevicePrompt,
  forgetRecentUnlock,
  getDeviceSecurityStatus,
} from '../src/lib/deviceSecurity';

jest.setTimeout(30000);
const realOS = Platform.OS;
const realVersion = Object.getOwnPropertyDescriptor(Platform, 'Version')!;
const setAndroid = (version: number) => {
  (Platform as any).OS = 'android';
  Object.defineProperty(Platform, 'Version', { value: version, configurable: true });
};
const authenticate = jest.fn();
const cancel = jest.fn();

beforeEach(async () => {
  Object.assign(mockPhone, { hardware: true, enrolled: true, level: 3, types: [1] });
  mockDisk.full = false;
  setAndroid(35);
  (NativeModules as any).DirectUnlock = { authenticate, cancel };
  await setBiometricUnlockEnabled(true);
  jest.clearAllMocks();
  authenticate.mockReset().mockResolvedValue({ success: true });
  jest.spyOn(Alert, 'alert').mockImplementation(() => {});
});
afterEach(() => {
  forgetRecentUnlock();
  delete (NativeModules as any).DirectUnlock;
  (Platform as any).OS = realOS;
  Object.defineProperty(Platform, 'Version', realVersion);
});

describe('the prompt', () => {
  it('opens on the sensor, with the screen lock as its button', async () => {
    expect(await authenticateWithDevice('Unlock Connect')).toEqual({ ok: true });
    expect(authenticate).toHaveBeenCalledWith('Unlock Connect', true, 'Use screen lock');
    expect(LocalAuthentication.authenticateAsync).not.toHaveBeenCalled();
  });

  it('skips the sensor everywhere once it is turned off', async () => {
    await setBiometricUnlockEnabled(false);
    await authenticateWithDevice('Unlock Connect');
    await confirmWithDeviceLock('Unlock to change your email', 'Change email');
    expect(authenticate.mock.calls.map((call) => call[1])).toEqual([false, false]);
  });

  it.each([
    ['user_cancel', 'cancelled'],
    ['app_cancel', 'cancelled'],
    ['lockout', 'lockout'],
    ['not_enrolled', 'no_lock'],
    ['not_available', 'unavailable'],
    ['timeout', 'failed'],
  ])('turns %s into %s and never into unlocked', async (error, reason) => {
    authenticate.mockResolvedValue({ success: false, error });
    expect(await authenticateWithDevice('Unlock')).toMatchObject({ ok: false, reason });
    // Not unlocked, so the next secure message asks again.
    await authenticateWithDevice('Unlock', { reuseWithinMs: 30000 });
    expect(authenticate).toHaveBeenCalledTimes(2);
  });

  it('counts a broken native call as not unlocked', async () => {
    authenticate.mockRejectedValue(new Error('gone'));
    jest.spyOn(console, 'warn').mockImplementation(() => {});
    expect(await authenticateWithDevice('Unlock')).toMatchObject({ ok: false, reason: 'unavailable' });
  });

  it('can be taken off the screen when a call rings', async () => {
    let answer: (r: any) => void = () => {};
    authenticate.mockReturnValue(new Promise((resolve) => { answer = resolve; }));
    const asking = authenticateWithDevice('Unlock');
    dismissDevicePrompt();
    expect(cancel).toHaveBeenCalledTimes(1);
    answer({ success: false, error: 'user_cancel' });
    expect(await asking).toMatchObject({ ok: false, reason: 'cancelled' });
  });

  it.each([
    ['Android 8', () => setAndroid(27)],
    ['an app without the native part', () => { delete (NativeModules as any).DirectUnlock; }],
    ['iPhone', () => { (Platform as any).OS = 'ios'; }],
  ])('uses the library on %s, whatever was saved', async (_name, change) => {
    await setBiometricUnlockEnabled(false);
    change();
    expect(await authenticateWithDevice('Unlock')).toEqual({ ok: true });
    expect(authenticate).not.toHaveBeenCalled();
    expect(LocalAuthentication.authenticateAsync).toHaveBeenCalledTimes(1);
    expect(await getDeviceSecurityStatus()).toMatchObject({ canChooseBiometrics: false, usesBiometrics: true });
  });
});

it('names what Connect will really ask for', async () => {
  expect(await getDeviceSecurityStatus()).toMatchObject({ label: 'Fingerprint', biometricName: 'fingerprint' });
  mockPhone.types = [2];
  expect(await getDeviceSecurityStatus()).toMatchObject({ label: 'Face unlock', biometricName: 'face' });
  await setBiometricUnlockEnabled(false);
  expect(await getDeviceSecurityStatus()).toMatchObject({
    label: 'Screen lock', icon: 'lock-closed', hasBiometrics: true, usesBiometrics: false, biometricName: 'face',
  });
});

describe('Settings → Account', () => {
  let tree: renderer.ReactTestRenderer;
  const stateHandlers = new Set<(s: string) => void>();
  const open = async () => {
    jest.spyOn(AppState, 'addEventListener').mockImplementation((_t: any, h: any) => {
      stateHandlers.add(h);
      return { remove: () => stateHandlers.delete(h) } as any;
    });
    await act(async () => { tree = renderer.create(<AccountSettings />); });
  };
  afterEach(() => act(async () => tree.unmount()));
  const row = (label: string) =>
    tree.root.findAll((n) => typeof n.type === 'string' && n.props.label === label)[0];
  const flip = (label: string, value: boolean) =>
    act(async () => { await row(label).props.onValueChange(value); });

  it('is on from the start, turns off with the sensor and back on only with the PIN', async () => {
    await open();
    expect(row('Unlock with fingerprint').props.value).toBe(true);

    await flip('Unlock with fingerprint', false);
    expect(authenticate).toHaveBeenLastCalledWith('Unlock to turn off fingerprint unlock', true, 'Use screen lock');
    expect(row('Unlock with fingerprint').props.value).toBe(false);
    expect(await getBiometricUnlockEnabled()).toBe(false);
    expect(row('Sign in with screen lock')).toBeTruthy();

    await flip('Unlock with fingerprint', true);
    expect(authenticate).toHaveBeenLastCalledWith('Unlock to turn on fingerprint unlock', false, 'Use screen lock');
    expect(row('Unlock with fingerprint').props.value).toBe(true);
    expect(row('Sign in with fingerprint')).toBeTruthy();
  });

  it('changes nothing when the unlock is cancelled or the choice cannot be saved', async () => {
    await open();
    authenticate.mockResolvedValueOnce({ success: false, error: 'user_cancel' });
    await flip('Unlock with fingerprint', false);
    expect(mockToast.showSuccess).not.toHaveBeenCalled();
    mockDisk.full = true;
    await flip('Unlock with fingerprint', false);
    expect(mockToast.showError).toHaveBeenCalledWith("Couldn't save this setting");
    expect(row('Unlock with fingerprint').props.value).toBe(true);
    expect(await getBiometricUnlockEnabled()).toBe(true);
  });

  it('opens the phone page to add a fingerprint, and shows the switch on return', async () => {
    Object.assign(mockPhone, { enrolled: false, level: 1 });
    const sendIntent = jest.spyOn(Linking, 'sendIntent').mockResolvedValue(undefined as any);
    await open();
    const setUp = row('Unlock with fingerprint');
    expect(setUp.props.note).toBe('No fingerprint added to this phone yet');
    await act(async () => { setUp.props.children.props.onPress(); });
    expect(sendIntent).toHaveBeenCalledWith('android.settings.BIOMETRIC_ENROLL');

    Object.assign(mockPhone, { enrolled: true, level: 3 });
    await act(async () => { stateHandlers.forEach((h) => h('active')); });
    expect(row('Unlock with fingerprint').props.value).toBe(true);
  });

  it('says so on a phone without a reader', async () => {
    Object.assign(mockPhone, { hardware: false, enrolled: false, level: 1, types: [] });
    await open();
    expect(row('Unlock with fingerprint').props.note).toMatch(/no fingerprint or face reader/);
    expect(row('Unlock with fingerprint').props.children).toBeNull();
  });

  it('is not shown on iPhone, which always starts with Face ID or Touch ID', async () => {
    (Platform as any).OS = 'ios';
    await open();
    expect(row('Unlock with fingerprint')).toBeUndefined();
    expect(row('Lock Connect')).toBeTruthy();
  });
});
