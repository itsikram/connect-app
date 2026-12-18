// The accounts signed in on this phone, what follows each of them when another
// one is opened, and which one the app opens for (lib/account*.ts).
import { NativeModules, Platform } from 'react-native';

jest.mock('@react-native-async-storage/async-storage', () => require('../__mocks__/accountSession').asyncStorageMock);
const mockAxios = jest.fn();
jest.mock('axios', () => ({ __esModule: true, default: (...args: any[]) => mockAxios(...args) }));
jest.mock('../src/lib/api', () => ({ clearTokenCache: jest.fn() }));
jest.mock('../src/lib/serverUrl', () => ({ resolveApiBaseUrl: async () => 'https://server/api' }));
jest.mock('../src/lib/pushToken', () => ({ PUSH_TOKEN_STORAGE_KEY: 'fcmToken' }));
jest.mock('../src/lib/config', () => ({ __esModule: true, default: { API_BASE_URL: 'https://server/api' } }));
jest.mock('../src/lib/expoGo', () => ({ isAndroidExpoGo: () => false, isExpoGo: () => false }));
jest.mock('../src/lib/incomingCallAlerts', () => ({
  parseIncomingCallNotificationData: (data: any) => ({
    from: data.callerId,
    channelName: data.channelName,
    isAudio: data.isAudio === 'true',
    accountId: data.accountId,
  }),
}));
const mockTapped = { response: null as any, cleared: 0 };
jest.mock('expo-notifications', () => ({
  getLastNotificationResponseAsync: async () => mockTapped.response,
  clearLastNotificationResponseAsync: async () => {
    mockTapped.cleared += 1;
    mockTapped.response = null;
  },
}));
jest.mock('expo', () => ({ reloadAppAsync: jest.fn() }));

import {
  MAX_ACCOUNTS,
  activateAccount,
  findAccount,
  forgetAccount,
  getAccounts,
  isForOtherAccount,
  isProfileOfSession,
  loadAccounts,
  markExpired,
  rememberAccount,
  replaceToken,
  resetAccountsForTests,
  setActiveAccount,
} from '../src/lib/accountVault';
import { claimAccountData } from '../src/lib/accountData';
import {
  declineCallFor,
  refreshAccountSummaries,
  registerAccountsForPush,
  renewAccounts,
} from '../src/lib/accountSessions';
import { findAccountToOpen } from '../src/lib/accountStart';
import { requestAccountOpen, savePendingOpen, takePendingOpen } from '../src/lib/accountOpen';
import { makeSession, makeToken, phoneStorage, signInAs } from '../__mocks__/accountSession';

const native = {
  saveAccounts: jest.fn(),
  consumePendingAccountOpen: jest.fn(async (): Promise<string | null> => null),
  getPendingCallAction: jest.fn(async (): Promise<any> => null),
};
const remember = (session: any) => rememberAccount(session, session.accessToken);
const stored = (key: string) => JSON.parse(phoneStorage.get(key) || 'null');

beforeEach(async () => {
  Object.defineProperty(Platform, 'OS', { configurable: true, get: () => 'android' });
  NativeModules.CallNotificationModule = native;
  phoneStorage.clear();
  mockTapped.response = null;
  mockTapped.cleared = 0;
  jest.clearAllMocks();
  native.consumePendingAccountOpen.mockResolvedValue(null);
  native.getPendingCallAction.mockResolvedValue(null);
  mockAxios.mockResolvedValue({ data: {} });
  resetAccountsForTests();
  // Ann is in use, Bob is signed in too.
  signInAs('ann');
  await loadAccounts();
  await remember(stored('user'));
  await remember(makeSession('bob'));
});

