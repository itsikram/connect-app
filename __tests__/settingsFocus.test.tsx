// Header search -> one setting: every setting in the search list lights up its
// own row or card on its page, and the page scrolls there.
import React from 'react';
import renderer, { act } from 'react-test-renderer';
import { Platform, ScrollView, StyleSheet, View } from 'react-native';

// The row "Works without internet" is there on phones that can do it.
jest.mock('../src/lib/lan/native', () => ({ lanLinkNative: { supported: true } }));
jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);
const mockAnswer = (url: string): any => {
  if (url.includes('feed')) return { order: 'ranked', topics: [], picked: [], learned: [], snoozed: [], hiddenCount: 2 };
  if (url.includes('drive')) return { available: true, connected: true, enabled: true, email: 'ann@example.com' };
  return { isShareLocation: true, themeMode: 'dark', language: 'eng' };
};
jest.mock('../src/lib/api', () => ({
  __esModule: true,
  default: {
    get: async (url: string) => ({ status: 200, data: mockAnswer(url) }),
    post: async () => ({ status: 200, data: {} }),
    put: async () => ({ status: 200, data: {} }),
  },
  authAPI: {},
  pushAPI: {},
  userAPI: {},
  clearTokenCache: jest.fn(),
}));
const mockProfile = { _id: 'p1', username: 'ann', schools: [], workPlaces: [], user: { firstName: 'Ann', email: 'ann@example.com' } };
jest.mock('react-redux', () => ({
  useSelector: (pick: any) => pick({ profile: mockProfile }),
  useDispatch: () => jest.fn(),
}));
jest.mock('../src/reducers/profileReducer', () => ({ setProfile: jest.fn(), updateProfileField: jest.fn() }));
jest.mock('../src/contexts/AuthContext', () => ({
  AuthContext: require('react').createContext({ user: { profile: 'p1', user_id: 'u1' }, logout: () => {}, removeAccount: () => {} }),
}));
jest.mock('../src/contexts/ThemeContext', () => {
  const { themes } = jest.requireActual('../src/theme/colors');
  return { useTheme: () => ({ colors: themes.dark, isDarkMode: true, currentTheme: 'dark', setTheme: jest.fn() }) };
});
const mockToast = { showSuccess: jest.fn(), showError: jest.fn() };
jest.mock('../src/contexts/ToastContext', () => ({ useToast: () => mockToast }));
jest.mock('../src/lib/connectSounds', () => ({ persistConnectSoundsMap: jest.fn() }));
jest.mock('../src/lib/ringtoneAssets', () => ({
  RINGTONE_OPTIONS: [{ label: 'Default Ringtone', value: '1' }],
  normalizeRingtoneId: () => '1',
  persistRingtonePreference: async () => '1',
  playRingtonePreview: async () => {},
  stopRingtonePreview: async () => {},
}));
jest.mock('../src/lib/push', () => ({ getOrCreateFcmToken: async () => 'this-phone' }));
// As on the iPhone app installed with Sideloadly, so its own setting is shown too.
jest.mock('../src/lib/iosBackground', () => ({
  keepAliveAvailable: () => true,
  getStayConnected: async () => true,
  setStayConnected: jest.fn(async () => {}),
}));
// A build that has the home screen widgets, on a phone that lets the app add them.
jest.mock('../src/lib/assistantWidget', () => ({
  hasAssistantWidgets: () => true,
  canAddAssistantWidget: async () => true,
  addAssistantWidget: jest.fn(),
}));
const mockAllowed = async () => ({ granted: true, canAskAgain: true });
jest.mock('expo-notifications', () => ({ getPermissionsAsync: () => mockAllowed() }));
jest.mock('expo-location', () => ({ getForegroundPermissionsAsync: () => mockAllowed() }));
jest.mock('expo-media-library', () => ({ getPermissionsAsync: () => mockAllowed() }));
jest.mock('expo-camera', () => ({ Camera: { getCameraPermissionsAsync: () => mockAllowed() } }));
jest.mock('../src/lib/avCompat', () => ({ Audio: { getPermissionsAsync: () => mockAllowed() } }));
jest.mock('../src/lib/incomingCallScreenPermissions', () => ({
  getIncomingCallScreenStatus: async () => ({ fullScreenIntent: true, overlay: true }),
}));
jest.mock('../src/lib/deviceSecurity', () => ({
  getDeviceSecurityStatus: async () => ({
    supported: true, hasLock: true, canChooseBiometrics: true, hasBiometrics: true, hasBiometricHardware: true,
    usesBiometrics: true, biometricName: 'fingerprint', label: 'Fingerprint',
  }),
}));
jest.mock('../src/lib/biometricSettings', () => ({ setBiometricUnlockEnabled: jest.fn() }));
jest.mock('../src/lib/appLockSettings', () => ({
  getAppLockEnabled: async () => false,
  setAppLockEnabled: jest.fn(),
  subscribeAppLock: () => () => {},
}));
jest.mock('../src/lib/accountSessions', () => ({ refreshAccountSummaries: jest.fn() }));
jest.mock('../src/lib/accountVault', () => ({
  MAX_ACCOUNTS: 5,
  rememberSessionInUse: jest.fn(),
  useAccounts: () => ({ accounts: [], active: null, others: [], canAdd: true }),
}));
jest.mock('../src/components/accounts/AccountRow', () => ({ __esModule: true, default: 'AccountRow', accountName: () => '' }));
jest.mock('../src/components/accounts/useOpenAccount', () => ({ ADD_ACCOUNT_SCREEN: 'AddAccount', useOpenAccount: () => jest.fn() }));
jest.mock('../src/components/FaceCapture', () => 'FaceCapture');
jest.mock('expo-image-picker', () => ({ launchImageLibraryAsync: jest.fn() }));
jest.mock('../src/utils/imageUpload', () => ({ compatibleImagePickerOptions: {}, normalizeImageAsset: (a: any) => a }));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
jest.mock('expo-file-system/legacy', () => ({ cacheDirectory: 'file:///cache/' }));
const mockNav = { push: jest.fn(), navigate: jest.fn(), addListener: () => () => {} };
const mockRoute = { params: undefined as any };
jest.mock('../src/assistant/assistantState', () => {
  const state = {
    allowed: true, loaded: true, voiceEnabled: true,
    assistant: { name: 'Maya', callMe: '', language: 'both', style: 'friendly', setupDone: true },
    voice: { choice: 'device', label: '', note: '' },
  };
  return {
    useAssistant: () => state, getAssistant: () => state, onAssistantChange: () => () => {}, onVoiceGone: () => () => {},
    refreshAssistant: async () => state,
    listMemories: async () => ({ memories: [], max: 500 }),
    listVoices: async () => ({ ready: [], mine: null, connects: [], allowed: [], charactersToday: 0, charactersPerDay: 3000 }),
  };
});
jest.mock('../src/components/assistant/SampleButton', () => 'SampleButton');
jest.mock('../src/components/assistant/VoiceMaker', () => 'VoiceMaker');
jest.mock('@react-navigation/native', () => ({ useNavigation: () => mockNav, useRoute: () => mockRoute }));
jest.mock('react-native-vector-icons/MaterialIcons', () => 'Icon', { virtual: true });
jest.mock('../src/components/VoiceTextInput', () => 'VoiceTextInput');
jest.mock('../src/components/KeyboardSafeView', () => ({ children }: any) => children);
jest.mock('../src/components/ScreenHeader', () => 'ScreenHeader');
jest.mock('../src/components/glass', () => ({
  BelowGlassHeader: ({ children }: any) => children,
  useGlassHeaderInset: () => 60,
}));

