// What people see in the Google Play version, and what the AI agent can do there.
import React from 'react';
import { Linking, Platform, Text } from 'react-native';
import renderer, { act } from 'react-test-renderer';

const mockNavigate = jest.fn();
const mockFlags = jest.fn();
jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: { getItem: jest.fn(async () => null), setItem: jest.fn(async () => {}) },
}));
jest.mock('react-native-safe-area-context', () => require('react-native-safe-area-context/jest/mock').default);
jest.mock('@react-navigation/native', () => {
  // One object: a new one on every render would re-run the screens' effects forever.
  const navigation = { navigate: (...args: any[]) => mockNavigate(...args) };
  return {
    useNavigation: () => navigation,
    useFocusEffect: (effect: any) => require('react').useEffect(effect, [effect]),
  };
});
jest.mock('react-native-vector-icons/MaterialIcons', () => 'Icon', { virtual: true });
jest.mock('@expo/vector-icons', () => ({ FontAwesome5: 'FontAwesome5' }));
jest.mock('react-redux', () => ({
  useSelector: (fn: any) => fn({ profile: { _id: 'me', fullName: 'Me' }, chat: { unreadMessageCount: 0 } }),
}));
jest.mock('../../src/lib/navigationService', () => ({ navigate: jest.fn() }));
jest.mock('../../src/lib/accountOpen', () => ({ openAccountSwitcher: jest.fn() }));
jest.mock('../../src/lib/api', () => ({
  __esModule: true,
  default: { get: async (url: string) => ({ data: mockFlags(url) }) },
  userAPI: { updateProfile: jest.fn() },
}));
jest.mock('../../src/contexts/AuthContext', () => ({ AuthContext: require('react').createContext(null) }));
jest.mock('../../src/contexts/ChessGameContext', () => ({ useChessGame: () => ({ setChessGameActive: jest.fn() }) }));
jest.mock('../../src/contexts/ThemeContext', () => {
  const { themes } = require('../../src/theme/colors');
  return { useTheme: () => ({ isDarkMode: true, colors: themes.dark }) };
});
for (const name of ['VoiceTextInput', 'AppTileIcon', 'ProfileImage', 'VerifiedName', 'AIAgentModal']) {
  jest.doMock(`../../src/components/${name}`, () => name);
}
jest.mock('../../src/components/glass/GlassBackground', () => 'GlassBackground');
jest.mock('../../src/components/SortableGrid', () => ({
  __esModule: true,
  default: ({ items, renderItem }: any) => {
    const R = require('react');
    return items.map((item: any) => R.createElement(R.Fragment, { key: item.id }, renderItem(item, {})));
  },
}));
jest.mock('expo-notifications', () => ({}));
jest.mock('expo-file-system/legacy', () => ({ documentDirectory: 'file:///docs/' }));
jest.mock('expo-image-picker', () => ({ requestMediaLibraryPermissionsAsync: jest.fn() }));
jest.mock('../../src/lib/mediaThumbnails', () => ({}));

const Menu = require('../../src/screens/Menu').default;
const { AuthContext } = require('../../src/contexts/AuthContext');
const { FEATURE_FLAG_NAMES, FeatureFlagProvider, useFeatureFlags } = require('../../src/contexts/FeatureFlagContext');
const { openQuickApp } = require('../../src/hooks/useQuickApps');
const catalog = require('../../src/services/agentActionCatalog');
const { parseFastCommand } = require('../../src/services/agentFastCommand');
const { AGENT_SYSTEM_PROMPT } = require('../../src/services/agentSystemPrompt');
const { PLAY_STORE } = require('../../src/config/store');

jest.setTimeout(60000);

// Unmounted even when a test fails: the flags are refreshed on a timer.
let tree: any;
afterEach(() => {
  if (tree) act(() => tree.unmount());
  tree = null;
});

const allOn = () => Object.fromEntries(FEATURE_FLAG_NAMES.map((name: string) => [name, true]));

test('the tests use the Play version', () => {
  expect(PLAY_STORE).toBe(true);
});

test('the menu has no banned app, and nothing that is only "coming soon"', async () => {
  mockFlags.mockImplementation((url: string) => (url === '/config/flags' ? allOn() : { apps: [] }));
  await act(async () => {
    tree = renderer.create(
      <AuthContext.Provider value={{ user: { _id: 'me' }, logout: () => {} }}>
        <FeatureFlagProvider>
          <Menu />
        </FeatureFlagProvider>
      </AuthContext.Provider>,
    );
  });
  const texts = tree.root.findAll((n: any) => n.type === Text).map((n: any) => [n.props.children].flat().join(''));
  expect(texts).toEqual(expect.arrayContaining(['Messages', 'Videos', 'Notes', 'Ludo', 'Settings']));
  const all = texts.join('\n');
  expect(all).not.toMatch(
    /youtube|facebook|instagram|whatsapp|tiktok|cricbuzz|vpn|ad blocker|google|gmail|maps|wallet|heart rate|blood pressure|recovery|coming soon/i,
  );
});

