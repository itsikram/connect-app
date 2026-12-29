// Device security: the phone's lock guards secure messages and device sign-in
// (lib/deviceSecurity.ts, SecureMessageBubble, AuthContext device login).
import React from 'react';
import renderer, { act } from 'react-test-renderer';
import { Alert } from 'react-native';

const mockLock = {
  hasHardware: true,
  enrolled: true,
  level: 3,
  types: [1],
  next: [] as any[],
  prompts: [] as any[],
};
jest.mock('expo-local-authentication', () => ({
  AuthenticationType: { FINGERPRINT: 1, FACIAL_RECOGNITION: 2, IRIS: 3 },
  SecurityLevel: { NONE: 0, SECRET: 1, BIOMETRIC_WEAK: 2, BIOMETRIC_STRONG: 3 },
  hasHardwareAsync: jest.fn(async () => mockLock.hasHardware),
  isEnrolledAsync: jest.fn(async () => mockLock.enrolled),
  getEnrolledLevelAsync: jest.fn(async () => mockLock.level),
  supportedAuthenticationTypesAsync: jest.fn(async () => mockLock.types),
  authenticateAsync: jest.fn(async (options: any) => {
    mockLock.prompts.push(options);
    return mockLock.next.shift() || { success: true };
  }),
}));

jest.mock('expo-keep-awake', () => ({ useKeepAwake: jest.fn() }));
jest.mock('expo-clipboard', () => ({ setStringAsync: jest.fn(async () => true) }));
jest.mock('../src/components/ProfileImage', () => 'ProfileImage');
jest.mock('../src/contexts/ThemeContext', () => {
  const { themes } = require('../src/theme/colors');
  return { useTheme: () => ({ colors: themes.dark, isDarkMode: true }) };
});

const mockStore = new Map<string, string>();
jest.mock('expo-secure-store', () => ({
  WHEN_UNLOCKED_THIS_DEVICE_ONLY: 'WHEN_UNLOCKED_THIS_DEVICE_ONLY',
  getItemAsync: jest.fn(async (key: string) => mockStore.get(key) ?? null),
  setItemAsync: jest.fn(async (key: string, value: string) => {
    mockStore.set(key, value);
  }),
  deleteItemAsync: jest.fn(async (key: string) => {
    mockStore.delete(key);
  }),
}));

const mockAsync = new Map<string, string>();
jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: {
    getItem: jest.fn(async (k: string) => mockAsync.get(k) ?? null),
    setItem: jest.fn(async (k: string, v: string) => {
      mockAsync.set(k, v);
    }),
    multiSet: jest.fn(async (pairs: [string, string][]) => {
      pairs.forEach(([k, v]) => mockAsync.set(k, v));
    }),
    multiGet: jest.fn(async (keys: string[]) => keys.map((k) => [k, mockAsync.get(k) ?? null])),
    multiRemove: jest.fn(async (keys: string[]) => keys.forEach((k) => mockAsync.delete(k))),
    removeItem: jest.fn(async (k: string) => {
      mockAsync.delete(k);
    }),
  },
}));

const mockApi: Record<string, jest.Mock<any, any[]>> = {
  post: jest.fn(),
  deviceEnroll: jest.fn(),
  deviceLogin: jest.fn(),
  deviceRemove: jest.fn(async () => ({ data: { success: true } })),
  getProfile: jest.fn(async () => ({ data: { _id: 'profile1' } })),
};
jest.mock('../src/lib/api', () => ({
  __esModule: true,
  default: { post: (...args: any[]) => mockApi.post(...args) },
  authAPI: {
    deviceEnroll: (...a: any[]) => mockApi.deviceEnroll(...a),
    deviceLogin: (...a: any[]) => mockApi.deviceLogin(...a),
    deviceRemove: (...a: any[]) => mockApi.deviceRemove(...a),
    logout: jest.fn(async () => ({})),
  },
  userAPI: { getProfile: (...a: any[]) => mockApi.getProfile(...a) },
  clearTokenCache: jest.fn(),
  SESSION_EXPIRED_EVENT: 'auth:sessionExpired',
  resetSessionExpiredNotice: jest.fn(),
}));
jest.mock('../src/lib/push', () => ({
  registerTokenWithServer: jest.fn(async () => {}),
  unregisterTokenWithServer: jest.fn(async () => {}),
  listenForegroundMessages: jest.fn(() => () => {}),
  listenTokenRefresh: jest.fn(() => () => {}),
}));
jest.mock('../src/services/googleAuth', () => ({ googleAuthService: { signOut: jest.fn() } }));
jest.mock('../src/utils/cacheManager', () => ({
  __esModule: true,
  isAppCacheKey: () => false,
  default: { clearAllCaches: jest.fn(async () => {}) },
}));
// One account here; several are in accountSwitching.test.tsx.
jest.mock('../src/lib/accountSessions', () => ({ endAccountNotifications: jest.fn(async () => {}) }));
jest.mock('../src/lib/accountOpen', () => ({ takeSwitchNotice: async () => null }));
jest.mock('../src/lib/accountStart', () => ({ findAccountToOpen: async () => null }));
jest.mock('../src/components/accounts/SwitchingScreen', () => 'SwitchingScreen');
jest.mock('../src/screens/recovery/reminders', () => ({ clearRecoveryReminders: jest.fn(async () => {}) }));
jest.mock('../src/store', () => ({ __esModule: true, default: { dispatch: jest.fn() } }));
jest.mock('../src/services/socketService', () => ({ __esModule: true, default: { disconnect: jest.fn() } }));
jest.mock('react-native-vector-icons/MaterialIcons', () => 'Icon', { virtual: true });
jest.mock('../src/components/SystemBarsModal', () => {
  const { View } = require('react-native');
  return { __esModule: true, default: ({ children }: any) => <View>{children}</View> };
});