import Settings from '../src/screens/Settings';
import { SettingsProvider } from '../src/contexts/SettingsContext';
import { APP_SEARCH_ITEMS } from '../src/data/appSearchIndex';

jest.setTimeout(60000);
const initialOS = Platform.OS;
let tree: renderer.ReactTestRenderer;
const element = () => <SettingsProvider><Settings /></SettingsProvider>;
const settle = (ms: number) => act(async () => { await jest.advanceTimersByTimeAsync(ms); });
const glows = () => tree.root.findAll((n) => n.props?.testID === 'settings-found' && typeof n.type === 'string');
/** What the lit row or card says. */
const litText = () => {
  let node: any = glows()[0]?.parent?.parent;
  while (node && !(typeof node.type === 'string' && node.props?.collapsable === false)) node = node.parent;
  return node ? JSON.stringify(textOf(node)) : '';
};
const textOf = (node: any): any[] =>
  node.children.flatMap((child: any) => (typeof child === 'string' ? [child] : textOf(child)));

beforeAll(() => {
  Platform.OS = 'android';
  jest.useFakeTimers();
  jest.spyOn(console, 'error').mockImplementation(() => {});
  jest.spyOn(console, 'log').mockImplementation(() => {});
});
afterAll(() => {
  Platform.OS = initialOS;
  jest.useRealTimers();
});
afterEach(async () => {
  await act(async () => tree?.unmount());
  Platform.OS = 'android';
});

