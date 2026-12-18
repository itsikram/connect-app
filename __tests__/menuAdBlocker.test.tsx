// The Menu screen shows the Ad blocker tile and it opens the screen, also
// for people who saved their own tile order before the tile existed.
import React from 'react';
import { Platform, Text } from 'react-native';
import renderer, { act } from 'react-test-renderer';

const mockNavigate = jest.fn();
let mockOrder: string | null = null;
jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: { getItem: jest.fn(async () => mockOrder), setItem: jest.fn(async () => {}) },
}));
jest.mock('react-native-safe-area-context', () => require('react-native-safe-area-context/jest/mock').default);
jest.mock('@react-navigation/native', () => ({
  useNavigation: () => ({ navigate: mockNavigate }),
  useFocusEffect: (effect: any) => require('react').useEffect(effect, [effect]),
}));
jest.mock('react-native-vector-icons/MaterialIcons', () => 'Icon', { virtual: true });
jest.mock('@expo/vector-icons', () => ({ FontAwesome5: 'FontAwesome5' }));
jest.mock('react-redux', () => ({ useSelector: (fn: any) => fn({ profile: { _id: 'me', fullName: 'Me' }, chat: { unreadMessageCount: 0 } }) }));
jest.mock('../src/lib/accountOpen', () => ({ openAccountSwitcher: jest.fn() }));
jest.mock('../src/lib/api', () => ({ userAPI: {} }));
jest.mock('../src/contexts/AuthContext', () => ({
  AuthContext: require('react').createContext({ user: { _id: 'me' }, logout: () => {} }),
}));
jest.mock('../src/contexts/ChessGameContext', () => ({ useChessGame: () => ({ setChessGameActive: jest.fn() }) }));
jest.mock('../src/contexts/FeatureFlagContext', () => ({ useFeatureFlag: () => false }));
jest.mock('../src/contexts/ThemeContext', () => ({
  useTheme: () => {
    const tone = { primary: '#111111', secondary: '#222222', tertiary: '#333333' };
    return {
      isDarkMode: true,
      colors: { primary: '#00D4FF', background: tone, surface: tone, text: tone, border: tone, status: { error: '#EF4444' } },
    };
  },
}));
jest.mock('../src/components/VoiceTextInput', () => 'VoiceTextInput');
jest.mock('../src/components/AppTileIcon', () => 'AppTileIcon');
jest.mock('../src/components/ProfileImage', () => 'ProfileImage');
jest.mock('../src/components/VerifiedName', () => 'VerifiedName');
jest.mock('../src/components/AIAgentModal', () => 'AIAgentModal');
jest.mock('../src/hooks/useQuickApps', () => ({ useQuickApps: () => [] }));
jest.mock('../src/components/glass/GlassBackground', () => 'GlassBackground');
jest.mock('../src/components/SortableGrid', () => ({
  __esModule: true,
  default: ({ items, renderItem }: any) => {
    const R = require('react');
    return R.createElement(R.Fragment, null, items.map((item: any) => R.createElement(R.Fragment, { key: item.id }, renderItem(item, {}))));
  },
}));

import Menu from '../src/screens/Menu';

const realOS = Platform.OS;
beforeEach(() => {
  Platform.OS = 'android';
});
afterEach(() => {
  Platform.OS = realOS;
});

// The first render loads most of React Native, which is slow on a busy PC.
jest.setTimeout(60000);

test.each([
  ['default order', null],
  ['saved order without the tile', JSON.stringify(['notes', 'messages', 'settings'])],
])('Menu shows Ad blocker and opens it (%s)', async (_name, order) => {
  mockOrder = order;
  mockNavigate.mockClear();
  let tree!: renderer.ReactTestRenderer;
  await act(async () => {
    tree = renderer.create(<Menu />);
  });
  // The innermost pressable around the label is the tile.
  const labels = tree.root.findAll((n) => n.type === Text && n.props.children === 'Ad blocker');
  expect(labels).toHaveLength(1);
  let tile = labels[0].parent;
  while (tile && typeof tile.props.onPress !== 'function') tile = tile.parent;
  act(() => tile!.props.onPress());
  expect(mockNavigate).toHaveBeenCalledWith('Menu', { screen: 'AdBlocker' });
  act(() => tree.unmount());
});

test('iPhones have no Ad blocker tile', async () => {
  Platform.OS = 'ios';
  let tree!: renderer.ReactTestRenderer;
  await act(async () => {
    tree = renderer.create(<Menu />);
  });
  expect(tree.root.findAll((n) => n.type === Text && n.props.children === 'Ad blocker')).toHaveLength(0);
  act(() => tree.unmount());
});
