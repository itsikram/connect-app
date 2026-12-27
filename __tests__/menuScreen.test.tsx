// The Menu screen: what guests see, search across every tile, the Recent row,
// and keeping a saved tile order when one section is rearranged.
import fs from 'fs';
import path from 'path';
import React from 'react';
import { Text } from 'react-native';
import renderer, { act } from 'react-test-renderer';

const mockNavigate = jest.fn();
const mockUpdateProfile = jest.fn(async () => {});
const mockStore: Record<string, string> = {};
let mockUser: object | null = { _id: 'me' };
let mockFlag = true;
jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: {
    getItem: jest.fn(async (key: string) => mockStore[key] ?? null),
    setItem: jest.fn(async (key: string, value: string) => {
      mockStore[key] = value;
    }),
  },
}));
jest.mock('react-native-safe-area-context', () => require('react-native-safe-area-context/jest/mock').default);
jest.mock('@react-navigation/native', () => {
  const navigation = { navigate: (...args: any[]) => mockNavigate(...args) };
  return {
    useNavigation: () => navigation,
    useFocusEffect: (effect: any) => require('react').useEffect(effect, [effect]),
  };
});
jest.mock('react-native-vector-icons/MaterialIcons', () => 'Icon', { virtual: true });
jest.mock('@expo/vector-icons', () => ({ FontAwesome5: 'FontAwesome5' }));
jest.mock('react-redux', () => ({
  useSelector: (fn: any) => fn({ profile: { _id: 'me', fullName: 'Me' }, chat: { unreadMessageCount: 120 } }),
}));
jest.mock('../src/lib/accountOpen', () => ({ openAccountSwitcher: jest.fn() }));
jest.mock('../src/lib/api', () => ({ userAPI: { updateProfile: (...args: any[]) => (mockUpdateProfile as any)(...args) } }));
jest.mock('../src/contexts/AuthContext', () => {
  const R = require('react');
  const AuthContext = R.createContext(null);
  return { AuthContext };
});
jest.mock('../src/contexts/ChessGameContext', () => ({ useChessGame: () => ({ setChessGameActive: jest.fn() }) }));
jest.mock('../src/contexts/FeatureFlagContext', () => ({ useFeatureFlag: () => mockFlag }));
jest.mock('../src/contexts/ThemeContext', () => {
  const { themes } = require('../src/theme/colors');
  return { useTheme: () => ({ isDarkMode: true, colors: themes.dark }) };
});
jest.mock('../src/components/VoiceTextInput', () => 'VoiceTextInput');
jest.mock('../src/components/AppTileIcon', () => 'AppTileIcon');
jest.mock('../src/components/ProfileImage', () => 'ProfileImage');
jest.mock('../src/components/VerifiedName', () => 'VerifiedName');
jest.mock('../src/components/AIAgentModal', () => 'AIAgentModal');
jest.mock('../src/hooks/useQuickApps', () => ({ useQuickApps: () => [] }));
jest.mock('../src/components/glass/GlassBackground', () => 'GlassBackground');
jest.mock('../src/components/SortableGrid', () => ({
  __esModule: true,
  default: ({ items, renderItem, onReorder }: any) => {
    const R = require('react');
    return R.createElement(
      'SortableGrid',
      { onReorder, ids: items.map((item: any) => item.id) },
      items.map((item: any) => R.createElement(R.Fragment, { key: item.id }, renderItem(item, {}))),
    );
  },
}));

import Menu from '../src/screens/Menu';
import { AuthContext } from '../src/contexts/AuthContext';

// The first render loads most of React Native, which is slow on a busy PC.
jest.setTimeout(60000);

let tree: renderer.ReactTestRenderer;
const open = async () => {
  await act(async () => {
    tree = renderer.create(
      <AuthContext.Provider value={{ user: mockUser, logout: () => {} } as any}>
        <Menu />
      </AuthContext.Provider>,
    );
  });
};
const texts = () =>
  tree.root.findAll((n) => n.type === Text).map((n) => [n.props.children].flat().join(''));
const tap = async (label: string) => {
  let node: renderer.ReactTestInstance | null = tree.root.findAll(
    (n) => n.type === Text && n.props.children === label,
  )[0];
  while (node && typeof node.props.onPress !== 'function') node = node.parent;
  await act(async () => node!.props.onPress());
};
const search = async (query: string) =>
  act(async () => tree.root.findByType('VoiceTextInput' as any).props.onChangeText(query));
const gridWith = (id: string) =>
  tree.root.findAll((n) => (n.type as any) === 'SortableGrid' && n.props.ids.includes(id))[0];

