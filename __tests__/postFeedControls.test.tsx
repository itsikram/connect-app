// The feed controls on a post card: the reason line, Show more / fewer like
// this, Snooze, Why am I seeing this, Report, and the note with Undo that
// takes a hidden post's place.
import React from 'react';
import renderer, { act } from 'react-test-renderer';

const mockServer = { fail: false };
const mockPost = jest.fn(async (_url: string, _body: any): Promise<any> => {
  if (mockServer.fail) throw Object.assign(new Error('offline'), { response: { data: { message: 'No connection' } } });
  return { status: 200, data: { ok: true } };
});
jest.mock('../src/lib/api', () => ({
  __esModule: true,
  default: { post: (url: string, body: any) => mockPost(url, body) },
}));
const mockRemoveCached = jest.fn(async (_id: string) => {});
jest.mock('../src/utils/cacheManager', () => ({
  __esModule: true,
  default: { removeCachedPost: (id: string) => mockRemoveCached(id) },
}));
jest.mock('../src/contexts/ThemeContext', () => {
  const { themes } = jest.requireActual('../src/theme/colors');
  return { useTheme: () => ({ colors: themes.dark, isDarkMode: true, currentTheme: 'dark' }) };
});
const mockShowToast = jest.fn();
jest.mock('../src/contexts/ModernToastContext', () => ({
  useModernToast: () => ({ showToast: mockShowToast }),
}));
const mockNav = { navigate: jest.fn() };
jest.mock('@react-navigation/native', () => ({ useNavigation: () => mockNav }));
jest.mock('react-native-vector-icons/MaterialIcons', () => 'Icon', { virtual: true });
jest.mock('../src/components/SystemBarsModal', () => ({ children }: any) => children);
jest.mock('../src/components/glass/GlassSheetFill', () => ({
  __esModule: true,
  default: () => null,
  useGlassFillColor: (color: string) => color,
}));
const mockStorage = new Map<string, string>();
jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: {
    getItem: jest.fn(async (k: string) => mockStorage.get(k) ?? null),
    setItem: jest.fn(async (k: string, v: string) => { mockStorage.set(k, v); }),
  },
}));

import {
  FeedHiddenCard,
  FeedMenuItems,
  FeedMenuSheet,
  FeedReasonLine,
  FeedSheets,
  REPORT_REASONS,
  resetPostFeedMemory,
  usePostFeed,
} from '../src/components/post/PostFeedControls';
import FeedTopicsPrompt from '../src/components/post/FeedTopicsPrompt';

const POST = {
  _id: 'post1',
  author: { _id: 'a1', fullName: 'Rafi Khan' },
  feedContext: {
    reason: { kind: 'topic', label: 'Because you like posts about sports' },
    why: [
      { kind: 'topic', text: 'You often react to posts about sports.' },
      { kind: 'popular', text: 'Many people responded to this post.' },
    ],
  },
};

const mockMenuClosed = jest.fn();
const Card = ({ post }: { post: any }) => {
  const feed = usePostFeed(post, { onMenuClose: mockMenuClosed, viewerId: 'me' });
  if (feed.state) return <FeedHiddenCard feed={feed} post={post} />;
  return (
    <>
      <FeedReasonLine reason={post.feedContext?.reason} />
      <FeedMenuItems feed={feed} post={post} />
      <FeedSheets feed={feed} post={post} />
    </>
  );
};

// The first render loads a lot of React Native; slow on a busy machine.
jest.setTimeout(60000);
let tree: renderer.ReactTestRenderer;
const open = async (post: any = POST) => {
  await act(async () => {
    tree = renderer.create(<Card post={post} />);
  });
};
const find = (label: string) =>
  tree.root.findAll(n => n.props?.accessibilityLabel === label && n.props.onPress)[0];
const press = (label: string) => act(async () => { await find(label).props.onPress(); });
const text = () =>
  tree.root
    .findAll(n => (n.type as unknown) === 'Text')
    .map(n => [n.props.children].flat(Infinity).filter(c => typeof c === 'string' || typeof c === 'number').join(''))
    .join(' | ');

beforeEach(() => {
  jest.clearAllMocks();
  mockServer.fail = false;
  mockStorage.clear();
  resetPostFeedMemory();
});
afterEach(() => act(async () => tree?.unmount()));

