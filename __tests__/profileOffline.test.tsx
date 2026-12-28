/** My own profile page without internet. */
import React from 'react';
import renderer, { act } from 'react-test-renderer';

const POSTS = 14;
const makePosts = (author: string) =>
  Array.from({ length: POSTS }, (_, i) => ({
    _id: `post${i + 1}`,
    author: { _id: author },
    caption: `Post number ${i + 1}`,
    createdAt: new Date(Date.UTC(2026, 11, 28 - i)).toISOString(),
  }));

const VIDEOS = 11;
const makeVideos = (author: string) =>
  Array.from({ length: VIDEOS }, (_, i) => ({
    _id: `video${i + 1}`,
    author: { _id: author },
    caption: `Video number ${i + 1}`,
    videoUrl: `https://cdn.test/video${i + 1}.mp4`,
    // One video has no picture: it still gets a card.
    thumbnail: i === 4 ? '' : `https://cdn.test/video${i + 1}.jpg`,
  }));

const mockGet = jest.fn(async (url: string, options: any): Promise<any> => {
  if (url === '/post/myPosts') return { status: 200, data: makePosts(options.params.profile) };
  if (url === '/profile') return { status: 200, data: { _id: 'friend', fullName: 'A Friend' } };
  if (url === '/watch/myWatchs') return { status: 200, data: makeVideos(options.params.profile) };
  // Three to a page, as the server answers.
  if (url === '/watch/profileWatch') {
    return { status: 200, data: { watchs: makeVideos(options.params.profile).slice(0, 3), hasNewWatch: true } };
  }
  return { status: 200, data: [] };
});
jest.mock('../src/lib/api', () => ({
  __esModule: true,
  default: { get: (url: string, options: any) => mockGet(url, options), post: jest.fn() },
  connectAPI: {
    getRelationships: jest.fn(async () => ({ status: 200, data: { relationTypes: [] } })),
    getConnectionStatus: jest.fn(async () => ({ status: 200, data: {} })),
  },
  userAPI: {},
}));
jest.mock('../src/contexts/ThemeContext', () => {
  const { themes } = jest.requireActual('../src/theme/colors');
  return { useTheme: () => ({ colors: themes.dark, isDarkMode: true, currentTheme: 'dark' }) };
});
const mockMe = { _id: 'me', fullName: 'Me Myself', username: 'me', connects: [] };
jest.mock('react-redux', () => ({
  useSelector: (pick: any) => pick({ profile: mockMe }),
  useDispatch: () => jest.fn(),
}));
const mockRoute: { params: any } = { params: {} };
jest.mock('@react-navigation/native', () => ({
  useNavigation: () => ({ navigate: jest.fn(), setParams: jest.fn(), goBack: jest.fn(), setOptions: jest.fn() }),
  useRoute: () => mockRoute,
  useFocusEffect: jest.fn(),
  useIsFocused: () => true,
}));
jest.mock('react-native-vector-icons/MaterialIcons', () => 'Icon', { virtual: true });
jest.mock('expo-image-picker', () => ({}), { virtual: true });
jest.mock('../src/components/Post', () => 'Post');
jest.mock('../src/components/post/PostVideo', () => 'PostVideo');
jest.mock('../src/components/SystemBarsModal', () => 'SystemBarsModal');
jest.mock('../src/components/ImageCropModal', () => 'ImageCropModal');
jest.mock('../src/components/ProfileImage', () => 'ProfileImage');
jest.mock('../src/components/ImageWithSkeleton', () => 'ImageWithSkeleton');
jest.mock('../src/components/ProfileImageWithSkeleton', () => 'ProfileImageWithSkeleton');
jest.mock('../src/components/VerifiedName', () => 'VerifiedName');
jest.mock('../src/components/skeleton/ProfileSkeleton', () => ({
  __esModule: true,
  default: 'ProfileSkeleton',
  ProfileConnectsSkeleton: 'ProfileConnectsSkeleton',
  ProfileMediaSkeleton: 'ProfileMediaSkeleton',
}));
jest.mock('../src/components/skeleton/PostSkeleton', () => 'PostSkeleton');
jest.mock('../src/components/story/CreateStoryModal', () => 'CreateStoryModal');
jest.mock('../src/components/report/ProfileSafetyButton', () => 'ProfileSafetyButton');
jest.mock('../src/components/RelationshipPickerModal', () => 'RelationshipPickerModal');
jest.mock('../src/components/EditConnectionModal', () => 'EditConnectionModal');
jest.mock('../src/components/glass/GlassBackground', () => ({
  __esModule: true,
  default: ({ children }: any) => children,
}));
jest.mock('../src/components/glass', () => ({
  GlassBackground: ({ children }: any) => children,
  useGlassHeaderInset: () => 60,
}));
jest.mock('../src/contexts/HeaderVisibilityContext', () => ({
  useHeaderVisibility: () => ({ onScroll: jest.fn() }),
  useTabBarScroll: () => ({ onScroll: jest.fn() }),
}));
jest.mock('../src/contexts/ToastContext', () => ({
  useToast: () => ({ showSuccess: jest.fn(), showError: jest.fn() }),
}));
jest.mock('../src/contexts/SocketContext', () => ({
  useSocket: () => ({ on: jest.fn(), off: jest.fn(), emit: jest.fn() }),
}));
jest.mock('../src/lib/config', () => ({
  __esModule: true,
  default: { API_BASE_URL: 'http://localhost', SOCKET_BASE_URL: 'http://localhost' },
}));
jest.mock('../src/lib/profileImage', () => ({
  DEFAULT_COVER_ASSET: 1,
  isDefaultCoverUrl: () => false,
}));
jest.mock('../src/lib/imageUrl', () => ({
  isVideoFileUrl: () => false,
  screenImage: (url: string) => url,
  viewerImage: (url: string) => url,
  sizedImage: (url: string) => url,
}));
jest.mock('../src/lib/avCompat', () => ({ ResizeMode: {}, Video: 'ExpoVideo' }));
jest.mock('../src/lib/chatScreenChrome', () => ({ hideTabBarForChat: jest.fn() }));
jest.mock('../src/utils/connectCacheManager', () => ({
  __esModule: true,
  default: new Proxy({}, { get: () => jest.fn(async () => null) }),
}));