describe('the stored accounts', () => {
  it('knows the one in use from the session itself', () => {
    expect(getAccounts().active?.userId).toBe('u-ann');
    expect(getAccounts().others.map(a => a.name)).toEqual(['Bob Test']);
  });

  it('survives a restart and stores no token inside the user', async () => {
    resetAccountsForTests();
    await loadAccounts();
    expect(getAccounts().accounts.map(a => a.userId)).toEqual(['u-ann', 'u-bob']);
    expect(stored('connect.accounts.v1').accounts[1].user.accessToken).toBeUndefined();
  });

  it('keeps five, and lets a signed-out one make room', async () => {
    for (const name of ['cat', 'dan', 'eve']) expect(await remember(makeSession(name))).toBe(true);
    expect(getAccounts().accounts).toHaveLength(MAX_ACCOUNTS);
    expect(await remember(makeSession('fay'))).toBe(false);
    await markExpired(findAccount('u-dan')!.token);
    expect(await remember(makeSession('fay'))).toBe(true);
    expect(getAccounts().accounts.map(a => a.userId)).toEqual(['u-ann', 'u-bob', 'u-cat', 'u-eve', 'u-fay']);
  });

  it('opens another one and keeps the newest session of the one it leaves', async () => {
    // A password change gave Ann a new token behind the vault's back.
    const newer = signInAs('ann', { n: 1 });
    expect(await activateAccount('u-bob')).toBe(true);
    expect(stored('user')).toMatchObject({ user_id: 'u-bob', profile: { _id: 'p-bob' } });
    expect(phoneStorage.get('authToken')).toBe(findAccount('u-bob')!.token);
    expect(getAccounts().active?.userId).toBe('u-bob');
    expect(findAccount('u-ann')!.token).toBe(newer.accessToken);
  });

  it('does not open one whose session ended', async () => {
    await markExpired(findAccount('u-bob')!.token);
    expect(await activateAccount('u-bob')).toBe(false);
    expect(stored('user').user_id).toBe('u-ann');
  });

  it('swaps a renewed token in only where the old one still is', async () => {
    const old = phoneStorage.get('authToken')!;
    const fresh = makeToken('u-ann', { n: 2 });
    expect(await replaceToken('u-ann', old, fresh)).toBe(true);
    expect(phoneStorage.get('authToken')).toBe(fresh);
    expect(await replaceToken('u-ann', old, makeToken('u-ann', { n: 3 }))).toBe(false);
    expect(phoneStorage.get('authToken')).toBe(fresh);
  });

  it('tells Android who is signed in, and forgets who is not', async () => {
    const told = () => JSON.parse(native.saveAccounts.mock.calls.at(-1)![0]);
    expect(told()).toMatchObject({
      active: 'p-ann',
      api: 'https://server/api',
      accounts: { 'p-bob': { name: 'Bob Test', token: findAccount('u-bob')!.token } },
    });
    await forgetAccount('u-bob');
    expect(Object.keys(told().accounts)).toEqual(['p-ann']);
  });

  it('only calls a notification another account’s when that one is signed in here', async () => {
    expect(isForOtherAccount({ accountId: 'p-bob' })).toBe(true);
    expect(isForOtherAccount({ accountId: 'p-ann' })).toBe(false);
    expect(isForOtherAccount({ accountId: 'p-stranger' })).toBe(false);
    expect(isForOtherAccount({})).toBe(false);
    expect(isForOtherAccount(null)).toBe(false);
  });

  it('spots a profile that loaded for the account used before', () => {
    expect(isProfileOfSession({ profile: 'p-bob' }, { _id: 'p-ann' })).toBe(false);
    expect(isProfileOfSession({ profile: { _id: 'p-ann' } }, { _id: 'p-ann' })).toBe(true);
    expect(isProfileOfSession({}, { _id: 'p-ann' })).toBe(true);
  });
});

describe('data kept only on this phone', () => {
  it('follows its account', async () => {
    phoneStorage.set('bloodPressureReadings', 'ann’s');
    phoneStorage.set('feedBoost:1', 'ann’s');
    phoneStorage.set('themeMode', 'dark');
    // From before accounts could be switched: it is Ann's.
    expect(await claimAccountData('u-ann')).toBe(false);
    expect(await claimAccountData('u-bob')).toBe(true);
    expect(phoneStorage.has('bloodPressureReadings')).toBe(false);
    expect(phoneStorage.has('feedBoost:1')).toBe(false);
    expect(phoneStorage.get('themeMode')).toBe('dark');

    phoneStorage.set('bloodPressureReadings', 'bob’s');
    await claimAccountData('u-ann');
    expect(phoneStorage.get('bloodPressureReadings')).toBe('ann’s');
    expect(phoneStorage.get('feedBoost:1')).toBe('ann’s');
    await claimAccountData('u-bob');
    expect(phoneStorage.get('bloodPressureReadings')).toBe('bob’s');
  });
});

