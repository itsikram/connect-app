// The header search: Connect's own settings, features and screens next to
// people, posts and videos, and what a tap on each one opens.
import React from 'react';
import renderer, { act } from 'react-test-renderer';
import { Alert, Platform } from 'react-native';

const mockStorage = new Map<string, string>();
jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: {
    getItem: async (key: string) => mockStorage.get(key) ?? null,
    setItem: async (key: string, value: string) => { mockStorage.set(key, value); },
  },
}));
const mockServer = { fail: false, users: [] as any[] };
const mockGet = jest.fn(async (_url: string): Promise<any> => {
  if (mockServer.fail) throw new Error('offline');
  return { data: { users: mockServer.users, posts: [], videos: [] } };
});
jest.mock('../src/lib/api', () => ({ __esModule: true, default: { get: (url: string) => mockGet(url) } }));
const mockNavigation = { navigate: jest.fn() };
jest.mock('@react-navigation/native', () => ({ useNavigation: () => mockNavigation }));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
jest.mock('react-native-vector-icons/MaterialIcons', () => 'Icon', { virtual: true });
jest.mock('../src/contexts/ThemeContext', () => {
  const { themes } = jest.requireActual('../src/theme/colors');
  return { useTheme: () => ({ colors: themes.dark, isDarkMode: true }) };
});
const mockChess = jest.fn();
jest.mock('../src/contexts/ChessGameContext', () => ({ useChessGame: () => ({ setChessGameActive: mockChess }) }));
const mockFlags: Record<string, boolean> = {};
jest.mock('../src/contexts/FeatureFlagContext', () => ({ useFeatureFlag: (name: string) => Boolean(mockFlags[name]) }));
const mockLogout = jest.fn();
jest.mock('../src/contexts/AuthContext', () => ({
  AuthContext: require('react').createContext({ logout: () => mockLogout() }),
}));
jest.mock('../src/lib/accountVault', () => ({ useAccounts: () => ({ others: [] }) }));
const mockSwitcher = jest.fn();
jest.mock('../src/lib/accountOpen', () => ({ openAccountSwitcher: () => mockSwitcher() }));
jest.mock('../src/components/SystemBarsModal', () => ({ visible, children }: any) => (visible ? children : null));
jest.mock('../src/components/KeyboardSafeView', () => ({ children }: any) => children);
jest.mock('../src/components/VoiceTextInput', () => 'VoiceTextInput');
jest.mock('../src/components/AppTileIcon', () => 'AppTileIcon');
jest.mock('../src/components/UserPP', () => 'UserPP');

import SearchModal from '../src/components/SearchModal';

jest.setTimeout(60000);
const initialOS = Platform.OS;
let tree: renderer.ReactTestRenderer;
const props = {
  onClose: jest.fn(),
  onOpenNotifications: jest.fn(),
  onOpenAIAgent: jest.fn(),
  onOpenAIVoice: jest.fn(),
};
const wait = (ms: number) => act(async () => { await jest.advanceTimersByTimeAsync(ms); });
const open = async () => {
  await act(async () => { tree = renderer.create(<SearchModal visible {...props} />); });
};
const type = async (text: string, ms = 400) => {
  await act(async () => tree.root.findByType('VoiceTextInput' as any).props.onChangeText(text));
  if (ms) await wait(ms);
};
const RESULT = /, /;
const results = () =>
  tree.root
    .findAll((n) => typeof n.type !== 'string' && n.props.accessibilityRole === 'button' && RESULT.test(n.props.accessibilityLabel || '') && n.props.onPress)
    .map((n) => n.props.accessibilityLabel as string)
    .filter((label, index, all) => all.indexOf(label) === index);
const tap = async (label: string) => {
  const row = tree.root.findAll((n) => String(n.props.accessibilityLabel || '').startsWith(`${label}, `) && n.props.onPress)[0];
  await act(async () => row.props.onPress());
  await wait(500);
};
const says = (text: string) => JSON.stringify(tree.toJSON()).includes(text);

beforeAll(() => {
  Platform.OS = 'android';
  jest.useFakeTimers();
  jest.spyOn(Alert, 'alert').mockImplementation(() => {});
});
afterAll(() => {
  Platform.OS = initialOS;
  jest.useRealTimers();
});
beforeEach(() => {
  jest.clearAllMocks();
  mockStorage.clear();
  mockServer.fail = false;
  mockServer.users = [];
  for (const key of Object.keys(mockFlags)) delete mockFlags[key];
});
afterEach(() => act(async () => tree?.unmount()));

it('shows settings at once, before the server answers, and people below them', async () => {
  mockServer.users = [{ _id: 'u1', fullName: 'Thea Roy', username: 'thea' }];
  await open();
  await type('the', 0);
  expect(results()[0]).toBe('Theme, Settings › Display and sound');
  expect(says('Looking for people and posts…')).toBe(true);
  await wait(400);
  expect(results()).toContain('Thea Roy, @thea');
  expect(says('Looking for people and posts…')).toBe(false);
});

