// The menu another app's share opens (src/components/ShareTargetSheet.tsx),
// with the app's own composer, story and send screens behind it.
import React from 'react';
import renderer, { act } from 'react-test-renderer';
import { Alert, DeviceEventEmitter } from 'react-native';

const mockShares = { listener: null as any, progress: null as any };
const mockFinish = jest.fn();
const mockSetPeople = jest.fn();
jest.mock('../src/lib/shareIntent', () => ({
  subscribeToShares: (onShare: any, onProgress: any) => {
    mockShares.listener = onShare;
    mockShares.progress = onProgress;
    return () => {};
  },
  finishShare: (share: any) => mockFinish(share.id),
  setSharePeople: (...args: any[]) => mockSetPeople(...args),
}));

const mockPost = jest.fn();
const mockCreateStory = jest.fn();
jest.mock('../src/lib/api', () => ({
  __esModule: true,
  default: {
    get: jest.fn(async (url: string) =>
      url === '/connects/getConnects' ? { data: [{ _id: 'cleo', fullName: 'Cleo' }, { _id: 'ben', fullName: 'Ben' }] } : { data: {} }),
    post: (...args: any[]) => mockPost(...args),
  },
  storyAPI: { createStory: (data: any) => mockCreateStory(data) },
}));
jest.mock('../src/lib/config', () => ({ __esModule: true, default: { SOCKET_BASE_URL: 'https://x' } }));

const mockState = {
  profile: { _id: 'me', fullName: 'Me' },
};
jest.mock('react-redux', () => ({ useSelector: (pick: any) => pick(mockState) }));
jest.mock('../src/lib/recentChats', () => ({
  savedChatPeople: jest.fn(async () => [{ _id: 'ben', fullName: 'Ben', profilePic: '' }]),
  latestChatPeople: jest.fn(async () => []),
}));
const mockNavigate = jest.fn();
jest.mock('../src/lib/navigationService', () => ({ navigate: (...args: any[]) => mockNavigate(...args) }));
let mockLocked = false;
jest.mock('../src/lib/appLockState', () => ({ useAppLockShown: () => mockLocked }));
const mockToast = jest.fn();
jest.mock('../src/contexts/ToastContext', () => ({
  useToast: () => ({ showInfo: mockToast, showSuccess: mockToast, showError: mockToast }),
}));
jest.mock('../src/contexts/ModernToastContext', () => ({ useModernToast: () => ({ showToast: mockToast }) }));
jest.mock('../src/contexts/SettingsContext', () => ({ useSettings: () => ({ settings: {} }) }));
jest.mock('../src/contexts/AuthContext', () => ({
  AuthContext: jest.requireActual('react').createContext({ user: { firstName: 'Me', profile: { _id: 'me' } } }),
}));
jest.mock('../src/contexts/ThemeContext', () => {
  const { themes } = jest.requireActual('../src/theme/colors');
  return { useTheme: () => ({ colors: themes.dark, isDarkMode: true }) };
});
jest.mock('react-native-vector-icons/MaterialIcons', () => 'Icon', { virtual: true });
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
jest.mock('../src/components/SystemBarsModal', () => 'Modal');
jest.mock('../src/components/KeyboardSafeView', () => 'KeyboardSafeView');
jest.mock('../src/components/glass/GlassSheetFill', () => ({
  __esModule: true, default: () => null, useGlassFillColor: (color: string) => color,
}));
jest.mock('../src/components/UserPP', () => 'UserPP');
jest.mock('../src/components/ProfileImage', () => 'ProfileImage');
jest.mock('../src/components/VoiceTextInput', () => 'VoiceTextInput');
jest.mock('../src/components/MentionTextInput', () => 'MentionTextInput');
jest.mock('../src/components/modern', () => ({ ModernButton: 'ModernButton' }));
jest.mock('../src/services/aiAgentService', () => ({}));
jest.mock('../src/services/postWriter', () => ({ WRITE_MODES: [] }));
jest.mock('../src/theme/feedTokens', () => ({ useFeedTokens: () => ({}) }));
jest.mock('expo-image-picker', () => ({ UIImagePickerPreferredAssetRepresentationMode: { Compatible: 'c' } }));
const mockJobs: any[] = [];
jest.mock('../src/lib/ytDownloadManager', () => ({ getBackgroundDownloadJobs: () => mockJobs }));
jest.mock('../src/components/YoutubeDownloadUI', () => ({ YoutubeDownloadSheet: 'YoutubeDownloadSheet' }));
jest.mock('../src/components/FacebookDownloadUI', () => ({ FacebookDownloadSheet: 'FacebookDownloadSheet' }));