describe('requests for accounts that are not in use', () => {
  it('renews every session once a day, each with its own token', async () => {
    mockAxios.mockImplementation(async ({ headers }: any) => ({
      data: { accessToken: `${headers.Authorization}.new`, account: { unreadMessages: 3 } },
    }));
    const [ann, bob] = getAccounts().accounts.map(a => a.token);
    await renewAccounts();
    expect(mockAxios.mock.calls.map(([c]) => c.headers.Authorization)).toEqual([ann, bob]);
    expect(phoneStorage.get('authToken')).toBe(`${ann}.new`);
    await renewAccounts();
    expect(mockAxios).toHaveBeenCalledTimes(2);
  });

  it('shows what is new, and notices a session that ended', async () => {
    mockAxios.mockResolvedValueOnce({ data: { account: { name: 'Bobby', unreadMessages: 2, unseenNotifications: 1 } } });
    await refreshAccountSummaries({ force: true });
    expect(getAccounts().unreadElsewhere).toBe(3);
    expect(getAccounts().others[0].name).toBe('Bobby');
    mockAxios.mockRejectedValueOnce({ response: { status: 401 } });
    await refreshAccountSummaries({ force: true });
    expect(getAccounts().others[0].expired).toBe(true);
    expect(getAccounts().unreadElsewhere).toBe(0);
  });

  it('registers this phone for the others once', async () => {
    phoneStorage.set('fcmToken', 'phone-token');
    await registerAccountsForPush();
    await registerAccountsForPush();
    expect(mockAxios).toHaveBeenCalledTimes(1);
    expect(mockAxios.mock.calls[0][0]).toMatchObject({
      url: 'https://server/api/notification/token/register',
      data: { token: 'phone-token' },
      headers: { Authorization: findAccount('u-bob')!.token },
    });
  });

  it('declines a call as the account that was called', async () => {
    await declineCallFor({ accountId: 'p-bob', callerId: 'p-zed', channelName: 'c1', isAudio: 'true' });
    expect(mockAxios.mock.calls[0][0]).toMatchObject({
      url: 'https://server/api/notification/call/reject-push',
      data: { callerId: 'p-zed', channelName: 'c1', isAudio: 'true' },
      headers: { Authorization: findAccount('u-bob')!.token },
    });
  });
});

describe('what the app was opened for', () => {
  const call = { callerId: 'p-zed', from: 'p-zed', channelName: 'c1', isAudio: true, ts: Date.now() };

  it('is nothing special most of the time', async () => {
    expect(await findAccountToOpen()).toBeNull();
  });

  it('is an answered call of another account, which is kept for the call screen', async () => {
    native.getPendingCallAction.mockResolvedValueOnce({ ...call, ts: undefined, accountId: 'p-bob', action: 'accept_call' });
    expect(await findAccountToOpen()).toBe('p-bob');
    expect(stored('@pending_incoming_call')).toMatchObject({ accountId: 'p-bob', channelName: 'c1', autoAccept: true });
  });

  it('is a call of the account in use: stays, and keeps the call', async () => {
    native.getPendingCallAction.mockResolvedValueOnce({ ...call, accountId: 'p-ann' });
    expect(await findAccountToOpen()).toBeNull();
    expect(stored('@pending_incoming_call')).toMatchObject({ channelName: 'c1' });
  });

  it('is a tapped chat of another account', async () => {
    const data = { type: 'chat', accountId: 'p-bob', senderId: 'p-zed' };
    mockTapped.response = { actionIdentifier: 'default', notification: { date: Date.now(), request: { content: { data } } } };
    expect(await findAccountToOpen()).toBe('p-bob');
    expect(mockTapped.cleared).toBe(1);
    // Not for Ann...
    expect(await findAccountToOpen()).toBe('p-bob');
    setActiveAccount('u-bob');
    expect(await takePendingOpen()).toEqual(data);
    // ...and only once.
    expect(await takePendingOpen()).toBeNull();
  });

  it('is a tapped notification Android drew by itself', async () => {
    native.consumePendingAccountOpen.mockResolvedValueOnce(JSON.stringify({ type: 'like', accountId: 'p-bob' }));
    expect(await findAccountToOpen()).toBe('p-bob');
  });

  it('ignores a call that is long over, and what was tapped for the account in use', async () => {
    const tapped = (data: object, ago: number) => ({
      actionIdentifier: 'accept_call',
      notification: { date: Date.now() - ago, request: { content: { data } } },
    });
    mockTapped.response = tapped({ type: 'incoming_call', accountId: 'p-bob', ...call }, 10 * 60 * 1000);
    expect(await findAccountToOpen()).toBeNull();
    mockTapped.response = tapped({ type: 'chat', accountId: 'p-ann' }, 0);
    expect(await findAccountToOpen()).toBeNull();
    expect(mockTapped.response).not.toBeNull();
  });

  it('finds a request made while no screen could switch', async () => {
    await requestAccountOpen({ accountId: 'p-bob', data: { type: 'chat', accountId: 'p-bob' } });
    expect(await findAccountToOpen()).toBe('p-bob');
  });

  it('never hands one account’s notification to another', async () => {
    await savePendingOpen('p-bob', { type: 'chat' });
    expect(await takePendingOpen()).toBeNull();
  });
});
