// Menu → Walkie-talkie: lists my connects (online first) and opens the
// push-to-talk sheet with the one tapped.
import React from 'react';
import { DeviceEventEmitter, Text, TouchableOpacity } from 'react-native';
import renderer, { act } from 'react-test-renderer';

const mockGetConnects = jest.fn();
jest.mock('@react-navigation/native', () => ({ useNavigation: () => ({ navigate: jest.fn(), goBack: jest.fn() }) }));
jest.mock('react-native-vector-icons/MaterialIcons', () => 'Icon', { virtual: true });
jest.mock('react-redux', () => ({
  useSelector: (fn: any) => fn({ profile: { _id: 'me' }, presence: { activeConnects: ['b'] } }),
}));
jest.mock('../src/lib/api', () => ({ connectAPI: { getConnectList: (...a: any[]) => mockGetConnects(...a) } }));
jest.mock('../src/components/ProfileImage', () => 'ProfileImage');
jest.mock('../src/components/ScreenHeader', () => 'ScreenHeader');
jest.mock('../src/contexts/ThemeContext', () => ({
  useTheme: () => ({
    isDarkMode: true,
    colors: {
      background: { primary: '#000' },
      surface: { secondary: '#111' },
      border: { primary: '#222' },
      text: { primary: '#fff', secondary: '#aaa' },
    },
  }),
}));

import WalkieTalkieScreen from '../src/screens/WalkieTalkieScreen';
import { WALKIE_OPEN_EVENT } from '../src/lib/walkie';

const people = (tree: renderer.ReactTestRenderer) =>
  tree.root
    .findAllByType(TouchableOpacity)
    .filter((n) => String(n.props.accessibilityLabel || '').startsWith('Walkie-talkie with'));

const mount = async () => {
  let tree!: renderer.ReactTestRenderer;
  await act(async () => {
    tree = renderer.create(<WalkieTalkieScreen />);
  });
  return tree;
};

test('lists connects once, online first, and opens the tapped one', async () => {
  mockGetConnects.mockResolvedValue({
    data: [{ _id: 'a', fullName: 'Amy' }, { _id: 'b', fullName: 'Bob', profilePic: 'b.png' }, { _id: 'b', fullName: 'Bob' }, { _id: 'me' }],
  });
  const opened: any[] = [];
  const sub = DeviceEventEmitter.addListener(WALKIE_OPEN_EVENT, (d) => opened.push(d));
  const tree = await mount();
  expect(mockGetConnects).toHaveBeenCalledWith('me');
  expect(people(tree).map((n) => n.props.accessibilityLabel)).toEqual([
    'Walkie-talkie with Bob, online',
    'Walkie-talkie with Amy, offline',
  ]);
  act(() => people(tree)[0].props.onPress());
  expect(opened).toEqual([{ peerId: 'b', peerName: 'Bob', peerPic: 'b.png' }]);
  sub.remove();
  act(() => tree.unmount());
});

test('a failed load says so instead of showing an empty list', async () => {
  mockGetConnects.mockRejectedValue(new Error('offline'));
  const tree = await mount();
  expect(tree.root.findAllByType(Text).map((n) => String(n.props.children)).join(' ')).toContain('could not be loaded');
  act(() => tree.unmount());
});
