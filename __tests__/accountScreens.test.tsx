// What people see of having several accounts: the switcher, the login screen
// while adding one, the list on the login screen, and Settings → Account.
import React from 'react';
import { Alert, AppState, DeviceEventEmitter, Modal, NativeModules, Platform } from 'react-native';
import renderer, { act } from 'react-test-renderer';

jest.mock('@react-native-async-storage/async-storage', () => require('../__mocks__/accountSession').asyncStorageMock);
jest.mock('../src/lib/config', () => ({ __esModule: true, default: { API_BASE_URL: 'https://server/api' } }));
const mockSessions = {
  refreshAccountSummaries: jest.fn(async () => {}),
  registerAccountsForPush: jest.fn(async () => {}),
  renewAccounts: jest.fn(async () => {}),
  declineCallFor: jest.fn(async (..._a: any[]) => {}),
};
jest.mock('../src/lib/accountSessions', () => ({
  refreshAccountSummaries: () => mockSessions.refreshAccountSummaries(),
  registerAccountsForPush: () => mockSessions.registerAccountsForPush(),
  renewAccounts: () => mockSessions.renewAccounts(),
  declineCallFor: (...a: any[]) => mockSessions.declineCallFor(...a),
}));
jest.mock('expo', () => ({}));
jest.mock('expo-notifications', () => ({}));
jest.mock('../src/lib/expoGo', () => ({ isAndroidExpoGo: () => false, isExpoGo: () => true }));
const mockStopAlert = jest.fn(async (..._a: any[]) => {});
jest.mock('../src/lib/incomingCallAlerts', () => ({
  stopIncomingCallAlert: (...a: any[]) => mockStopAlert(...a),
  stopRingingForHandledCall: jest.fn(async () => {}),
  parseIncomingCallNotificationData: (d: any) => ({ from: d.callerId, channelName: d.channelName, accountId: d.accountId }),
}));
jest.mock('../src/lib/callSession', () => ({ wasCallHandled: () => false, isCallBusy: () => false }));
jest.mock('../src/lib/callStatus', () => ({ notifyCallerRinging: jest.fn() }));
const mockApiPost = jest.fn(async (..._a: any[]) => ({}));
jest.mock('../src/lib/api', () => ({ __esModule: true, default: { post: (...a: any[]) => mockApiPost(...a) } }));
const mockNavigate = jest.fn();
let mockFocused = true;
jest.mock('@react-navigation/native', () => {
  const navigation = { navigate: (...a: any[]) => mockNavigate(...a) };
  return { useNavigation: () => navigation, useIsFocused: () => mockFocused };
});
jest.mock('react-native-safe-area-context', () => require('react-native-safe-area-context/jest/mock').default);
jest.mock('react-native-vector-icons/MaterialIcons', () => 'Icon', { virtual: true });
jest.mock('react-native-vector-icons/Ionicons', () => 'Icon', { virtual: true });
jest.mock('../src/contexts/ThemeContext', () => {
  const { themes } = require('../src/theme/colors');
  return { useTheme: () => ({ isDarkMode: true, colors: themes.dark }) };
});
const mockToast = { showError: jest.fn(), showInfo: jest.fn(), showSuccess: jest.fn() };
jest.mock('../src/contexts/ToastContext', () => ({ useToast: () => mockToast }));
jest.mock('../src/contexts/AuthContext', () => ({ AuthContext: require('react').createContext({}) }));
jest.mock('../src/components/ProfileImage', () => 'ProfileImage');
jest.mock('../src/components/glass/GlassSheetFill', () => ({ __esModule: true, default: () => null, useGlassFillColor: (c: any) => c }));
jest.mock('../src/components/SystemBarsModal', () => require('react-native').Modal);
jest.mock('../src/components/Logo', () => 'Logo');
jest.mock('../src/components/KeyboardSafeView', () => 'KeyboardSafeView');
jest.mock('../src/components/FaceCapture', () => 'FaceCapture');
jest.mock('../src/components/ForgotPasswordModal', () => 'ForgotPasswordModal');
jest.mock('../src/components/VoiceTextInput', () => 'VoiceTextInput');
jest.mock('react-native-toast-message', () => {
  const Toast: any = () => null;
  Toast.show = jest.fn();
  return { __esModule: true, default: Toast };
});
jest.mock('../src/lib/deviceSecurity', () => ({
  getDeviceSecurityStatus: async () => ({ hasLock: true, label: 'Fingerprint' }),
  offerDeviceLogin: jest.fn(async () => {}),
}));