it('says why a suggested post is there', async () => {
  await open();
  expect(text()).toContain('Because you like posts about sports');
});

it('shows no reason line on a post that needs none', async () => {
  await open({ ...POST, feedContext: { reason: null, why: [] } });
  expect(text()).not.toContain('Because');
});

it('asks for more like this and says so', async () => {
  await open();
  await press('Show more like this');
  expect(mockPost).toHaveBeenCalledWith('/feed/feedback', { postId: 'post1', action: 'more' });
  expect(mockMenuClosed).toHaveBeenCalled();
  expect(mockShowToast).toHaveBeenCalledWith(expect.objectContaining({ type: 'success' }));
});

it('hides a post, then brings it back with Undo', async () => {
  await open();
  await press('Show fewer like this');
  expect(mockPost).toHaveBeenLastCalledWith('/feed/feedback', { postId: 'post1', action: 'hide' });
  expect(text()).toContain('Post hidden');
  expect(mockRemoveCached).toHaveBeenCalledWith('post1');
  await press('Undo');
  expect(mockPost).toHaveBeenLastCalledWith('/feed/feedback', { postId: 'post1', action: 'undo' });
  expect(text()).toContain('Because you like posts about sports');
});

it('keeps the post when hiding fails', async () => {
  await open();
  mockServer.fail = true;
  await press('Show fewer like this');
  expect(text()).not.toContain('Post hidden');
  expect(mockShowToast).toHaveBeenCalledWith(expect.objectContaining({ type: 'error', message: 'No connection' }));
  expect(mockRemoveCached).not.toHaveBeenCalled();
});

it('snoozes the author by first name and undoes it', async () => {
  await open();
  await press('Snooze Rafi for 30 days');
  expect(mockPost).toHaveBeenLastCalledWith('/feed/feedback', { postId: 'post1', action: 'snooze' });
  expect(text()).toContain('Snoozed for 30 days');
  expect(text()).toContain("You won't see posts from Rafi");
  await press('Undo');
  expect(mockPost).toHaveBeenLastCalledWith('/feed/feedback', { action: 'unsnooze', authorId: 'a1' });
  expect(text()).toContain('Because you like posts about sports');
});

it('goes back to the hidden note when a snooze from there is undone', async () => {
  await open();
  await press('Show fewer like this');
  await press('Snooze Rafi for 30 days');
  expect(text()).toContain('Snoozed for 30 days');
  await press('Undo');
  expect(text()).toContain('Post hidden');
});

it('still shows the note after the card left the screen and came back', async () => {
  await open();
  await press('Show fewer like this');
  await act(async () => tree.unmount());
  await open();
  expect(text()).toContain('Post hidden');
  await press('Undo');
  await act(async () => tree.unmount());
  await open();
  expect(text()).not.toContain('Post hidden');
});

it('explains the post and leads to the feed settings', async () => {
  await open();
  await press('Why am I seeing this?');
  expect(text()).toContain("Why you're seeing this post");
  expect(text()).toContain('You often react to posts about sports.');
  expect(text()).toContain('Many people responded to this post.');
  expect(text()).toContain('Nobody pays to be shown here.');
  await press('Feed settings');
  expect(mockNav.navigate).toHaveBeenCalledWith('Settings', { tab: 'feed' });
  expect(text()).not.toContain("Why you're seeing this post");
});

it('leaves "Why am I seeing this?" out where the server gave no reason', async () => {
  await open({ _id: 'post2', author: { _id: 'a1', fullName: 'Rafi Khan' } });
  expect(find('Why am I seeing this?')).toBeUndefined();
  expect(find('Show fewer like this')).toBeDefined();
});

it('reports a post with one of the reasons the server accepts', async () => {
  await open();
  await press('Report post');
  for (const reason of REPORT_REASONS) expect(find(reason)).toBeDefined();
  await press('Spam');
  expect(mockPost).toHaveBeenLastCalledWith('/report/post', { postId: 'post1', reason: 'Spam', details: '' });
  expect(text()).toContain('Thanks for telling us');
  expect(find('Undo')).toBeUndefined();
});

it('keeps the report sheet open when the report fails', async () => {
  await open();
  await press('Report post');
  mockServer.fail = true;
  await press('Spam');
  expect(text()).toContain('Report post');
  expect(text()).not.toContain('Thanks for telling us');
  expect(mockShowToast).toHaveBeenCalledWith(expect.objectContaining({ type: 'error' }));
});