import {
  authenticateWithDevice,
  forgetRecentUnlock,
  getDeviceSecurityStatus,
} from '../src/lib/deviceSecurity';
import { SecureMessageBubble } from '../src/components/SecureMessage';
import { AuthContext, AuthProvider } from '../src/contexts/AuthContext';

// The first render compiles the chat components; slow machines need longer.
jest.setTimeout(30000);

const flush = () => act(async () => { await new Promise((r) => setTimeout(r, 0)); });

beforeEach(() => {
  Object.assign(mockLock, { hasHardware: true, enrolled: true, level: 3, types: [1], next: [], prompts: [] });
  mockStore.clear();
  mockAsync.clear();
  jest.clearAllMocks();
  jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  jest.spyOn(console, 'log').mockImplementation(() => {});
});
const mounted: renderer.ReactTestRenderer[] = [];
afterEach(async () => {
  forgetRecentUnlock();
  await act(async () => mounted.splice(0).forEach((tree) => tree.unmount()));
});

describe('device lock status', () => {
  it('names the lock the phone has', async () => {
    // The jest preset runs as iOS.
    expect(await getDeviceSecurityStatus()).toMatchObject({ hasLock: true, label: 'Touch ID', icon: 'finger-print' });
    mockLock.types = [2];
    expect(await getDeviceSecurityStatus()).toMatchObject({ label: 'Face ID', icon: 'scan' });
    mockLock.enrolled = false;
    mockLock.level = 1;
    expect(await getDeviceSecurityStatus()).toMatchObject({ hasLock: true, hasBiometrics: false, label: 'Passcode' });
    mockLock.level = 0;
    expect((await getDeviceSecurityStatus()).hasLock).toBe(false);
  });

  it('refuses without prompting when the phone has no lock', async () => {
    mockLock.enrolled = false;
    mockLock.level = 0;
    const result = await authenticateWithDevice('Unlock');
    expect(result).toMatchObject({ ok: false, reason: 'no_lock' });
    expect(mockLock.prompts).toHaveLength(0);
  });

  it('maps prompt outcomes and lets PIN / pattern stand in for biometrics', async () => {
    mockLock.next.push({ success: false, error: 'user_cancel' }, { success: false, error: 'lockout' });
    expect(await authenticateWithDevice('Unlock')).toMatchObject({ ok: false, reason: 'cancelled' });
    expect(await authenticateWithDevice('Unlock')).toMatchObject({ ok: false, reason: 'lockout' });
    expect(await authenticateWithDevice('Unlock')).toEqual({ ok: true });
    expect(mockLock.prompts[0]).toMatchObject({ promptMessage: 'Unlock', disableDeviceFallback: false });
  });
});

