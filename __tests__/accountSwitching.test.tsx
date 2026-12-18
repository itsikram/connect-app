// Signing in to several accounts and switching between them
// (contexts/AuthContext.js), on the real account modules.
import React, { useContext } from 'react';
import { DeviceEventEmitter, NativeModules, Platform, Text } from 'react-native';
import renderer, { act } from 'react-test-renderer';

jest.mock('@react-native-async-storage/async-storage', () => require('../__mocks__/accountSession').asyncStorageMock);
const mockAxios = jest.fn(async (..._a: any[]) => ({ data: {} }));
jest.mock('axios', () => ({ __esModule: true, default: (...args: any[]) => mockAxios(...args) }));
const mockApi = {
  login: jest.fn(), logout: jest.fn(async () => ({})), signup: jest.fn(), getProfile: jest.fn(),
};
jest.mock('../src/lib/api', () => ({
  authAPI: {
    login: (...a: any[]) => mockApi.login(...a),
    logout: () => mockApi.logout(),
    signup: (...a: any[]) => mockApi.signup(...a),
  },
  userAPI: { getProfile: (...a: any[]) => mockApi.getProfile(...a) },
  clearTokenCache: jest.fn(),
  SESSION_EXPIRED_EVENT: 'auth:sessionExpired',
  resetSessionExpiredNotice: jest.fn(),
}));
const mockUnregister = jest.fn(async () => {});
jest.mock('../src/lib/push', () => ({
  registerTokenWithServer: jest.fn(async () => {}),
  unregisterTokenWithServer: () => mockUnregister(),
  listenForegroundMessages: jest.fn(),
  listenTokenRefresh: jest.fn(),
}));
jest.mock('../src/lib/serverUrl', () => ({ resolveApiBaseUrl: async () => 'https://server/api' }));
jest.mock('../src/lib/pushToken', () => ({ PUSH_TOKEN_STORAGE_KEY: 'fcmToken' }));
jest.mock('../src/lib/config', () => ({ __esModule: true, default: { API_BASE_URL: 'https://server/api' } }));
jest.mock('../src/lib/expoGo', () => ({ isAndroidExpoGo: () => false, isExpoGo: () => false }));
jest.mock('../src/lib/incomingCallAlerts', () => ({ parseIncomingCallNotificationData: (d: any) => d }));
jest.mock('../src/services/googleAuth', () => ({ googleAuthService: { signOut: jest.fn(async () => {}) } }));
const mockClearCaches = jest.fn(async (..._a: any[]) => {});
jest.mock('../src/utils/cacheManager', () => ({ __esModule: true, isAppCacheKey: (k: string) => k.startsWith('@connect/recovery-'), default: { clearAllCaches: (...a: any[]) => mockClearCaches(...a) } }));
jest.mock('../src/store', () => ({ __esModule: true, default: { dispatch: jest.fn() } }));
jest.mock('../src/reducers/postsReducer', () => ({ setPosts: jest.fn() }));
jest.mock('../src/reducers/profileReducer', () => ({ clearProfile: jest.fn() }));
jest.mock('../src/reducers/chatReducer', () => ({ clearChatList: jest.fn() }));
jest.mock('../src/reducers/notificationReducer', () => ({ clearNotifications: jest.fn() }));
jest.mock('../src/reducers/presenceReducer', () => ({ clearPresence: jest.fn() }));
const mockDisconnect = jest.fn();
jest.mock('../src/services/socketService', () => ({ __esModule: true, default: { disconnect: () => mockDisconnect() } }));
jest.mock('../src/lib/deviceSecurity', () => ({
  forgetRecentUnlock: jest.fn(),
  getSavedDeviceLogin: jest.fn(async () => null),
}));
const mockReminders = jest.fn(async (..._a: any[]) => {});
jest.mock('../src/screens/recovery/reminders', () => ({ clearRecoveryReminders: (...a: any[]) => mockReminders(...a) }));
jest.mock('expo-notifications', () => ({
  getLastNotificationResponseAsync: jest.fn(async () => null),
  clearLastNotificationResponseAsync: jest.fn(async () => {}),
}));
let mockBusy = false;
jest.mock('../src/lib/callSession', () => ({ isCallBusy: () => mockBusy }));
jest.mock('../src/components/accounts/SwitchingScreen', () => 'SwitchingScreen');
// The real thing starts all code again and never returns. "refuse" is a build
// where that isn't possible.
const mockReload = { mode: 'restart', calls: 0 };
jest.mock('expo', () => ({
  reloadAppAsync: async () => {
    mockReload.calls += 1;
    if (mockReload.mode === 'refuse') throw new Error('no activity');
    await new Promise(() => {});
  },
}));

import { AuthContext, AuthProvider } from '../src/contexts/AuthContext';
import { findAccount, getAccounts, rememberAccount, resetAccountsForTests } from '../src/lib/accountVault';
import { makeSession, phoneStorage, signInAs } from '../__mocks__/accountSession';