describe('the topics prompt', () => {
  const show = async (visible: boolean) => {
    await act(async () => {
      tree = renderer.create(<FeedTopicsPrompt visible={visible} />);
    });
  };

  it('stays away from someone the feed already knows', async () => {
    await show(false);
    expect(tree.toJSON()).toBeNull();
  });

  it('opens the feed settings', async () => {
    await show(true);
    expect(text()).toContain('Make this feed yours');
    await press('Choose topics');
    expect(mockNav.navigate).toHaveBeenCalledWith('Settings', { tab: 'feed' });
  });

  it('does not come back once closed', async () => {
    await show(true);
    await press('Not now');
    expect(tree.toJSON()).toBeNull();
    await act(async () => tree.unmount());
    await show(true);
    expect(tree.toJSON()).toBeNull();
  });
});

// The same controls on a video of the Videos screen.
describe('on a video', () => {
  const VIDEO = {
    _id: 'watch1',
    author: { _id: 'a1', fullName: 'Rafi Khan' },
    feedContext: {
      reason: { kind: 'topic', label: 'Because you like videos about sports' },
      why: [{ kind: 'topic', text: 'You like videos about sports.' }],
    },
  };
  const mockForget = jest.fn();
  const VideoCard = ({ video }: { video: any }) => {
    const feed = usePostFeed(video, { video: true, viewerId: 'me', onMenuClose: mockMenuClosed, onForget: mockForget });
    return (
      <>
        <FeedMenuSheet feed={feed} post={video} visible onClose={mockMenuClosed} />
        <FeedSheets feed={feed} post={video} />
      </>
    );
  };
  const openVideo = async (video: any = VIDEO) => {
    await act(async () => {
      tree = renderer.create(<VideoCard video={video} />);
    });
  };

  it('offers the feed choices in words about videos, and no report', async () => {
    await openVideo();
    const shown = text();
    expect(shown).toContain('This video');
    expect(shown).toContain('More videos like this one in your feed');
    expect(shown).toContain('Hide this video and see fewer like it');
    expect(shown).toContain('Snooze Rafi for 30 days');
    expect(shown).toContain('Why am I seeing this?');
    expect(shown).not.toContain('Report');
  });

  it('hides a video by its own id and tells the screen once the server has it', async () => {
    await openVideo();
    await press('Show fewer like this');
    expect(mockPost).toHaveBeenCalledWith('/feed/feedback', { watchId: 'watch1', action: 'hide' });
    expect(mockForget).toHaveBeenCalledWith('watch1');
    // The remembered home feed is not touched for a video.
    expect(mockRemoveCached).not.toHaveBeenCalled();
  });

  it('keeps the video when the server cannot be reached', async () => {
    mockServer.fail = true;
    await openVideo();
    await press('Show fewer like this');
    expect(mockForget).not.toHaveBeenCalled();
    expect(mockShowToast).toHaveBeenCalledWith(expect.objectContaining({ type: 'error' }));
  });

  it('asks for more videos like this one, and snoozes the author', async () => {
    await openVideo();
    await press('Show more like this');
    expect(mockPost).toHaveBeenCalledWith('/feed/feedback', { watchId: 'watch1', action: 'more' });
    expect(mockShowToast).toHaveBeenCalledWith(
      expect.objectContaining({ type: 'success', message: "You'll see more videos like this." }),
    );
    await press('Snooze Rafi for 30 days');
    expect(mockPost).toHaveBeenLastCalledWith('/feed/feedback', { watchId: 'watch1', action: 'snooze' });
    expect(mockForget).toHaveBeenCalledWith('watch1');
  });

  it('explains why a video is shown', async () => {
    await openVideo();
    await press('Why am I seeing this?');
    const shown = text();
    expect(shown).toContain("Why you're seeing this video");
    expect(shown).toContain('You like videos about sports.');
  });

  it('a hidden post and a hidden video with the same id are remembered apart', async () => {
    await openVideo({ ...VIDEO, _id: 'post1' });
    await press('Show fewer like this');
    await act(async () => tree.unmount());
    await open();
    // The post card is still the post, not the "hidden" note.
    expect(text()).toContain('Because you like posts about sports');
  });
});
