// The single post page: the author line wraps instead of running under the
// menu, a photo shows whole at its own shape, the reaction summary has room,
// your own post has no empty Share slot, and the send button only shows when
// there is something to send.
import React from 'react';
import { Image, StyleSheet } from 'react-native';
import renderer, { act } from 'react-test-renderer';

const mockGet = jest.fn();
jest.mock('../src/lib/api', () => ({
  __esModule: true,
  default: { get: (...a: any[]) => mockGet(...a), post: jest.fn(async () => ({ status: 200, data: {} })) },
}));
jest.mock('../src/lib/config', () => ({ __esModule: true, default: { SOCKET_BASE_URL: 'https://x.test' } }));
jest.mock('../src/utils/cacheManager', () => ({ __esModule: true, default: {} }));
jest.mock('../src/contexts/ThemeContext', () => {
  const { themes } = jest.requireActual('../src/theme/colors');
  return { useTheme: () => ({ colors: themes.dark, isDarkMode: true, currentTheme: 'dark' }) };
});
jest.mock('../src/contexts/ModernToastContext', () => ({ useModernToast: () => ({ showToast: jest.fn() }) }));
jest.mock('@react-navigation/native', () => {
  const R = jest.requireActual('react');
  return {
    useNavigation: () => ({ navigate: jest.fn(), goBack: jest.fn() }),
    useRoute: () => ({ params: { postId: 'p1' } }),
    useFocusEffect: (cb: any) => R.useEffect(() => cb(), [cb]),
  };
});
jest.mock('react-native-safe-area-context', () => ({
  SafeAreaView: ({ children }: any) => children,
  useSafeAreaInsets: () => ({ top: 47, bottom: 34, left: 0, right: 0 }),
}));
jest.mock('react-redux', () => ({ useSelector: (pick: any) => pick({ profile: { _id: 'me', profilePic: '' } }) }));
jest.mock('react-native-vector-icons/MaterialIcons', () => 'Icon', { virtual: true });
jest.mock('react-native-vector-icons/FontAwesome5', () => 'Icon', { virtual: true });
jest.mock('expo-image-picker', () => ({}));
jest.mock('../src/lib/photoPermission', () => ({ requestPhotoPermission: jest.fn() }));
jest.mock('../src/utils/imageUpload', () => ({ compatibleImagePickerOptions: {}, normalizeImageAsset: (a: any) => a }));
jest.mock('../src/components/SystemBarsModal', () => () => null);
jest.mock('../src/components/KeyboardSafeView', () => ({ children }: any) => children);
jest.mock('../src/components/MentionTextInput', () => 'MentionTextInput');
jest.mock('../src/components/VoiceTextInput', () => 'VoiceTextInput');
jest.mock('../src/components/UserPP', () => 'UserPP');
jest.mock('../src/components/VerifiedName', () => {
  const R = jest.requireActual('react');
  const { Text } = jest.requireActual('react-native');
  return ({ name }: any) => R.createElement(Text, null, name);
});
jest.mock('../src/components/post/PostVideo', () => 'PostVideo');
jest.mock('../src/components/post/EditAudienceModal', () => () => null);
jest.mock('../src/components/skeleton/SinglePostSkeleton', () => () => null);
jest.mock('../src/components/post/ReactIcons', () => ({
  CurrentReactIcon: () => null,
  PlacedReactIcons: () => null,
  ReactPicker: () => null,
  getReactLabel: (t: any) => (t ? String(t)[0].toUpperCase() + String(t).slice(1) : 'Like'),
  uniquePlacedReacts: (r: any[] = []) => [...new Set(r.map(x => x.type))],
}));
jest.mock('../src/components/report/useReport', () => ({ useReport: () => ({ open: jest.fn() }) }));
jest.mock('../src/components/glass', () => ({ useGlassHeaderInset: () => 0 }));

import SinglePost from '../src/screens/SinglePost';

jest.setTimeout(60000);
const MINE = {
  _id: 'p1', type: 'post', feelings: 'grateful', audience: 1,
  caption: 'Some moments are just too good to let slip away.',
  photos: 'https://x.test/photo.jpg',
  author: { _id: 'me', fullName: 'Mohammad Ikram', isVerified: true },
  reacts: [{ profile: 'me', type: 'love' }, { profile: 'b', type: 'love' }],
  comments: [], shares: [], createdAt: '2026-12-22T10:48:00Z',
};
const THEIRS = {
  ...MINE, _id: 'p2', feelings: '', photos: '', author: { _id: 'b', fullName: 'Nora Prince' },
  reacts: [{ profile: 'b', type: 'like' }],
  comments: [{ _id: 'c1', body: 'Count me in', author: { _id: 'c', fullName: 'Tariq' }, createdAt: '2026-12-22T11:00:00Z' }],
};