import AccountSwitcher from '../src/components/accounts/AccountSwitcher';
import AccountsCard from '../src/components/settings/AccountsCard';
import LoginScreen from '../src/screens/LoginScreen';
import { AuthContext } from '../src/contexts/AuthContext';
import { setAppLockShown } from '../src/lib/appLockState';
import { openAccountSwitcher } from '../src/lib/accountOpen';
import { handleIncomingCallNotificationAction } from '../src/lib/callNotificationActions';
import { CALL_EVENTS } from '../src/lib/callEvents';
import {
  findAccount, loadAccounts, markExpired, rememberAccount, resetAccountsForTests, updateAccount,
} from '../src/lib/accountVault';
import { makeSession, phoneStorage, signInAs } from '../__mocks__/accountSession';

// The first render loads most of React Native, which is slow on a busy PC.
jest.setTimeout(30000);

const auth = {
  user: { user_id: 'u-ann' } as any,
  switchNotice: null as any,
  switchAccount: jest.fn(async (..._a: any[]): Promise<any> => ({ success: true })),
  removeAccount: jest.fn(async (..._a: any[]) => true),
  logout: jest.fn(async (..._a: any[]) => {}),
  login: jest.fn(async (..._a: any[]): Promise<any> => ({ success: true, user: { user_id: 'u-ann' } })),
  deviceLoginAccount: null as any,
};
let tree: renderer.ReactTestRenderer;
const wrap = (element: React.ReactElement) => (
  <AuthContext.Provider value={{ ...auth } as any}>{element}</AuthContext.Provider>
);
const show = (element: React.ReactElement) =>
  act(async () => { tree = renderer.create(wrap(element)); });
const byLabel = (label: string) =>
  tree.root.findAll(n => n.props.accessibilityLabel === label && typeof n.props.onPress === 'function')[0];
const allText = () =>
  tree.root
    .findAll(n => (n.type as any) === 'Text' || (n.type as any)?.displayName === 'Text')
    .map(n => [n.props.children].flat(5).filter(c => typeof c !== 'object').join(''))
    .join('\n');
const press = (label: string) => act(async () => { await byLabel(label).props.onPress(); });
const pressText = (text: string) => act(async () => {
  let node: any = tree.root.findAll(n => n.props.children === text)[0];
  while (node && typeof node.props.onPress !== 'function') node = node.parent;
  await node.props.onPress();
});
const choose = (text: string) => act(async () => {
  await (Alert.alert as jest.Mock).mock.calls.at(-1)[2].find((b: any) => b.text === text).onPress();
});

beforeEach(async () => {
  Object.defineProperty(Platform, 'OS', { configurable: true, get: () => 'android' });
  NativeModules.CallNotificationModule = undefined;
  jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  jest.clearAllMocks();
  phoneStorage.clear();
  setAppLockShown(false);
  mockFocused = true;
  Object.assign(auth, { user: { user_id: 'u-ann' }, switchNotice: null, deviceLoginAccount: null });
  auth.switchAccount.mockResolvedValue({ success: true });
  resetAccountsForTests();
  signInAs('ann');
  await loadAccounts();
  for (const name of ['ann', 'bob']) {
    const session = makeSession(name);
    await rememberAccount(session, session.accessToken);
  }
  await updateAccount('u-bob', { unread: 4 });
});
afterEach(() => act(async () => { tree?.unmount(); }));