describe('secure messages need the phone lock', () => {
  const msg = { _id: 'm1', messageType: 'secure', secure: { state: 'sealed', expiresAt: new Date(Date.now() + 3600e3).toISOString() } };
  const renderBubble = () => {
    const tree = renderer.create(
      <SecureMessageBubble msg={msg} isMine={false} senderName="Bob" textColor="#fff" metaColor="#aaa" accentColor="#0cf" />,
    );
    mounted.push(tree);
    return tree;
  };
  const press = async (tree: renderer.ReactTestRenderer) => {
    const button = tree.root.findAll((n) => n.props.accessibilityLabel === 'Unlock and open secure message')[0];
    await act(async () => { await button.props.onPress(); });
  };

  it('does not fetch the content when the unlock is cancelled', async () => {
    mockLock.next.push({ success: false, error: 'user_cancel' });
    let tree: renderer.ReactTestRenderer;
    await act(async () => { tree = renderBubble(); });
    await press(tree!);
    expect(mockLock.prompts).toHaveLength(1);
    expect(mockApi.post).not.toHaveBeenCalled();
    expect(Alert.alert).not.toHaveBeenCalled();
  });

  it('explains a missing screen lock instead of opening', async () => {
    mockLock.enrolled = false;
    mockLock.level = 0;
    let tree: renderer.ReactTestRenderer;
    await act(async () => { tree = renderBubble(); });
    await press(tree!);
    expect(mockApi.post).not.toHaveBeenCalled();
    expect((Alert.alert as jest.Mock).mock.calls[0][2].map((b: any) => b.text)).toContain('Open settings');
  });

  it('opens after a successful unlock', async () => {
    mockApi.post.mockResolvedValueOnce({ data: { content: { text: 'the secret', attachment: '' } } });
    let tree: renderer.ReactTestRenderer;
    await act(async () => { tree = renderBubble(); });
    await press(tree!);
    expect(mockApi.post).toHaveBeenCalledWith('/message/secure/open', { messageId: 'm1' });
    const shown = tree!.root.findAll((n) => (n.type as unknown) === 'Text' && n.props.children === 'the secret');
    expect(shown.length).toBeGreaterThan(0);
  });
});

describe('device sign-in', () => {
  let ctx: any;
  const Probe = () => {
    ctx = React.useContext(AuthContext);
    return null;
  };
  const mount = async () => {
    await act(async () => {
      mounted.push(renderer.create(<AuthProvider><Probe /></AuthProvider>));
    });
    await flush();
  };
  const signedIn = { firstName: 'Ann', surname: 'Lee', user_id: 'user1', profile: 'profile1', accessToken: 'tok-1' };

  it('enrolls this phone, then signs in with only the lock', async () => {
    mockAsync.set('user', JSON.stringify(signedIn));
    mockAsync.set('authToken', 'tok-1');
    mockApi.deviceEnroll.mockResolvedValueOnce({ data: { success: true, credentialId: 'dc1', secret: 's'.repeat(43) } });
    await mount();

    let result: any;
    await act(async () => { result = await ctx.enableDeviceLogin(); });
    expect(result.success).toBe(true);
    expect(mockLock.prompts).toHaveLength(1);
    const [enrollBody] = mockApi.deviceEnroll.mock.calls[0];
    expect(enrollBody.deviceId).toMatch(/^[0-9a-f]{48}$/);
    expect(JSON.parse(mockStore.get('connect.deviceLogin')!)).toMatchObject({ credentialId: 'dc1', userId: 'user1', firstName: 'Ann' });
    expect(ctx.deviceLoginAccount).toMatchObject({ userId: 'user1', firstName: 'Ann' });
    // The secret never goes to AsyncStorage.
    expect([...mockAsync.values()].join()).not.toContain('s'.repeat(43));

    await act(async () => { await ctx.logout(); });
    expect(ctx.user).toBeNull();
    expect(ctx.deviceLoginAccount).toMatchObject({ userId: 'user1' });

    mockApi.deviceLogin.mockResolvedValueOnce({ data: { ...signedIn, accessToken: 'tok-2' } });
    await act(async () => { result = await ctx.deviceLogin(); });
    expect(result.success).toBe(true);
    expect(mockApi.deviceLogin).toHaveBeenCalledWith({ credentialId: 'dc1', secret: 's'.repeat(43) });
    expect(mockAsync.get('authToken')).toBe('tok-2');
    expect(mockLock.prompts.at(-1).promptMessage).toBe('Sign in to Connect as Ann');
  });

  it('sends nothing when the lock is not passed', async () => {
    mockStore.set('connect.deviceLogin', JSON.stringify({ credentialId: 'dc1', secret: 'x'.repeat(43), userId: 'user1' }));
    mockLock.next.push({ success: false, error: 'user_cancel' });
    await mount();
    let result: any;
    await act(async () => { result = await ctx.deviceLogin(); });
    expect(result).toMatchObject({ success: false, code: 'cancelled' });
    expect(mockApi.deviceLogin).not.toHaveBeenCalled();
  });

  it('forgets a credential the server revoked', async () => {
    mockStore.set('connect.deviceLogin', JSON.stringify({ credentialId: 'dc1', secret: 'x'.repeat(43), userId: 'user1' }));
    mockApi.deviceLogin.mockRejectedValueOnce({ response: { status: 401, data: { code: 'device_not_recognized', message: 'no longer active' } } });
    await mount();
    expect(ctx.deviceLoginAccount).toMatchObject({ userId: 'user1' });
    let result: any;
    await act(async () => { result = await ctx.deviceLogin(); });
    expect(result).toMatchObject({ success: false, error: 'no longer active' });
    expect(mockStore.has('connect.deviceLogin')).toBe(false);
    expect(ctx.deviceLoginAccount).toBeNull();
  });
});