const rows = APP_SEARCH_ITEMS.filter((item) => item.kind === 'Setting');
// The rows whose own label changes with the phone.
const SAYS: Record<string, string> = { Unlock: 'Unlock with', 'Phone lock sign-in': 'Sign in with' };

it.each(rows.map((item) => [item.hint, item.label, item] as const))('%s: %s', async (_hint, _label, item) => {
  // An iPhone-only setting is hidden on Android, so it is opened as on an iPhone.
  Platform.OS = item.iosOnly ? 'ios' : 'android';
  const { params } = item.target![1] as any;
  mockRoute.params = { ...params, focusAt: 1 };
  await act(async () => { tree = renderer.create(element()); });
  await settle(100);
  expect(glows()).toHaveLength(1);
  expect(litText()).toContain(SAYS[params.focus] || params.focus);
  await settle(4000);
  expect(glows()).toHaveLength(0);
});

it('lights nothing when only a section was asked for, or an unknown setting', async () => {
  for (const focus of [undefined, 'Nothing like this']) {
    mockRoute.params = { tab: 'privacy', focus, focusAt: 1 };
    await act(async () => { tree = renderer.create(element()); });
    await settle(500);
    expect(glows()).toHaveLength(0);
    await act(async () => tree.unmount());
  }
});

it('shows the same setting again when it is asked for again', async () => {
  mockRoute.params = { tab: 'privacy', focus: 'Share my location', focusAt: 1 };
  await act(async () => { tree = renderer.create(element()); });
  await settle(4000);
  expect(glows()).toHaveLength(0);
  mockRoute.params = { ...mockRoute.params, focusAt: 2 };
  await act(async () => { tree.update(element()); });
  expect(glows()).toHaveLength(1);
});

describe('scrolling', () => {
  const scrollTo = (ScrollView as any).prototype.scrollTo as jest.Mock;
  const measureLayout = (View as any).prototype.measureLayout as jest.Mock;
  // The row sits at 900 and is 60 high.
  beforeEach(() => measureLayout.mockImplementation((_to, done) => done(0, 900, 300, 60)));
  afterEach(() => measureLayout.mockReset());
  const open = async (focus: string) => {
    scrollTo.mockClear();
    mockRoute.params = { tab: 'account', focus, focusAt: 1 };
    await act(async () => { tree = renderer.create(element()); });
    const scroll = tree.root.findAll((n) => n.props?.onScrollBeginDrag && n.props?.onLayout)[0];
    await act(async () => scroll.props.onLayout({ nativeEvent: { layout: { height: 600 } } }));
    return scroll;
  };

  it('puts the row in the middle of the screen', async () => {
    await open('Delete account');
    await settle(400);
    expect(scrollTo).toHaveBeenLastCalledWith({ y: 630, animated: true });
  });

  it('leaves the page alone once a finger scrolls it', async () => {
    const scroll = await open('Delete account');
    await act(async () => scroll.props.onScrollBeginDrag());
    scrollTo.mockClear();
    await settle(2000);
    expect(scrollTo).not.toHaveBeenCalled();
  });
});

it('draws the light behind the row without catching taps', async () => {
  mockRoute.params = { tab: 'account', focus: 'Password', focusAt: 1 };
  await act(async () => { tree = renderer.create(element()); });
  const glow = glows()[0];
  expect(glow.props.pointerEvents).toBe('none');
  expect(StyleSheet.flatten(glow.props.style).position).toBe('absolute');
});
