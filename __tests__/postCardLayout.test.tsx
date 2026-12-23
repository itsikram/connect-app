// The post card's size: the list around it gives the side margin (a margin on
// the card as well made posts narrower than the composer and question card),
// everything inside starts on one line, and "See more" is only there when
// some of the caption is cut off.
import React from 'react';
import { StyleSheet } from 'react-native';
import renderer, { act } from 'react-test-renderer';

jest.mock('../src/lib/api', () => ({ __esModule: true, default: { get: jest.fn(async () => ({ data: [] })), post: jest.fn(async () => ({ data: {} })) } }));
jest.mock('../src/lib/config', () => ({ __esModule: true, default: {} }));
jest.mock('../src/utils/cacheManager', () => ({ __esModule: true, default: {} }));
jest.mock('../src/contexts/ThemeContext', () => {
  const { themes } = jest.requireActual('../src/theme/colors');
  return { useTheme: () => ({ colors: themes.dark, isDarkMode: true, currentTheme: 'dark' }) };
});
jest.mock('../src/contexts/ModernToastContext', () => ({ useModernToast: () => ({ showToast: jest.fn() }) }));
jest.mock('@react-navigation/native', () => ({ useNavigation: () => ({ navigate: jest.fn() }) }));
jest.mock('react-redux', () => ({ useSelector: (pick: any) => pick({ profile: { _id: 'me' } }) }));
jest.mock('react-native-vector-icons/MaterialIcons', () => 'Icon', { virtual: true });
jest.mock('react-native-vector-icons/FontAwesome5', () => 'Icon', { virtual: true });
jest.mock('@expo/vector-icons', () => ({ MaterialIcons: 'Icon' }));
jest.mock('expo-image-picker', () => ({}));
jest.mock('../src/lib/photoPermission', () => ({ requestPhotoPermission: jest.fn() }));
jest.mock('../src/utils/imageUpload', () => ({ compatibleImagePickerOptions: {}, normalizeImageAsset: (a: any) => a }));
jest.mock('../src/components/SystemBarsModal', () => () => null);
jest.mock('../src/components/KeyboardSafeView', () => ({ children }: any) => children);
jest.mock('../src/components/MentionTextInput', () => 'MentionTextInput');
jest.mock('../src/components/VoiceTextInput', () => 'VoiceTextInput');
jest.mock('../src/components/UserPP', () => 'UserPP');
jest.mock('../src/components/post/PostVideo', () => 'PostVideo');
jest.mock('../src/components/post/EditAudienceModal', () => () => null);
jest.mock('../src/components/post/ReactIcons', () => ({
  CurrentReactIcon: () => null, PlacedReactIcons: () => null, ReactPicker: () => null,
  getReactLabel: () => 'Like', uniquePlacedReacts: () => [],
}));
jest.mock('../src/components/post/PostFeedControls', () => ({
  FeedHiddenCard: () => null, FeedMenuItems: () => null, FeedReasonLine: () => null, FeedSheets: () => null,
  usePostFeed: () => ({ state: null }),
}));
jest.mock('../src/components/report/useReport', () => ({ useReport: () => ({ sheet: null }) }));
jest.mock('../src/components/glass/GlassSheetFill', () => ({ __esModule: true, default: () => null, useGlassFillColor: (c: string) => c }));

import Post from '../src/components/Post';

jest.setTimeout(60000);
const POST = {
  _id: 'p1', type: 'post', caption: 'Challenge a connect to Ludo or Chess tonight. The winner picks the next game, the loser makes tea.',
  photos: '', author: { _id: 'a1', fullName: 'Rafi Khan' }, reacts: [], comments: [], shares: [], createdAt: '2026-12-22T10:00:00Z',
};
let tree: renderer.ReactTestRenderer;
const open = (post: any = POST) => act(async () => { tree = renderer.create(<Post data={post} />); });
const flat = (n: any) => StyleSheet.flatten(n.props.style) || {};
const texts = () => tree.root.findAll(n => (n.type as unknown) === 'Text');
const says = (what: string) => texts().filter(n => [n.props.children].flat(9).join('') === what);
// The caption is drawn twice: once as shown, once unseen in full.
const captions = () => texts().filter(n => n.props.onLayout);
const heights = (shown: number, full: number) => act(async () => {
  const [a, b] = captions();
  a.props.onLayout({ nativeEvent: { layout: { height: shown } } });
  b.props.onLayout({ nativeEvent: { layout: { height: full } } });
});
afterEach(() => act(async () => tree?.unmount()));

it('leaves the side margin to the list around it', async () => {
  await open();
  const card = flat(tree.root.findAll(n => (n.type as unknown) === 'View')[0]);
  expect(card.borderRadius).toBeGreaterThan(0);
  for (const side of ['margin', 'marginHorizontal', 'marginLeft', 'marginRight']) expect(card[side] || 0).toBe(0);
});

it('starts the header, the caption and the footer on one line', async () => {
  await open();
  const card = tree.root.findAll(n => (n.type as unknown) === 'View')[0];
  const pads = card.findAll(n => (n.type as unknown) === 'View' && flat(n).paddingHorizontal > 0 && flat(n).borderRadius === undefined)
    .map(n => flat(n).paddingHorizontal);
  expect(pads.length).toBeGreaterThanOrEqual(3);
  expect([...new Set(pads)]).toEqual([14]);
});

it('offers "See more" only when the caption is cut off, however long it is', async () => {
  await open();
  await heights(43, 43);
  expect(says('See more')).toHaveLength(0);
  await heights(64.5, 129);
  expect(says('See more')).toHaveLength(1);
});

it('opens the caption and closes it again', async () => {
  await open();
  await heights(64.5, 129);
  const button = () => tree.root.findAll(n => n.props?.accessibilityRole === 'button' && n.props.onPress && n.findAll(x => x.props?.children === 'See more' || x.props?.children === 'See less').length > 0)[0];
  await act(async () => { button().props.onPress(); });
  expect(captions()[0].props.numberOfLines).toBeUndefined();
  await heights(129, 129);
  expect(says('See less')).toHaveLength(1);
  await act(async () => { button().props.onPress(); });
  expect(captions()[0].props.numberOfLines).toBe(3);
  expect(says('See more')).toHaveLength(1);
});