jest.mock('../src/lib/connectShare/outbox', () => ({
  ...jest.requireActual('../src/lib/connectShare/outbox'),
  filesForNearby: async (files: any[]) => files.map(file => ({ uri: file.original || file.uri, name: file.name, size: file.size, mime: file.mimeType })),
}));

import ShareTargetSheet from '../src/components/ShareTargetSheet';

jest.setTimeout(90000);
const photo = (n = 1) => ({ uri: `file:///p${n}.jpg`, name: `p${n}.jpg`, mimeType: 'image/jpeg', size: 10 });
const video = { uri: 'file:///v.mp4', name: 'v.mp4', mimeType: 'video/mp4', size: 10 };
let tree: renderer.ReactTestRenderer;
const open = async (user: any = { _id: 'u' }) => {
  await act(async () => { tree = renderer.create(<ShareTargetSheet user={user} />); });
};
const share = (id: string, text: string, files: any[] = [], more = {}) =>
  act(async () => { mockShares.listener({ id, text, files, ...more }); });
/** These tests run as iPhone, where one modal closes before the next opens. */
const swap = () => act(async () => { await new Promise(resolve => setTimeout(resolve, 550)); });
const label = (text: string | RegExp) =>
  tree.root.findAll(n => typeof n.props.accessibilityLabel === 'string' &&
    (typeof text === 'string' ? n.props.accessibilityLabel.startsWith(text) : text.test(n.props.accessibilityLabel)) &&
    typeof n.props.onPress === 'function')[0];
const press = async (text: string | RegExp) => {
  await act(async () => { await label(text).props.onPress(); });
  await swap();
};
// Elements given as props point back to their owner and cannot be written out.
const shown = () => JSON.stringify(tree.toJSON() || '', (key, value) => (/icon|Accessory/.test(key) ? undefined : value));
const calls = (url: string) => mockPost.mock.calls.filter(call => call[0] === url);
const postNow = async () => {
  await act(async () => { await tree.root.findByProps({ title: 'Post Now' }).props.onPress(); });
  await swap();
};

beforeEach(() => {
  jest.clearAllMocks();
  mockLocked = false;
  mockJobs.length = 0;
  jest.spyOn(console, 'log').mockImplementation(() => {});
  mockPost.mockImplementation(async (url: string) =>
    url.startsWith('/upload')
      ? { status: 200, data: { secure_url: `https://media/${mockPost.mock.calls.length}` } }
      : { status: 200, data: { post: { _id: 'new' } } });
  mockCreateStory.mockResolvedValue({ status: 200, data: {} });
});
afterEach(async () => { await act(async () => tree?.unmount()); });

it('shows four choices, with a reason where one is not possible', async () => {
  await open();
  await share('1', 'hello');
  expect(shown()).toContain('hello');
  expect(shown()).toContain('Stories need a photo');
  expect(label('Story.').props.disabled).toBe(true);
  expect(label('Post.').props.disabled).toBe(false);
  expect(label('Watch.').props.disabled).toBe(true);
  expect(label('Send to someone.').props.disabled).toBe(false);
});

it('waits for sign-in and for App lock', async () => {
  await open(null);
  await share('1', 'hello');
  expect(tree.toJSON()).toBeNull();
  expect(mockToast).toHaveBeenCalledWith(expect.stringMatching(/Sign in/), 5000);
  mockLocked = true;
  await act(async () => tree.update(<ShareTargetSheet user={{ _id: 'u' }} />));
  expect(tree.toJSON()).toBeNull();
  mockLocked = false;
  await act(async () => tree.update(<ShareTargetSheet user={{ _id: 'u' }} />));
  expect(shown()).toContain('hello');
  expect(mockFinish).not.toHaveBeenCalled();
});

it('does not take a starting app for a signed-out one', async () => {
  await act(async () => { tree = renderer.create(<ShareTargetSheet user={null} loading />); });
  await share('1', 'hello');
  expect(mockToast).not.toHaveBeenCalled();
  expect(mockSetPeople).not.toHaveBeenCalled();
  await act(async () => tree.update(<ShareTargetSheet user={{ _id: 'u' }} />));
  expect(shown()).toContain('hello');
  expect(mockToast).not.toHaveBeenCalled();
});