beforeEach(() => {
  mockUser = { _id: 'me' };
  mockFlag = true;
  mockNavigate.mockClear();
  mockUpdateProfile.mockClear();
  Object.keys(mockStore).forEach((key) => delete mockStore[key]);
});
afterEach(() => act(() => tree.unmount()));

test('each tile is listed once, and the unread count is capped', async () => {
  await open();
  const all = texts();
  for (const label of ['Messages', 'Connects', 'Saved videos', 'Blood pressure', 'Settings', 'About']) {
    expect(all.filter((text) => text === label)).toHaveLength(1);
  }
  expect(all).toContain('99+');
  expect(all).not.toContain('Recent');
});

test('wallet and recovery follow their feature flags', async () => {
  mockFlag = false;
  await open();
  expect(texts()).not.toContain('Wallet');
  expect(texts()).not.toContain('Recovery');
});

test('guests only get tiles that open without an account', async () => {
  mockUser = null;
  await open();
  const all = texts();
  expect(all).toEqual(expect.arrayContaining(['Log in', 'Ludo', 'Maps', 'About']));
  for (const label of ['Messages', 'Videos', 'Camera', 'Gallery', 'Notes', 'Settings', 'Permissions', 'Log out']) {
    expect(all).not.toContain(label);
  }
  await act(async () => gridWith('youtube').props.onReorder(0, 1));
  expect(mockStore.appMenuOrder).toBeTruthy();
  expect(mockUpdateProfile).not.toHaveBeenCalled();
});

test('search finds tools by other names and opens the best match', async () => {
  await open();
  await search('pulse');
  expect(texts()).toContain('Heart rate');
  expect(texts()).not.toContain('Messages');
  await act(async () => tree.root.findByType('VoiceTextInput' as any).props.onSubmitEditing());
  expect(mockNavigate).toHaveBeenCalledWith('Menu', { screen: 'HeartRate' });
  await search('zzz');
  await tap('Show the whole menu');
  expect(texts()).toContain('Messages');
});

test.each([['Ludo', 'LudoGame'], ['Chess', 'ChessGame'], ['Carrom', 'CarromGame']])('%s opens its own screen', async (tile, screen) => {
  await open();
  await tap(tile);
  expect(mockNavigate).toHaveBeenCalledWith(screen, { gameId: null });
});

test('carrom is found by its other spellings, also by a guest', async () => {
  mockUser = null;
  await open();
  for (const word of ['karom', 'caram', 'striker', 'ক্যারম', 'ক্যারাম']) {
    await search(word);
    expect(texts()).toContain('Carrom');
  }
});

test('Recent shows the last four opened tiles, never Recovery', async () => {
  await open();
  for (const label of ['Notes', 'Ludo', 'Recovery', 'Tasks', 'Maps', 'Notes', 'Gmail']) await tap(label);
  // Nothing moves while the Menu is still on screen.
  expect(texts()).not.toContain('Recent');
  act(() => tree.unmount());
  await open();
  const all = texts();
  const start = all.indexOf('Recent');
  expect(all.slice(start + 1, start + 6)).toEqual(['Gmail', 'Notes', 'Maps', 'Tasks', 'Chat & friends']);
});

test('rearranging a section keeps the rest of the saved order', async () => {
  mockStore.appMenuOrder = JSON.stringify(['settings', 'flashcards', 'web-only-app', 'notes', 'ludo']);
  await open();
  expect(gridWith('notes').props.ids).toEqual([
    'flashcards', 'notes', 'tasks', 'timer', 'calendar-events', 'habits',
  ]);
  await act(async () => gridWith('notes').props.onReorder(0, 2));
  const saved = JSON.parse(mockStore.appMenuOrder);
  expect(saved).toEqual([
    'settings', 'notes', 'web-only-app', 'tasks', 'ludo', 'flashcards', 'timer', 'calendar-events', 'habits',
  ]);
  expect(gridWith('notes').props.ids).toEqual([
    'notes', 'tasks', 'flashcards', 'timer', 'calendar-events', 'habits',
  ]);
  expect(mockUpdateProfile).toHaveBeenCalledWith({ appMenuOrder: saved });
});

test('every screen a tile opens is registered in App.tsx', () => {
  const root = path.join(__dirname, '..');
  const menu = fs.readFileSync(path.join(root, 'src/screens/Menu.tsx'), 'utf8');
  const app = fs.readFileSync(path.join(root, 'App.tsx'), 'utf8');
  const used = [...menu.matchAll(/\b(?:go|menu)\('([A-Za-z]+)'|screen: '([A-Za-z]+)'/g)].map((m) => m[1] || m[2]);
  expect(used.length).toBeGreaterThan(30);
  for (const name of new Set(used)) {
    expect(app).toMatch(new RegExp(`Screen\\s+name="${name}"`));
  }
});
