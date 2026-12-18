// The home feed: later pages stay in the same visit, pulling down asks for a
// fresh ranking, posts that were on screen are reported as seen in batches,
// and someone the feed knows nothing about is offered topics.
import React from 'react';
import renderer, { act } from 'react-test-renderer';
import { FlatList } from 'react-native';

const makePosts = (from: number, count: number, author = 'other') =>
  Array.from({ length: count }, (_, i) => ({
    _id: `post${from + i}`,
    author: { _id: author },
    createdAt: '2026-12-01T00:00:00.000Z',
  }));

const mockServer = { coldStart: false, seenFails: false };
const mockGet = jest.fn(async (_url: string, options: any): Promise<any> => {
  const page = options?.params?.page || 1;
  return {
    status: 200,
    data: {
      posts: makePosts((page - 1) * 10, 10),
      hasMore: true,
      visit: 'visit-1',
      coldStart: mockServer.coldStart,
    },
  };
});
const mockPost = jest.fn(async (_url: string, _body: any): Promise<any> => {
  if (mockServer.seenFails) throw new Error('offline');
  return { status: 200, data: { ok: true } };
});
jest.mock('../src/lib/api', () => ({
  __esModule: true,
  default: {
    get: (url: string, options: any) => mockGet(url, options),
    post: (url: string, body: any) => mockPost(url, body),
  },
}));
jest.mock('../src/utils/cacheManager', () => ({
  __esModule: true,
  default: {
    getCachedPosts: jest.fn(async () => []),
    setCachedPosts: jest.fn(async () => {}),
    prependCachedPost: jest.fn(),
    removeCachedPost: jest.fn(),
    updateCachedPost: jest.fn(),
  },
}));
jest.mock('../src/contexts/ThemeContext', () => {
  const { themes } = jest.requireActual('../src/theme/colors');
  return { useTheme: () => ({ colors: themes.dark, isDarkMode: true, currentTheme: 'dark' }) };
});
jest.mock('react-redux', () => ({
  useSelector: (pick: any) => pick({ profile: { _id: 'me' } }),
}));
const mockFocus = { value: true };
jest.mock('@react-navigation/native', () => ({
  useIsFocused: () => mockFocus.value,
  useNavigation: () => ({ navigate: jest.fn(), setParams: jest.fn() }),
  useRoute: () => ({ params: {} }),
}));
jest.mock('react-native-vector-icons/MaterialIcons', () => 'Icon', { virtual: true });
jest.mock('../src/components/Post', () => 'Post');
jest.mock('../src/components/CreatePost', () => 'CreatePost');
jest.mock('../src/components/StorySlider', () => 'StorySlider');
jest.mock('../src/components/FeedBoostCards', () => 'FeedBoostCards');
jest.mock('../src/components/DebugInfo', () => 'DebugInfo');
jest.mock('../src/components/skeleton/PostSkeleton', () => 'PostSkeleton');
jest.mock('../src/components/post/FeedTopicsPrompt', () => 'FeedTopicsPrompt');
jest.mock('../src/components/glass', () => ({
  GlassBackground: ({ children }: any) => children,
  useGlassHeaderInset: () => 60,
}));
jest.mock('../src/components/FacebookHeader', () => ({ HOME_SCROLL_TOP_EVENT: 'home:top' }));
jest.mock('../src/contexts/HeaderVisibilityContext', () => ({
  useHeaderVisibility: () => ({ onScroll: jest.fn() }),
}));

import Home from '../src/screens/Home';

// The first render loads a lot of React Native; slow on a busy machine.
jest.setTimeout(60000);
let tree: renderer.ReactTestRenderer;
const open = async () => {
  await act(async () => {
    tree = renderer.create(<Home />);
  });
};
const list = () => tree.root.findByType(FlatList);
const onScreen = (posts: any[]) =>
  act(async () => {
    list().props.onViewableItemsChanged({
      viewableItems: posts.map(item => ({ item, isViewable: true })),
    });
  });
const seenCalls = () => mockPost.mock.calls.filter(([url]) => url === '/feed/seen');

beforeEach(() => {
  jest.clearAllMocks();
  mockServer.coldStart = false;
  mockServer.seenFails = false;
  mockFocus.value = true;
  jest.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(async () => {
  await act(async () => tree?.unmount());
  jest.useRealTimers();
});

it('loads the first page and keeps later pages in the same visit', async () => {
  await open();
  expect(mockGet).toHaveBeenLastCalledWith('/feed/posts', { params: { page: 1 } });
  expect(list().props.data).toHaveLength(10);
  await act(async () => {
    await list().props.onEndReached();
  });
  expect(mockGet).toHaveBeenLastCalledWith('/feed/posts', { params: { page: 2, visit: 'visit-1' } });
  expect(list().props.data).toHaveLength(20);
});

it('asks for a fresh ranking when pulled down', async () => {
  await open();
  await act(async () => {
    await list().props.refreshControl.props.onRefresh();
  });
  expect(mockGet).toHaveBeenLastCalledWith('/feed/posts', { params: { page: 1, refresh: 1 } });
});

it('counts a post as seen only after half of it stayed on screen for a second', async () => {
  await open();
  expect(list().props.viewabilityConfig).toEqual({
    itemVisiblePercentThreshold: 50,
    minimumViewTime: 1000,
  });
});

it('reports seen posts ten at a time, each once, never the person\'s own', async () => {
  await open();
  const others = makePosts(0, 10);
  const mine = makePosts(100, 1, 'me');
  await onScreen([...others.slice(0, 4), ...mine]);
  expect(seenCalls()).toHaveLength(0);
  await onScreen(others);
  expect(seenCalls()).toHaveLength(1);
  expect(seenCalls()[0][1]).toEqual({ postIds: others.map(post => post._id) });
  await onScreen(others);
  expect(seenCalls()).toHaveLength(1);
});

it('sends a few seen posts after a short wait', async () => {
  await open();
  jest.useFakeTimers();
  await onScreen(makePosts(0, 3));
  expect(seenCalls()).toHaveLength(0);
  await act(async () => {
    jest.advanceTimersByTime(4000);
  });
  expect(seenCalls()).toHaveLength(1);
  expect(seenCalls()[0][1]).toEqual({ postIds: ['post0', 'post1', 'post2'] });
});

it('sends what is waiting when the screen is left', async () => {
  await open();
  await onScreen(makePosts(0, 2));
  expect(seenCalls()).toHaveLength(0);
  mockFocus.value = false;
  await act(async () => {
    tree.update(<Home />);
  });
  expect(seenCalls()).toHaveLength(1);
});

it('tries again later when reporting fails', async () => {
  await open();
  mockServer.seenFails = true;
  await onScreen(makePosts(0, 10));
  expect(seenCalls()).toHaveLength(1);
  mockServer.seenFails = false;
  await onScreen(makePosts(0, 10));
  expect(seenCalls()).toHaveLength(2);
});

it('offers topics only to someone the feed knows nothing about', async () => {
  await open();
  const prompt = () => tree.root.findAll(n => (n.type as unknown) === 'FeedTopicsPrompt')[0];
  expect(prompt().props.visible).toBe(false);
  await act(async () => tree.unmount());
  mockServer.coldStart = true;
  await open();
  expect(prompt().props.visible).toBe(true);
});