it('posts text and photos only after Post Now', async () => {
  const made = jest.fn();
  const sub = DeviceEventEmitter.addListener('post:created', made);
  await open();
  await share('1', 'look', [photo(1), photo(2)]);
  await press('Post.');
  expect(tree.root.findByType('MentionTextInput' as any).props.value).toBe('look');
  expect(mockPost).not.toHaveBeenCalled();
  await postNow();
  expect(calls('/upload/')).toHaveLength(2);
  expect(calls('/post/create')).toHaveLength(1);
  expect(made).toHaveBeenCalledWith({ _id: 'new' });
  expect(mockFinish).toHaveBeenCalledWith('1');
  expect(tree.toJSON()).toBeNull();
  sub.remove();
});

it('puts a video on Watch', async () => {
  await open();
  await share('1', 'my clip', [video]);
  await press('Watch.');
  await postNow();
  expect(calls('/upload/video')).toHaveLength(1);
  expect(calls('/watch/create')[0][1]).toMatchObject({ caption: 'my clip', videoUrl: expect.stringMatching(/^https:/) });
  expect(calls('/post/create')).toHaveLength(0);
});

it('keeps the post after a failure and does not upload its photos twice', async () => {
  await open();
  await share('1', '', [photo()]);
  await press('Post.');
  mockPost.mockImplementation(async (url: string) => {
    if (url === '/upload/') return { status: 200, data: { secure_url: 'https://media/1' } };
    throw { message: 'Network Error' };
  });
  await postNow();
  expect(shown()).toContain('No internet connection');
  expect(mockFinish).not.toHaveBeenCalled();
  mockPost.mockResolvedValue({ status: 200, data: {} });
  await postNow();
  expect(calls('/upload/')).toHaveLength(1);
  expect(mockFinish).toHaveBeenCalledWith('1');
});

it('goes back to the menu when the composer is closed', async () => {
  await open();
  await share('1', 'hello');
  await press('Post.');
  await press('Close');
  expect(shown()).toContain('Share to Connect');
  expect(mockFinish).not.toHaveBeenCalled();
});

it('makes one story of each photo, and only when asked', async () => {
  await open();
  await share('1', '', [photo(1), photo(2)]);
  await press('Story.');
  expect(calls('/upload/')).toHaveLength(2);
  expect(mockCreateStory).not.toHaveBeenCalled();
  const button = tree.root.findAll(n => typeof n.props.onPress === 'function' &&
    n.findAll(c => c.props.children === 'Share 2 stories').length > 0).pop()!;
  await act(async () => { await button.props.onPress(); });
  expect(mockCreateStory).toHaveBeenCalledTimes(2);
  expect(mockFinish).toHaveBeenCalledWith('1');
});

it('sends to several people, and opens the chat when it is one', async () => {
  await open();
  await share('1', 'hi there', [photo()]);
  await press('Send to someone.');
  expect(label(/^Send\. Choose/).props.disabled).toBe(true);
  await press('Ben');
  await press('Cleo');
  await press('Send to Ben, Cleo');
  expect(calls('/message/send').map(([, body]) => body.receiverId)).toEqual(['ben', 'cleo']);
  expect(calls('/message/send')[0][1].message).toBe('hi there');
  expect(mockFinish).toHaveBeenCalledWith('1');
  expect(mockNavigate).not.toHaveBeenCalled();

  await share('2', 'again', [], { person: { id: 'ben', accountId: 'me' } });
  await press('Send to Ben');
  expect(mockNavigate).toHaveBeenCalledWith('Message', {
    screen: 'SingleMessage', params: { connect: expect.objectContaining({ _id: 'ben' }) },
  });
});

it('does not pick a person of another account', async () => {
  await open();
  await share('1', 'hi', [], { person: { id: 'ben', accountId: 'other' } });
  expect(label(/^Send\. Choose/)).toBeTruthy();
});

it('replaces a share nothing was done with, and lets one wait behind open work', async () => {
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  await open();
  await share('1', 'first');
  await share('2', 'second');
  expect(mockFinish).toHaveBeenCalledWith('1');
  expect(shown()).toContain('second');
  await press('Post.');
  await share('3', 'third');
  expect(alert).toHaveBeenCalled();
  expect(tree.root.findByType('MentionTextInput' as any).props.value).toBe('second');
  await postNow();
  expect(shown()).toContain('third');
});

it('shows progress while files are copied, and drops a share cancelled then', async () => {
  await open();
  await act(async () => mockShares.progress({ percent: 40 }));
  expect(shown()).toContain('40%');
  await press('Cancel');
  await act(async () => mockShares.progress({ percent: 60 }));
  expect(tree.toJSON()).toBeNull();
  await share('1', '', [video]);
  expect(mockFinish).toHaveBeenCalledWith('1');
  expect(tree.toJSON()).toBeNull();
});