const mockSaved: Record<string, any> = {};
const mockWrites: any[] = [];
jest.mock('../src/lib/profileCache', () => {
  const real = jest.requireActual('../src/lib/profileCache');
  return {
    isOfflineError: real.isOfflineError,
    openProfileCache: (id: string) => ({
      read: async () => mockSaved[id] || null,
      write: async (patch: any) => void mockWrites.push(patch),
      keepPicture: async () => {},
    }),
  };
});

import MyProfile from '../src/screens/MyProfile';

jest.setTimeout(90000);
let tree: renderer.ReactTestRenderer;
const wait = async (ms: number) => act(async () => new Promise(done => setTimeout(done, ms)));
const posts = () => tree.root.findAllByType('Post' as any).map(p => p.props.data._id);
const text = () => tree.root.findAll(n => (n.type as any) === 'Text').map(n => [n.props.children].flat().filter((c: any) => typeof c === 'string').join('')).join('\n');
const noInternet = () => mockGet.mockImplementation(async () => Promise.reject({ request: {}, message: 'Network Error' }));
const open = async () => {
  await act(async () => {
    tree = renderer.create(<MyProfile />);
  });
  await wait(1500);
};
beforeEach(() => {
  mockWrites.length = 0;
  delete mockSaved.me;
  jest.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(async () => {
  await act(async () => tree?.unmount());
});

it('without internet shows what was saved, says so, and does not overwrite it', async () => {
  mockSaved.me = { profileId: 'me', posts: [{ _id: 'kept1', author: { _id: 'me' } }], connects: [], videos: [], images: [] };
  noInternet();
  await open();
  expect(posts()).toEqual(['kept1']);
  expect(text()).toContain('No internet. Showing what was saved on this phone.');
  expect(tree.root.findAllByType('PostSkeleton' as any)).toHaveLength(0);
  mockWrites.forEach(patch => expect(patch.posts).toEqual(mockSaved.me.posts));
});

it('without internet and nothing saved: a message, no endless loading, nothing saved', async () => {
  noInternet();
  await open();
  expect(text()).toContain('Connect to the internet to load your posts.');
  expect(tree.root.findAllByType('PostSkeleton' as any)).toHaveLength(0);
  expect(mockWrites).toEqual([]);
});

it('with internet saves what it loaded', async () => {
  mockGet.mockImplementation(async (url: string) =>
    url === '/post/myPosts' ? { status: 200, data: [{ _id: 'new1', author: { _id: 'me' } }] } : { status: 200, data: [] },
  );
  await open();
  await wait(1200);
  expect(posts()).toEqual(['new1']);
  expect(mockWrites[mockWrites.length - 1]).toMatchObject({ profile: { _id: 'me' }, posts: [{ _id: 'new1' }], connects: [], videos: [], images: [] });
  expect(text()).not.toContain('No internet');
});

it('without internet the saved videos are listed on their tab', async () => {
  mockSaved.me = {
    profileId: 'me', posts: [], connects: [], images: [],
    videos: [{ _id: 'v1', author: { _id: 'me' }, caption: 'Kept video', videoUrl: 'https://x/v.mp4' }],
  };
  noInternet();
  await open();
  const tab = tree.root.findAll(n => typeof n.props.onPress === 'function' && n.findAllByProps({ children: 'Videos' }).length > 0);
  await act(async () => {
    tab[tab.length - 1].props.onPress();
  });
  await wait(1000);
  expect(tree.root.findAllByProps({ accessibilityLabel: 'Play video: Kept video' }).length).toBeGreaterThan(0);
  expect(text()).not.toContain('No videos found.');
});