describe('the switcher', () => {
  const sheet = () => tree.root.findAllByType(Modal)[0];
  const open = () => act(async () => openAccountSwitcher());

  it('lists the accounts, with the one in use and what is new in the other', async () => {
    await show(<AccountSwitcher />);
    expect(sheet()).toBeUndefined();
    await open();
    expect(byLabel('Ann Test, in use now').props.disabled).toBe(true);
    await press('Switch to Bob Test, 4 new');
    expect(auth.switchAccount).toHaveBeenCalledWith('u-bob');
    expect(sheet()).toBeUndefined();
  });

  it('leads to adding and managing accounts', async () => {
    await show(<AccountSwitcher />);
    await open();
    await pressText('Add another account');
    expect(mockNavigate).toHaveBeenLastCalledWith('AddAccount', undefined);
    await open();
    await pressText('Manage accounts');
    expect(mockNavigate).toHaveBeenLastCalledWith('Menu', { screen: 'Settings', params: { tab: 'account' } });
  });

  it('sends an account whose session ended to log in, with its email filled in', async () => {
    await markExpired(findAccount('u-bob')!.token);
    auth.switchAccount.mockResolvedValue({ success: false, code: 'expired', error: 'Log in again' });
    await show(<AccountSwitcher />);
    await open();
    await press('Log in again as Bob Test');
    expect(mockNavigate).toHaveBeenCalledWith('AddAccount', { email: 'bob@example.com' });
  });

  it('never shows on top of App lock', async () => {
    await show(<AccountSwitcher />);
    await open();
    await act(async () => setAppLockShown(true));
    expect(sheet()).toBeUndefined();
    await act(async () => setAppLockShown(false));
    expect(sheet()).toBeUndefined();
  });

  it('says which account is open now after a switch, once', async () => {
    auth.switchNotice = { name: 'Bob Test', unlocked: true };
    await show(<AccountSwitcher />);
    await act(async () => tree.update(wrap(<AccountSwitcher />)));
    expect(mockToast.showInfo.mock.calls).toEqual([["You're now using Connect as Bob Test"]]);
  });
});

describe('calls for an account that is not in use', () => {
  const call = { type: 'incoming_call', accountId: 'p-bob', callerId: 'p-zed', channelName: 'c1', isAudio: 'true' };
  const shown = jest.fn();
  beforeEach(() => { shown.mockClear(); DeviceEventEmitter.addListener(CALL_EVENTS.INCOMING_FROM_PUSH, shown); });

  it('open that account when answered, and never this account’s call screen', async () => {
    await show(<AccountSwitcher />);
    await act(async () => handleIncomingCallNotificationAction(call, 'accept_call'));
    // Anyone can press a notification: App lock must ask again.
    expect(auth.switchAccount).toHaveBeenCalledWith('u-bob', { unlocked: false });
    expect(JSON.parse(phoneStorage.get('@pending_incoming_call')!)).toMatchObject({ accountId: 'p-bob', autoAccept: true });
    expect(shown).not.toHaveBeenCalled();
  });

  it('just ring when nobody touched them', async () => {
    await show(<AccountSwitcher />);
    await act(async () => handleIncomingCallNotificationAction(call));
    expect(auth.switchAccount).not.toHaveBeenCalled();
    expect(shown).not.toHaveBeenCalled();
  });

  it('are declined as that account, without switching', async () => {
    await show(<AccountSwitcher />);
    await act(async () => handleIncomingCallNotificationAction(call, 'reject_call'));
    expect(mockSessions.declineCallFor).toHaveBeenCalledWith(call);
    expect(mockApiPost).not.toHaveBeenCalled();
    expect(auth.switchAccount).not.toHaveBeenCalled();
  });

  it('cannot interrupt a call: says so and forgets them', async () => {
    auth.switchAccount.mockResolvedValue({ success: false, code: 'call', error: 'Finish your call first' });
    await show(<AccountSwitcher />);
    await act(async () => handleIncomingCallNotificationAction(call, 'accept_call'));
    expect(mockToast.showError).toHaveBeenCalledWith('Finish your call first');
    expect(phoneStorage.has('@pending_incoming_call')).toBe(false);
    expect(mockStopAlert).toHaveBeenCalledWith('c1');
  });

  it('of the account in use work as always', async () => {
    await show(<AccountSwitcher />);
    await act(async () => handleIncomingCallNotificationAction({ ...call, accountId: 'p-ann' }, 'accept_call'));
    expect(shown).toHaveBeenCalledWith(expect.objectContaining({ channelName: 'c1', autoAccept: true }));
    expect(auth.switchAccount).not.toHaveBeenCalled();
  });

  it('finds a notification Android drew by itself when the app comes back', async () => {
    const handlers: ((s: string) => void)[] = [];
    jest.spyOn(AppState, 'addEventListener').mockImplementation((_t: any, h: any) => {
      handlers.push(h);
      return { remove: () => {} } as any;
    });
    NativeModules.CallNotificationModule = {
      consumePendingAccountOpen: async () => JSON.stringify({ type: 'like', accountId: 'p-bob' }),
    };
    await show(<AccountSwitcher />);
    await act(async () => handlers.forEach(h => h('active')));
    expect(auth.switchAccount).toHaveBeenCalledWith('u-bob', { unlocked: false });
    (AppState.addEventListener as jest.Mock).mockRestore();
  });
});