it('leaves out one file', async () => {
  await open();
  await share('1', '', [photo(), video]);
  expect(label('Post.').props.disabled).toBe(true);
  await press('Leave out file 2');
  expect(label('Post.').props.disabled).toBe(false);
});

it('fetches a YouTube link for Watch', async () => {
  await open();
  await share('1', 'Song\nhttps://youtu.be/dQw4w9WgXcQ');
  await press('Watch.');
  const sheet = () => tree.root.findByType('YoutubeDownloadSheet' as any);
  expect(sheet().props).toMatchObject({ videoId: 'dQw4w9WgXcQ', title: 'Song', forWatch: true });
  await act(async () => sheet().props.onClose());
  await swap();
  expect(shown()).toContain('Share to Connect');
  await press('Watch.');
  mockJobs.push({ id: 'yt-1' });
  await act(async () => sheet().props.onClose());
  await swap();
  expect(mockFinish).toHaveBeenCalledWith('1');
});

// "Connect Share" in Android's own share sheet.
describe('Connect Share picked in the phone\'s share sheet', () => {
  const big = { uri: 'too-big:0', original: 'content://gallery/7', name: 'trip.mp4', mimeType: 'video/mp4', size: 2_000_000_000 };
  const nearby = (id: string, files: any[], more = {}) => share(id, '', files, { target: 'nearby', ...more });
  const later = (ms: number) => act(async () => { await new Promise(resolve => setTimeout(resolve, ms)); });
  const opened = ['Menu', {
    screen: 'ConnectShare', initial: false,
    params: { files: [{ uri: 'content://gallery/7', name: 'trip.mp4', size: 2_000_000_000, mime: 'video/mp4' }] },
  }];

  it('goes straight to its screen with the original, once', async () => {
    await open();
    await nearby('1', [big]);
    expect(tree.toJSON()).toBeNull();
    await later(600);
    expect(mockNavigate).toHaveBeenCalledTimes(1);
    expect(mockNavigate).toHaveBeenCalledWith(...opened);
    expect(mockFinish).toHaveBeenCalledTimes(1);
    expect(mockFinish).toHaveBeenCalledWith('1');
    expect(tree.toJSON()).toBeNull();
    // The same file a second time is a new share.
    await nearby('2', [big]);
    await later(600);
    expect(mockNavigate).toHaveBeenCalledTimes(2);
  });

  it('waits for App lock, and for the screens after signing in', async () => {
    await open(null);
    await nearby('1', [big]);
    mockLocked = true;
    await act(async () => tree.update(<ShareTargetSheet user={{ _id: 'u' }} />));
    await later(1000);
    expect(mockNavigate).not.toHaveBeenCalled();
    mockLocked = false;
    await act(async () => tree.update(<ShareTargetSheet user={{ _id: 'u' }} />));
    await later(100);
    expect(mockNavigate).not.toHaveBeenCalled();
    await later(900);
    expect(mockNavigate).toHaveBeenCalledWith(...opened);
  });

  it('waits behind a post that is being written', async () => {
    jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    await open();
    await share('1', 'hello');
    await press('Post.');
    await nearby('2', [big]);
    await later(600);
    expect(mockNavigate).not.toHaveBeenCalled();
    await postNow();
    await later(100);
    expect(mockFinish.mock.calls.map(([id]) => id)).toEqual(['1', '2']);
    expect(mockNavigate).toHaveBeenCalledWith(...opened);
  });

  it('says it when some files could not be read', async () => {
    await open();
    await nearby('1', [big], { skipped: 2 });
    await later(600);
    expect(mockToast).toHaveBeenCalledWith('2 files could not be read.', 5000);
    expect(mockNavigate).toHaveBeenCalledTimes(1);
  });

  it('opens the menu when there is no file for it', async () => {
    await open();
    await nearby('1', [], { skipped: 1 });
    await later(600);
    expect(mockNavigate).not.toHaveBeenCalled();
    expect(shown()).toContain('could not read what was shared');
    await share('2', 'only words', [], { target: 'nearby' });
    expect(shown()).toContain('only words');
    expect(label('Post.').props.disabled).toBe(false);
  });
});

it('offers recent chats to the phone, and none after signing out', async () => {
  await open();
  expect(mockSetPeople).toHaveBeenLastCalledWith([{ id: 'ben', name: 'Ben', image: '' }], 'me');
  await act(async () => tree.update(<ShareTargetSheet user={null} />));
  expect(mockSetPeople).toHaveBeenLastCalledWith([], '');
});