test('the server cannot switch payments on', async () => {
  let flags: any;
  const Probe = () => {
    flags = useFeatureFlags().flags;
    return null;
  };
  mockFlags.mockImplementation(() => ({ featureFlags: allOn() }));
  await act(async () => {
    tree = renderer.create(
      <FeatureFlagProvider>
        <Probe />
      </FeatureFlagProvider>,
    );
  });
  expect(flags).toEqual({ ...Object.fromEntries(FEATURE_FLAG_NAMES.map((n: string) => [n, false])), recoveryEnabled: true });
});

test('quick apps open in the browser, not inside Connect', () => {
  const open = jest.spyOn(Linking, 'openURL').mockResolvedValue(true as never);
  openQuickApp({ id: 'q', name: 'News', url: 'https://news.example/', openIn: 'app' }, { navigate: mockNavigate });
  expect(open).toHaveBeenCalledWith('https://news.example/');
  expect(mockNavigate).not.toHaveBeenCalled();
});

test('the AI agent does not know what is left out', () => {
  const names = catalog.AGENT_ACTION_CATALOG.map((action: any) => action.name);
  expect(names).toEqual(expect.arrayContaining(['navigate_message', 'navigate_my_calendar', 'SEND_MESSAGE']));
  expect(names.join(' ')).not.toMatch(/youtube|facebook|vpn|cricbuzz|wallet|subscription|heart_rate|blood_pressure|gmail/i);
  // Only the helplines are left of Recovery, for people in danger.
  expect(names.filter((name: string) => /recovery|craving|lapse/i.test(name))).toEqual(['RECOVERY_HELP']);
  expect(AGENT_SYSTEM_PROMPT).toMatch(/SAFETY FIRST: suicide.*RECOVERY_HELP/);
  expect(AGENT_SYSTEM_PROMPT).not.toMatch(/quitting smoking|RECOVERY_SOS|LOG_LAPSE/);
  expect(catalog.parseAgentIntent('{"actions":[{"action":"navigate_youtube"}]}').ok).toBe(false);
  expect(catalog.describeAgentActionsForPrompt()).not.toMatch(/youtube|vpn|wallet/i);
  expect(AGENT_SYSTEM_PROMPT).not.toMatch(/youtube|blood pressure/i);
  expect(AGENT_SYSTEM_PROMPT).toContain('Connect AI');
  for (const text of ['open youtube', 'search youtube for songs', 'open wallet', 'open facebook', 'open blood pressure', 'open recovery']) {
    expect([text, parseFastCommand(text)]).toEqual([text, null]);
  }
  expect(parseFastCommand('open settings')).toBeTruthy();
  const calendar = parseFastCommand('open calendar');
  if (calendar) expect(calendar.action).toBe('navigate_my_calendar');
});

test('choosing and saving photos asks for no access to the gallery', async () => {
  const original = Platform.OS;
  Object.defineProperty(Platform, 'OS', { configurable: true, get: () => 'android' });
  try {
    const { requestPhotoPermission } = require('../../src/lib/photoPermission');
    await expect(requestPhotoPermission()).resolves.toMatchObject({ granted: true });
    expect(require('expo-image-picker').requestMediaLibraryPermissionsAsync).not.toHaveBeenCalled();
  } finally {
    Object.defineProperty(Platform, 'OS', { configurable: true, get: () => original });
  }
});

test('the header search does not offer what is left out', () => {
  const { availableAppSearchItems } = require('../../src/data/appSearchIndex');
  const { searchAppItems } = require('../../src/utils/appSearch');
  const { AGENT_SETTINGS } = require('../../src/services/agentSettings');
  const items = availableAppSearchItems('android', { walletEnabled: true, recoveryEnabled: true, subscriptionEnabled: true });
  const labels = items.map((item: any) => `${item.label} ${item.hint}`).join('\n');
  expect(labels).not.toMatch(
    /youtube|facebook|cricbuzz|vpn|ad blocker|blocks ads|google maps|gmail|google photos|wallet|connect plus|heart rate|blood pressure|location|over other apps|^videos on this phone/im,
  );
  for (const text of ['youtube', 'ad blocker', 'vpn', 'download', 'location']) {
    expect([text, searchAppItems(items, text).filter((item: any) => /youtube|vpn|ad blocker|location/i.test(item.label))]).toEqual([text, []]);
  }
  // What the Play version has is still found.
  expect(searchAppItems(items, 'walkie').length).toBeGreaterThan(0);
  expect(searchAppItems(items, 'connect share').length).toBeGreaterThan(0);
  expect(AGENT_SETTINGS.map((setting: any) => setting.key)).not.toContain('isShareLocation');
});