describe('the login screen', () => {
  const field = (label: string) => tree.root.findAll(n => n.props.accessibilityLabel === label && n.props.onChangeText)[0];

  it('adds an account: can be left, and says the other one stays', async () => {
    await show(<LoginScreen />);
    expect(allText()).toContain('You stay logged in to the one you use now.');
    expect(allText()).not.toContain('or log in to another account');
    await pressText('Sign up');
    expect(mockNavigate).toHaveBeenLastCalledWith('CreateAccount');
    await press('Back to Connect');
    expect(mockNavigate).toHaveBeenLastCalledWith('Home');
  });

  it('keeps nothing typed once it is left', async () => {
    await show(<LoginScreen />);
    await act(async () => field('Password').props.onChangeText('secret'));
    expect(field('Password').props.value).toBe('secret');
    mockFocused = false;
    await act(async () => tree.update(wrap(<LoginScreen />)));
    expect(field('Password').props.value).toBe('');
  });

  it('fills in the email of an account that must log in again', async () => {
    await show(<LoginScreen route={{ params: { email: 'bob@example.com' } }} />);
    expect(field('Email address').props.value).toBe('bob@example.com');
  });

  it('lists the accounts still signed in when nobody is in use', async () => {
    auth.user = null;
    auth.deviceLoginAccount = { userId: 'u-bob', firstName: 'Bob' };
    await markExpired(findAccount('u-ann')!.token);
    await show(<LoginScreen />);
    expect(allText()).toContain('or log in to another account');
    // Bob opens from the list; a second way in would only confuse.
    expect(allText()).not.toContain('Continue as Bob');
    await press('Switch to Bob Test, 4 new');
    expect(auth.switchAccount).toHaveBeenCalledWith('u-bob', { unlocked: false });
    auth.switchAccount.mockResolvedValue({ success: false, code: 'expired' });
    await press('Log in again as Ann Test');
    expect(field('Email address').props.value).toBe('ann@example.com');
    await press('Remove Bob Test from this phone');
    expect(auth.removeAccount).not.toHaveBeenCalled();
    await choose('Log out');
    expect(auth.removeAccount).toHaveBeenCalledWith('u-bob');
  });
});

describe('Settings → Account', () => {
  it('logs out of one or of all, after asking', async () => {
    await show(<AccountsCard />);
    await press('Log out of Bob Test');
    expect(auth.removeAccount).not.toHaveBeenCalled();
    await choose('Log out');
    expect(auth.removeAccount).toHaveBeenCalledWith('u-bob');
    await press('Log out all');
    await choose('Log out');
    expect(auth.logout).toHaveBeenCalledWith({ all: true });
  });
});