it('opens a setting on its page, and remembers it', async () => {
  await open();
  await type('change my password');
  await tap('Password');
  expect(props.onClose).toHaveBeenCalled();
  expect(mockNavigation.navigate).toHaveBeenCalledWith('Menu', {
    screen: 'Settings',
    initial: false,
    params: { tab: 'account', focus: 'Password', focusAt: expect.any(Number) },
  });
  expect(JSON.parse(mockStorage.get('headerRecentSearches')!)[0]).toMatchObject({ id: 'setting:account:Password', type: 'app' });

  await act(async () => tree.unmount());
  await open();
  await wait(50);
  expect(results()).toEqual(['Password, recent, Setting']);
  await tap('Password');
  expect(mockNavigation.navigate).toHaveBeenCalledTimes(2);
});

it('opens screens and sections', async () => {
  await open();
  await type('blood pressure');
  await tap('Blood pressure');
  expect(mockNavigation.navigate).toHaveBeenLastCalledWith('Menu', { screen: 'BloodPressure', initial: false });
  await type('privacy settings');
  await tap('Privacy settings');
  expect(mockNavigation.navigate).toHaveBeenLastCalledWith('Menu', { screen: 'Settings', initial: false, params: { tab: 'privacy' } });
});

it.each([
  ['create post', 'Create post', () => expect(mockNavigation.navigate).toHaveBeenCalledWith('Home', { screen: 'HomeMain', params: { composerCaption: '' } })],
  ['add to story', 'Add to story', () => expect(mockNavigation.navigate).toHaveBeenCalledWith('Menu', { screen: 'MyProfile', initial: false, params: { createStory: true } })],
  ['notifications', 'Notifications', () => expect(props.onOpenNotifications).toHaveBeenCalled()],
  ['ai agent', 'AI Agent', () => expect(props.onOpenAIAgent).toHaveBeenCalled()],
  ['ask by voice', 'Ask by voice', () => expect(props.onOpenAIVoice).toHaveBeenCalled()],
  ['switch account', 'Switch account', () => expect(mockSwitcher).toHaveBeenCalled()],
  ['chess', 'Chess', () => {
    expect(mockChess).toHaveBeenCalledWith(true);
    expect(mockNavigation.navigate).toHaveBeenCalledWith('Menu', { screen: 'MenuHome' });
  }],
])('“%s” does it', async (query, label, check) => {
  await open();
  await type(query);
  await tap(label);
  check();
});

it('asks before logging out', async () => {
  await open();
  await type('log out');
  await tap('Log out');
  expect(mockLogout).not.toHaveBeenCalled();
  const buttons = (Alert.alert as jest.Mock).mock.calls[0][2];
  buttons.find((button: any) => button.text === 'Log out').onPress();
  expect(mockLogout).toHaveBeenCalled();
});

it('shows a few first, and all when asked', async () => {
  await open();
  await type('settings');
  expect(results()).toHaveLength(5);
  const more = tree.root.findAll((n) => n.props.onPress && JSON.stringify(n.props.children?.props?.children || '').includes('Show all'))[0];
  await act(async () => more.props.onPress());
  expect(results().length).toBeGreaterThan(40);
  await type('settin');
  expect(results()).toHaveLength(5);
});

it('still finds settings when there is no connection', async () => {
  mockServer.fail = true;
  await open();
  await type('ringtone');
  expect(results()[0]).toBe('Ringtone, Settings › Display and sound');
  expect(says('Could not load people and posts')).toBe(true);
});

it('helps with a typing mistake, but only when nothing else was found', async () => {
  await open();
  await type('pasword', 100);
  expect(says('Did you mean')).toBe(false);
  await wait(400);
  expect(says('Did you mean')).toBe(true);
  await tap('Password');
  expect(mockNavigation.navigate).toHaveBeenCalled();
  await type('zzqqx');
  expect(says('Try a different name or keyword')).toBe(true);
  expect(results()).toEqual([]);
});

it('keeps recovery out of sight', async () => {
  await open();
  await type('craving');
  expect(results()).toEqual([]);
  mockFlags.recoveryEnabled = true;
  await act(async () => tree.unmount());
  await open();
  await type('craving');
  await tap('Craving SOS');
  expect(mockNavigation.navigate).toHaveBeenCalledWith('Menu', { screen: 'RecoverySos', initial: false });
  expect(mockStorage.has('headerRecentSearches')).toBe(false);
});

it('drops a recent screen that has been switched off', async () => {
  mockStorage.set('headerRecentSearches', JSON.stringify([{ id: 'screen:wallet', type: 'app', label: 'Wallet' }]));
  await open();
  await wait(50);
  expect(results()).toEqual([]);
  mockFlags.walletEnabled = true;
  await act(async () => tree.unmount());
  await open();
  await wait(50);
  expect(results()).toEqual(['Wallet, recent, Screen']);
});

it('ignores an old answer that arrives late', async () => {
  let answerOld: (value: any) => void = () => {};
  mockGet.mockImplementationOnce(() => new Promise((resolve) => { answerOld = resolve; }));
  await open();
  await type('an');
  mockServer.users = [{ _id: 'u2', fullName: 'Bela Khan' }];
  await type('bela');
  expect(results()).toEqual(['Bela Khan, Profile']);
  await act(async () => answerOld({ data: { users: [{ _id: 'u1', fullName: 'Ana Rahman' }], posts: [], videos: [] } }));
  expect(results()).toEqual(['Bela Khan, Profile']);
});