// The first render loads most of React Native, which is slow on a busy PC.
jest.setTimeout(30000);

let auth: any;
let tree: renderer.ReactTestRenderer;
const Probe = () => {
  auth = useContext(AuthContext);
  return <Text>{auth.isInitializing ? 'starting' : auth.user?.user_id || 'login screen'}</Text>;
};
const settle = (ms = 80) => act(async () => { await new Promise(r => setTimeout(r, ms)); });
/** Starts the app's code from nothing, with what is on the phone. */
const startApp = async () => {
  if (tree) await act(async () => tree.unmount());
  resetAccountsForTests();
  await act(async () => {
    tree = renderer.create(<AuthProvider><Probe /></AuthProvider>);
  });
  await settle(20);
};
const onScreen = () => {
  const switching = tree.root.findAll(n => (n.type as any) === 'SwitchingScreen')[0];
  return switching ? `opening ${switching.props.account.name}` : tree.root.findByType(Text).props.children;
};
const inUse = () => JSON.parse(phoneStorage.get('user') || 'null')?.user_id || null;
/** Runs something that may never finish because the app restarts. */
const run = async (start: () => Promise<any>, ms?: number) => {
  const result: { value?: any } = {};
  await act(async () => { start().then(value => { result.value = value; }); });
  await settle(ms);
  return result;
};

beforeAll(() => {
  jest.spyOn(console, 'log').mockImplementation(() => {});
  jest.spyOn(console, 'error').mockImplementation(() => {});
  jest.spyOn(console, 'warn').mockImplementation(() => {});
});
beforeEach(() => {
  Object.defineProperty(Platform, 'OS', { configurable: true, get: () => 'ios' });
  NativeModules.CallNotificationModule = undefined;
  phoneStorage.clear();
  jest.clearAllMocks();
  mockBusy = false;
  Object.assign(mockReload, { mode: 'restart', calls: 0 });
  mockApi.logout.mockResolvedValue({});
  mockApi.getProfile.mockImplementation(async (id: string) => ({ data: { _id: id, fullName: `Full ${id}` } }));
  mockApi.login.mockImplementation(async (email: string) => ({ data: makeSession(email.split('@')[0]) }));
});
const withAnnAndBob = async () => {
  signInAs('ann');
  await startApp();
  const bob = makeSession('bob');
  await rememberAccount(bob, bob.accessToken);
};

it('keeps someone who was signed in before this version signed in', async () => {
  signInAs('ann');
  await startApp();
  expect(onScreen()).toBe('u-ann');
  expect(getAccounts().accounts.map(a => a.userId)).toEqual(['u-ann']);
});

it('signs in as always when nobody is', async () => {
  await startApp();
  expect(onScreen()).toBe('login screen');
  const { value } = await run(() => auth.login('ann@example.com', 'pw'));
  expect(value.success).toBe(true);
  expect(onScreen()).toBe('u-ann');
  expect(mockReload.calls).toBe(0);
});

it('adds a second account and opens it, keeping the first', async () => {
  signInAs('ann');
  await startApp();
  await run(() => auth.login('bob@example.com', 'pw'));
  expect(onScreen()).toBe('opening Bob Test');
  expect(mockReload.calls).toBe(1);
  await startApp();
  expect(onScreen()).toBe('u-bob');
  expect(auth.switchNotice).toMatchObject({ name: 'Bob Test', unlocked: true });
  expect(getAccounts().others.map(a => a.userId)).toEqual(['u-ann']);
  // Said once, not on every start.
  await startApp();
  expect(auth.switchNotice).toBeNull();
});

it('refuses a sixth account in words', async () => {
  signInAs('ann');
  await startApp();
  for (const name of ['bob', 'cat', 'dan', 'eve']) {
    const session = makeSession(name);
    await rememberAccount(session, session.accessToken);
  }
  const { value } = await run(() => auth.login('fay@example.com', 'pw'));
  expect(value).toEqual({ success: false, error: expect.stringContaining('5 accounts') });
  expect(onScreen()).toBe('u-ann');
});

it('switches: closes every screen, ends the socket, then restarts', async () => {
  await withAnnAndBob();
  phoneStorage.set('headerRecentSearches', 'ann’s');
  await run(() => auth.switchAccount('u-bob'));
  expect(onScreen()).toBe('opening Bob Test');
  expect(mockDisconnect).toHaveBeenCalled();
  expect(inUse()).toBe('u-bob');
  expect(phoneStorage.has('headerRecentSearches')).toBe(false);
  // Nobody was logged out for it.
  expect(mockApi.logout).not.toHaveBeenCalled();
  expect(mockUnregister).not.toHaveBeenCalled();
});

it('switches without a restart where there is none', async () => {
  await withAnnAndBob();
  mockReload.mode = 'refuse';
  const { value } = await run(() => auth.switchAccount('u-bob'));
  expect(value).toEqual({ success: true });
  expect(onScreen()).toBe('u-bob');
  expect(auth.switchNotice.name).toBe('Bob Test');
});

