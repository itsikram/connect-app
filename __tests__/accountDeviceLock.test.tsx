// Settings → Account: changes that could take the account over ask for the
// phone's lock first, and the app lock switch (components/AppLock.tsx).
import React from 'react';
import renderer, { act } from 'react-test-renderer';
import { Alert } from 'react-native';

const mockLock = { level: 3, prompts: [] as string[], answer: { success: true } as any };
jest.mock('expo-local-authentication', () => ({
  AuthenticationType: { FINGERPRINT: 1, FACIAL_RECOGNITION: 2, IRIS: 3 },
  SecurityLevel: { NONE: 0, SECRET: 1, BIOMETRIC_WEAK: 2, BIOMETRIC_STRONG: 3 },
  hasHardwareAsync: async () => mockLock.level > 1,
  isEnrolledAsync: async () => mockLock.level > 1,
  getEnrolledLevelAsync: async () => mockLock.level,
  supportedAuthenticationTypesAsync: async () => [1],
  authenticateAsync: jest.fn(async (options: any) => {
    mockLock.prompts.push(options.promptMessage);
    return mockLock.answer;
  }),
}));
jest.mock('expo-secure-store', () => ({}));
const mockStorage = new Map<string, string>();
jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: {
    getItem: jest.fn(async (k: string) => mockStorage.get(k) ?? null),
    setItem: jest.fn(async (k: string, v: string) => { mockStorage.set(k, v); }),
    removeItem: jest.fn(async (k: string) => { mockStorage.delete(k); }),
    multiSet: jest.fn(async (pairs: [string, string][]) => { pairs.forEach(([k, v]) => mockStorage.set(k, v)); }),
  },
}));
const mockProfile = { _id: 'p1', banglaName: '', user: { email: 'ann@example.com', faceLoginEnabled: true } };
jest.mock('react-redux', () => ({
  useSelector: (pick: any) => pick({ profile: mockProfile }),
  useDispatch: () => jest.fn(),
}));
jest.mock('../src/reducers/profileReducer', () => ({ updateProfileField: (x: any) => x }));
jest.mock('../src/contexts/AuthContext', () => ({ AuthContext: require('react').createContext({}) }));
jest.mock('../src/contexts/ThemeContext', () => {
  const deep: any = new Proxy({}, { get: () => new Proxy({}, { get: () => '#111111' }) });
  return { useTheme: () => ({ colors: deep, isDarkMode: true }) };
});
const mockToast = { showSuccess: jest.fn(), showError: jest.fn() };
jest.mock('../src/contexts/ToastContext', () => ({ useToast: () => mockToast }));
const mockPost = jest.fn(async (..._a: any[]) => ({ status: 200, data: {} }));
const mockFaceRemove = jest.fn(async () => ({}));
jest.mock('../src/lib/api', () => ({
  __esModule: true,
  default: { post: (...a: any[]) => mockPost(...a), get: jest.fn(async () => ({ data: null })) },
  authAPI: { faceRemove: () => mockFaceRemove() },
  userAPI: {},
  clearTokenCache: jest.fn(),
}));
jest.mock('../src/lib/push', () => ({ registerTokenWithServer: jest.fn(async () => 'token') }));
jest.mock('../src/components/FaceCapture', () => 'FaceCapture');
jest.mock('../src/components/settings/AccountsCard', () => 'AccountsCard');
jest.mock('react-native-vector-icons/MaterialIcons', () => 'Icon', { virtual: true });
jest.mock('../src/components/settings/settingsUi', () => {
  const Plain = ({ children }: any) => children;
  return {
    SettingsCard: Plain,
    SettingsRow: Plain,
    SettingsButtons: Plain,
    SettingsButton: 'Btn',
    SettingsSwitchRow: 'SwitchRow',
    SettingsTextRow: 'TextRow',
  };
});

import AccountSettings from '../src/components/settings/AccountSettings';
import { AuthContext } from '../src/contexts/AuthContext';
import { getAppLockEnabled, setAppLockEnabled } from '../src/lib/appLockSettings';

jest.setTimeout(30000);
let tree: renderer.ReactTestRenderer;
const logout = jest.fn(async () => {});
const updateUser = jest.fn(async () => {});

const byProp = (key: string, value: string) =>
  tree.root.findAll((n) => typeof n.type === 'string' && n.props?.[key] === value)[0];
const press = (name: string) => act(async () => {
  await (byProp('accessibilityLabel', name) || byProp('title', name)).props.onPress();
});
const type = (label: string, text: string) =>
  act(async () => { byProp('label', label).props.onChangeText(text); });
/** Presses a button of the last Alert. */
const choose = (text: string) => act(async () => {
  const buttons = (Alert.alert as jest.Mock).mock.calls.at(-1)[2];
  await buttons.find((b: any) => b.text === text).onPress();
});
const cancelled = { success: false, error: 'user_cancel' };