let tree: renderer.ReactTestRenderer;
const open = async (post: any) => {
  mockGet.mockResolvedValue({ status: 200, data: { post } });
  await act(async () => { tree = renderer.create(<SinglePost />); });
  await act(async () => {});
};
const flat = (n: any) => StyleSheet.flatten(n.props.style) || {};
const textOf = (n: any): string => (n.children || []).map((c: any) => (typeof c === 'string' ? c : textOf(c))).join('');
const texts = () => tree.root.findAll(n => (n.type as unknown) === 'Text').map(textOf);
// Outermost match only: a touchable passes its label on to what it renders.
const byLabel = (label: string) => tree.root.findAll(n => n.props?.accessibilityLabel === label && typeof n.type !== 'string' && !!n.props.onPress, { deep: false });
let sizeSpy: jest.SpyInstance;
beforeEach(() => { sizeSpy = jest.spyOn(Image, 'getSize').mockImplementation((_u: any, ok: any) => ok(900, 1200)); });
afterEach(async () => { sizeSpy.mockRestore(); await act(async () => tree?.unmount()); });

it('wraps the feeling under the name and keeps the menu button small', async () => {
  await open(MINE);
  expect(texts()).toContain('is feeling 🥰 Grateful');
  const menu = byLabel('Post options')[0];
  expect(flat(menu).width).toBeLessThanOrEqual(40);
  expect(flat(menu).backgroundColor).toBeUndefined();
  const row = tree.root.findAll(n => (n.type as unknown) === 'View' && flat(n).flexWrap === 'wrap')[0];
  expect(row.findAll(n => (n.type as unknown) === 'Text').map(textOf)).toContain('is feeling 🥰 Grateful');
});

it('says who reacted and leaves out an empty Share on your own post', async () => {
  await open(MINE);
  expect(texts()).toContain('You and 1 other');
  expect(byLabel('Share')).toHaveLength(0);
  expect(byLabel('Comment')).toHaveLength(1);
  expect(texts()).toContain('No comments yet');
  expect(texts().some(t => /comments?$/.test(t) && /^0/.test(t))).toBe(false);
});

it('offers Share and the comment count on someone else\'s post', async () => {
  await open(THEIRS);
  expect(byLabel('Share')).toHaveLength(1);
  expect(texts()).toContain('1 comment');
  expect(texts()).toContain('1');
});

it('shows the photo whole at its own shape', async () => {
  await open(MINE);
  const media = tree.root.findAll(n => typeof n.props?.onLayout === 'function' && (n.type as unknown) === 'View')
    .find(n => n.findAll(x => x.props?.accessibilityLabel === 'Open photo').length > 0)!;
  await act(async () => { media.props.onLayout({ nativeEvent: { layout: { width: 360 } } }); });
  const box = tree.root.findAll(n => n.props?.accessibilityLabel === 'Open photo' && (n.type as unknown) === 'View')[0]
    || tree.root.findAll(n => n.props?.accessibilityLabel === 'Open photo')[0];
  expect(flat(box).height).toBe(480);
  expect(tree.root.findAll(n => n.props?.blurRadius)).toHaveLength(0);
});

it('boxes a very tall photo over a blurred copy instead of cropping it', async () => {
  sizeSpy.mockImplementation((_u: any, ok: any) => ok(600, 2400));
  await open(MINE);
  const box = tree.root.findAll(n => n.props?.accessibilityLabel === 'Open photo')[0];
  expect(flat(box).height).toBeLessThanOrEqual(680);
  expect(tree.root.findAll(n => (n.type as unknown) === 'Image' && n.props?.blurRadius).length).toBeGreaterThan(0);
  expect(tree.root.findAll(n => (n.type as unknown) === 'Image' && n.props?.resizeMode === 'contain').length).toBeGreaterThan(0);
});

it('shows the send button only when there is something to send', async () => {
  await open(MINE);
  expect(byLabel('Send comment')).toHaveLength(0);
  const input = tree.root.findAll(n => (n.type as unknown) === 'MentionTextInput')[0];
  expect(input.props.placeholder).toBe('Write a comment…');
  await act(async () => { input.props.onChangeText('Lovely'); });
  expect(byLabel('Send comment')).toHaveLength(1);
});
