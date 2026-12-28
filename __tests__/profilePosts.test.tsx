// Nothing a person posted may be out of reach on their profile.
//
// A profile opens on About, which lists the person's posts under the details.
// Posts are drawn a few at a time (useChunkedCount); the count used to grow
// on the Posts tab only, so About stopped at the three newest posts and the
// older ones could not be reached without finding the other tab.
//
// The Videos tab asked for the first page of /watch/profileWatch only, three
// videos; it now lists every video, as pictures (a player each would be too
// much for a phone).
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

import MyProfile from '../src/screens/MyProfile';
import ConnectProfile from '../src/screens/ConnectProfile';

// The first render loads a lot of React Native; slow on a busy machine.
jest.setTimeout(90000);
let tree: renderer.ReactTestRenderer;
const shownPosts = () => tree.root.findAllByType('Post' as any).map(post => post.props.data._id);
const allPosts = makePosts('x').map(post => post._id);
/** Lets the batches come in: each one waits for a frame and a short pause. */
const settle = async (done = () => shownPosts().length >= POSTS) => {
  for (let turn = 0; turn < 60 && !done(); turn += 1) {
    await act(async () => {
      await new Promise(done => setTimeout(done, 50));
    });
  }
};
const videoCards = () =>
  tree.root.findAll(
    node =>
      typeof node.type === 'string' &&
      typeof node.props.accessibilityLabel === 'string' &&
      node.props.accessibilityLabel.startsWith('Play video: '),
  );
const shownVideos = () => [...new Set(videoCards().map(card => card.props.accessibilityLabel))];
const allVideos = makeVideos('x').map(video => `Play video: ${video.caption}`);
const videosIn = () => shownVideos().length >= VIDEOS;
const players = () => tree.root.findAllByType('ExpoVideo' as any);
const openTab = async (label: string) => {
  const tab = tree.root.findAll(
    node => typeof node.props.onPress === 'function' && node.findAllByProps({ children: label }).length > 0,
  );
  await act(async () => {
    tab[tab.length - 1].props.onPress();
  });
};

beforeEach(() => {
  jest.clearAllMocks();
  mockRoute.params = {};
  jest.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(async () => {
  await act(async () => tree?.unmount());
});

describe('my own profile', () => {
  const open = async () => {
    await act(async () => {
      tree = renderer.create(<MyProfile />);
    });
  };

  it('shows every post on the tab it opens on, oldest included', async () => {
    await open();
    await settle();
    expect(mockGet).toHaveBeenCalledWith('/post/myPosts', { params: { profile: 'me' } });
    expect(shownPosts()).toEqual(allPosts);
  });

  it('starts with a few posts, so a long profile does not freeze the phone', async () => {
    await open();
    // A batch or two may already be in; the whole list never is.
    expect(shownPosts().length).toBeLessThan(POSTS);
    await settle();
    expect(shownPosts()).toHaveLength(POSTS);
  });

  it('shows every post on the Posts tab too', async () => {
    await open();
    await settle();
    await openTab('Posts');
    await settle();
    expect(shownPosts()).toEqual(allPosts);
  });

  it('shows every post again after another tab was open', async () => {
    await open();
    await settle();
    await openTab('Connects');
    expect(shownPosts()).toHaveLength(0);
    await openTab('About');
    await settle();
    expect(shownPosts()).toEqual(allPosts);
  });

  it('lists every video, not the first three', async () => {
    await open();
    await openTab('Videos');
    await settle(videosIn);
    expect(mockGet).toHaveBeenCalledWith('/watch/myWatchs', { params: { profile: 'me' } });
    expect(shownVideos()).toEqual(allVideos);
  });

  it('opens no video player for the list, and offers to delete my videos', async () => {
    await open();
    await openTab('Videos');
    await settle(videosIn);
    expect(players()).toHaveLength(0);
    expect(tree.root.findAllByProps({ accessibilityLabel: 'Delete video' }).length).toBeGreaterThanOrEqual(VIDEOS);
  });
});

describe("someone else's profile", () => {
  const open = async () => {
    mockRoute.params = { connectId: 'friend', connectData: { _id: 'friend', fullName: 'A Friend' } };
    await act(async () => {
      tree = renderer.create(<ConnectProfile />);
    });
  };

  it('shows every post on the tab it opens on, oldest included', async () => {
    await open();
    await settle();
    expect(mockGet).toHaveBeenCalledWith('/post/myPosts', { params: { profile: 'friend' } });
    expect(shownPosts()).toEqual(allPosts);
  });

  it('shows every post on the Posts tab too', async () => {
    await open();
    await settle();
    await openTab('Posts');
    await settle();
    expect(shownPosts()).toEqual(allPosts);
  });

  it('lists every video, not the first three, and none can be deleted', async () => {
    await open();
    await openTab('Videos');
    await settle(videosIn);
    expect(mockGet).toHaveBeenCalledWith('/watch/myWatchs', { params: { profile: 'friend' } });
    expect(shownVideos()).toEqual(allVideos);
    expect(players()).toHaveLength(0);
    expect(tree.root.findAllByProps({ accessibilityLabel: 'Delete video' })).toHaveLength(0);
  });
});