beforeEach(async () => {
  Object.assign(mockLock, { level: 3, prompts: [], answer: { success: true } });
  jest.clearAllMocks();
  jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  await setAppLockEnabled(false);
  await act(async () => {
    tree = renderer.create(
      <AuthContext.Provider value={{ user: { user_id: 'u1' }, logout, updateUser } as any}>
        <AccountSettings />
      </AuthContext.Provider>,
    );
  });
});
afterEach(() => act(async () => tree.unmount()));

const fillPassword = async () => {
  await press('Change password');
  await type('Current password', 'old-pass');
  await type('New password', 'new-pass');
  await type('New password again', 'new-pass');
};

it('asks before changing the password and sends nothing when cancelled', async () => {
  await fillPassword();
  mockLock.answer = cancelled;
  await press('Save password');
  expect(mockLock.prompts).toEqual(['Unlock to change your password']);
  expect(mockPost).not.toHaveBeenCalled();
  mockLock.answer = { success: true };
  await press('Save password');
  expect(mockPost).toHaveBeenCalledWith('auth/changePass', expect.objectContaining({ newPassword: 'new-pass', pushAgain: true }));
  // The change stops messages on every phone; this one signs up again.
  expect(jest.requireMock('../src/lib/push').registerTokenWithServer).toHaveBeenCalledTimes(1);
});

it('checks the form before asking for the lock', async () => {
  await press('Change password');
  await type('New password', 'abc');
  await press('Save password');
  expect(mockToast.showError).toHaveBeenCalledWith('Please fill in all three boxes');
  expect(mockLock.prompts).toHaveLength(0);
});

it('asks before changing the email', async () => {
  mockLock.answer = cancelled;
  await press('Change email');
  await type('New email', 'new@example.com');
  await press('Save email');
  expect(mockLock.prompts).toEqual(['Unlock to change your email']);
  expect(mockPost).not.toHaveBeenCalled();
  mockLock.answer = { success: true };
  await type('Current password', 'old-pass');
  await press('Save email');
  expect(mockPost).toHaveBeenCalledWith('auth/changeEmail', {
    email: 'new@example.com',
    currentPassword: 'old-pass',
  });
});

it('shows face login as off after a password change ended it', async () => {
  mockStorage.set('@connect/face-devices', JSON.stringify([{ userId: 'u1', token: 'face-1' }]));
  mockPost.mockResolvedValueOnce({ status: 200, data: { faceLoginEnabled: false } });
  await fillPassword();
  await press('Save password');
  expect(updateUser).toHaveBeenCalledWith({ faceLoginEnabled: false });
  expect(mockStorage.get('@connect/face-devices')).toBe('[]');
  expect(mockToast.showSuccess).toHaveBeenCalledWith(expect.stringContaining('Set up face login again'));
});

it('asks before removing face login and before opening its camera', async () => {
  mockLock.answer = cancelled;
  await press('Remove face login');
  await choose('Remove');
  expect(mockFaceRemove).not.toHaveBeenCalled();
  await press('Scan face again');
  expect(tree.root.findAll((n) => (n.type as any) === 'FaceCapture')).toHaveLength(0);
  mockLock.answer = { success: true };
  await press('Scan face again');
  expect(tree.root.findAll((n) => (n.type as any) === 'FaceCapture')).toHaveLength(1);
});

it('asks before deleting the account', async () => {
  mockLock.answer = cancelled;
  await press('Delete account');
  await type('Current password', 'old-pass');
  await press('Delete my account');
  expect(mockPost).not.toHaveBeenCalled();
  mockLock.answer = { success: true };
  await press('Delete my account');
  expect(mockPost).toHaveBeenCalledWith('auth/delete', { currentPassword: 'old-pass' });
  expect(logout).toHaveBeenCalled();
});

it('still allows changes on a phone with no screen lock', async () => {
  mockLock.level = 0;
  await fillPassword();
  await press('Save password');
  expect(mockLock.prompts).toHaveLength(0);
  expect(mockPost).toHaveBeenCalledWith('auth/changePass', expect.anything());
});

describe('app lock switch', () => {
  const row = () => byProp('label', 'Lock Connect');
  const flip = (value: boolean) => act(async () => { await row().props.onValueChange(value); });

  it('turns on and off only after the lock is passed', async () => {
    mockLock.answer = cancelled;
    await flip(true);
    expect(await getAppLockEnabled()).toBe(false);
    mockLock.answer = { success: true };
    await flip(true);
    expect(await getAppLockEnabled()).toBe(true);
    expect(row().props.value).toBe(true);
    mockLock.answer = cancelled;
    await flip(false);
    expect(await getAppLockEnabled()).toBe(true);
    expect(mockStorage.get('connect.appLock.enabled')).toBe('1');
  });

  it('points to the phone settings when there is no screen lock to use', async () => {
    mockLock.level = 0;
    await flip(true);
    expect(await getAppLockEnabled()).toBe(false);
    expect((Alert.alert as jest.Mock).mock.calls.at(-1)[2].map((b: any) => b.text)).toContain('Open settings');
  });
});