it('does not switch during a call, or to an account that must sign in again', async () => {
  await withAnnAndBob();
  mockBusy = true;
  expect((await run(() => auth.switchAccount('u-bob'))).value).toMatchObject({ success: false, code: 'call' });
  mockBusy = false;
  expect((await run(() => auth.switchAccount('u-nobody'))).value).toMatchObject({ success: false, code: 'expired' });
  expect(onScreen()).toBe('u-ann');
});

it('logs out of one account and opens the other', async () => {
  await withAnnAndBob();
  await run(() => auth.logout());
  expect(mockApi.logout).toHaveBeenCalledTimes(1);
  expect(mockUnregister).toHaveBeenCalledTimes(1);
  expect(mockClearCaches).toHaveBeenCalledWith(['p-bob']);
  expect(mockReminders.mock.calls).toEqual([['p-ann']]);
  expect(onScreen()).toBe('opening Bob Test');
  await startApp();
  expect(onScreen()).toBe('u-bob');
  expect(getAccounts().accounts.map(a => a.userId)).toEqual(['u-bob']);
});

it('does not wait for a server that does not answer before opening the other', async () => {
  await withAnnAndBob();
  mockApi.logout.mockImplementation(() => new Promise(() => {}));
  await run(() => auth.logout(), 4300);
  expect(onScreen()).toBe('opening Bob Test');
  expect(inUse()).toBe('u-bob');
});

it('logs out of all accounts', async () => {
  await withAnnAndBob();
  phoneStorage.set('fcmToken', 'phone');
  const bobToken = findAccount('u-bob')!.token;
  await run(() => auth.logout({ all: true }));
  expect(onScreen()).toBe('login screen');
  expect(inUse()).toBeNull();
  expect(getAccounts().accounts).toEqual([]);
  // Bob's notifications stop too, as Bob.
  expect(mockAxios.mock.calls.map(([c]) => [c.url, c.headers.Authorization])).toContainEqual([
    'https://server/api/notification/token/unregister', bobToken,
  ]);
});

it('offers the other accounts when a session ends by itself', async () => {
  await withAnnAndBob();
  phoneStorage.delete('user');
  phoneStorage.delete('authToken');
  await act(async () => { DeviceEventEmitter.emit('auth:sessionExpired'); });
  await settle();
  expect(onScreen()).toBe('login screen');
  expect(getAccounts().accounts.map(a => [a.userId, a.expired])).toEqual([['u-ann', true], ['u-bob', false]]);
  // One tap away from the login screen.
  await run(() => auth.switchAccount('u-bob', { unlocked: false }));
  await startApp();
  expect(onScreen()).toBe('u-bob');
  expect(auth.switchNotice.unlocked).toBe(false);
});

it('logs out of an account that is not in use, staying where one is', async () => {
  await withAnnAndBob();
  phoneStorage.set('connect.accountData.u-bob::@connect/recovery-outbox', 'private');
  phoneStorage.set('connect.accountData.u-bob::bloodPressureReadings', '[120]');
  expect((await run(() => auth.removeAccount('u-ann'))).value).toBe(false);
  expect((await run(() => auth.removeAccount('u-bob'))).value).toBe(true);
  expect(mockReminders.mock.calls).toEqual([['p-bob']]);
  expect(phoneStorage.has('connect.accountData.u-bob::@connect/recovery-outbox')).toBe(false);
  // Written by hand and stored nowhere else: there again when Bob is.
  expect(phoneStorage.has('connect.accountData.u-bob::bloodPressureReadings')).toBe(true);
  expect(onScreen()).toBe('u-ann');
  expect(getAccounts().accounts.map(a => a.userId)).toEqual(['u-ann']);
});

it('opens straight on the account that was called', async () => {
  await withAnnAndBob();
  phoneStorage.set('@pending_incoming_call', JSON.stringify({
    from: 'p-zed', channelName: 'c1', accountId: 'p-bob', action: 'accept_call', ts: Date.now(),
  }));
  await startApp();
  expect(onScreen()).toBe('u-bob');
  expect(mockReload.calls).toBe(0);
  // Whoever answered from the lock screen has not passed App lock.
  expect(auth.switchNotice).toEqual({ name: 'Bob Test', unlocked: false });
  expect(phoneStorage.has('@pending_incoming_call')).toBe(true);
});

it('never saves a profile that loads late under the next account', async () => {
  await withAnnAndBob();
  let answer: (value: any) => void = () => {};
  mockApi.getProfile.mockImplementationOnce(() => new Promise(r => { answer = r; }));
  await run(() => auth.fetchProfileData('p-ann'));
  await run(() => auth.switchAccount('u-bob'));
  await act(async () => { answer({ data: { _id: 'p-ann', fullName: 'Ann' } }); });
  await settle(20);
  expect(JSON.parse(phoneStorage.get('user')!).profile._id).toBe('p-bob');
});
