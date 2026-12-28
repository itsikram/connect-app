// A YouTube song picked in the media player: into Up next, saved on the phone,
// and played from there without a connection, also after the app was closed.
// The real screen and download code run here; the phone's storage, the server
// and the video player are faked.
const mockDisk = new Map<string, number>(); // the phone's files
const mockStore = new Map<string, string>(); // AsyncStorage
const mockTransfers: Array<{ url: string; finish: (status?: number) => void; fail: () => void }> = [];
let mockRoot = 'file:///data/one/Documents/';
let mockOnline = true;
let mockNetListeners: Array<(net: any) => void> = [];
let mockVideo: any = null; // what the video player on the screen was given
const mockServer = {
  app: 0,
  progress: {} as Record<string, any>,
  asked: [] as string[],
  watches: [] as any[],
  search: [] as any[],
  playlists: [] as any[],
};
const mockSeeks: number[] = [];
const mockPip = { startPip: jest.fn(), updatePip: jest.fn(), closePip: jest.fn(), pip: null as any };

jest.mock('expo-file-system/legacy', () => ({
  get documentDirectory() { return mockRoot; },
  cacheDirectory: 'file:///cache/',
  getInfoAsync: async (path: string) =>
    path.endsWith('/') ? { exists: true } : { exists: mockDisk.has(path), size: mockDisk.get(path) },
  makeDirectoryAsync: async () => {},
  readDirectoryAsync: async (dir: string) =>
    [...mockDisk.keys()].filter(uri => uri.startsWith(dir)).map(uri => uri.slice(dir.length)),
  deleteAsync: async (path: string) => { mockDisk.delete(path); },
  moveAsync: async ({ from, to }: any) => { mockDisk.set(to, mockDisk.get(from)!); mockDisk.delete(from); },
  copyAsync: async () => {},
  createDownloadResumable: (url: string, to: string) => ({
    downloadAsync: () => {
      if (!mockOnline) return Promise.reject(new Error('network'));
      return new Promise((resolve, reject) => {
        mockDisk.set(to, 1);
        mockTransfers.push({
          url,
          finish: (status = 200) => { mockDisk.set(to, 100); resolve({ status, headers: {} }); },
          fail: () => reject(new Error('network')),
        });
      });
    },
    cancelAsync: async () => {},
  }),
}));
jest.mock('expo-file-system', () => {
  class MockFile {
    uri: string;
    constructor(...parts: any[]) { this.uri = parts.map(p => (typeof p === 'string' ? p : p.uri)).join('/'); }
    get exists() { return mockDisk.has(this.uri); }
    get size() { return mockDisk.get(this.uri) ?? 0; }
    delete() { mockDisk.delete(this.uri); }
  }
  class MockDirectory extends MockFile {
    get exists() { return true; }
    list() { return []; }
    create() {}
  }
  return { File: MockFile, Directory: MockDirectory, Paths: { cache: { uri: 'file:///cache' }, document: { uri: 'file:///doc' }, availableDiskSpace: 1024 ** 4 } };
});
jest.mock('expo-media-library/legacy', () => ({
  requestPermissionsAsync: async () => ({ status: 'granted' }),
  getPermissionsAsync: async () => ({ status: 'granted' }),
  getAlbumAsync: async () => ({ id: 'album' }),
  createAssetAsync: async () => ({}),
}));
jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: {
    getItem: async (key: string) => mockStore.get(key) ?? null,
    setItem: async (key: string, value: string) => { mockStore.set(key, value); },
    removeItem: async (key: string) => { mockStore.delete(key); },
  },
}));
jest.mock('@react-native-community/netinfo', () => ({
  __esModule: true,
  default: {
    // 'none' for preloading: only this feature's own downloads are looked at.
    addEventListener: (listener: any) => {
      mockNetListeners.push(listener);
      listener({ type: 'none', isConnected: mockOnline });
      return () => { mockNetListeners = mockNetListeners.filter(other => other !== listener); };
    },
  },
}));
jest.mock('../src/lib/config', () => ({ __esModule: true, default: { SOCKET_BASE_URL: 'https://srv.test' } }));
jest.mock('../src/lib/api', () => {
  const app = mockServer.app;
  const answer = async (url: string, options?: any) => {
    // Asked by an app that was closed since: its downloads end.
    if (app !== mockServer.app) return { data: { status: 'failed', error: 'closed' } };
    if (!mockOnline) return new Promise(() => {}); // a dead connection: no answer at all
    if (url.includes('/progress/')) return { data: mockServer.progress[url.split('/').pop()!] || { status: 'running', pct: 10 } };
    if (url.includes('/download?')) {
      mockServer.asked.push(url);
      return { data: { status: 'accepted', progress_id: 'p1' } };
    }
    if (url.includes('watch/related')) return { data: mockServer.watches };
    if (url.includes('watch/search')) return { data: [] };
    if (url.includes('youtube') || url.includes('yt-search') || options?.params?.q) return { data: { items: mockServer.search } };
    if (url.includes('video-playlists')) return { data: { data: mockServer.playlists } };
    return { data: {} };
  };
  return {
    __esModule: true,
    default: {
      get: answer,
      post: async (url: string, body: any) => {
        if (url.includes('video-playlists')) mockServer.playlists = [{ _id: 'pl1', name: body.name, items: body.items }];
        return { data: { data: mockServer.playlists[0] } };
      },
      delete: async () => ({ data: {} }),
    },
  };
});
jest.mock('../src/lib/ytDownload', () => ({
  ...jest.requireActual('../src/lib/ytDownload'),
  searchYoutube: async () => mockServer.search,
}));
jest.mock('../src/lib/avCompat', () => {
  const React = require('react');
  return {
    Audio: {},
    ResizeMode: { CONTAIN: 'contain' },
    supportsNativeVideoBackgroundPlayback: true,
    Video: React.forwardRef((props: any, ref: any) => {
      React.useImperativeHandle(ref, () => ({
        playAsync: async () => {}, pauseAsync: async () => {},
        setPositionAsync: async (milliseconds: number) => { mockSeeks.push(milliseconds); },
        getStatusAsync: async () => ({ isLoaded: true, isPlaying: true, positionMillis: 0, durationMillis: 1000 }),
      }));
      mockVideo = props;
      return null;
    }),
  };
});
jest.mock('../src/lib/callSession', () => ({ isCallBusy: () => false }));
jest.mock('../src/lib/backgroundWork', () => ({ holdBackground: () => () => {} }));
jest.mock('../src/lib/mediaCover', () => ({ useNowPlaying: () => undefined, prepareCovers: async () => {} }));
jest.mock('../src/lib/mediaThumbnails', () => ({
  saveThumbnail: async () => null, saveThumbnails: async () => {}, useThumbnail: () => ({ uri: null, onError: () => {} }),
}));
jest.mock('../src/lib/pipBackgroundPlayback', () => ({
  configurePipAudioMode: async () => {}, createPipBackgroundSound: async () => null,
  unloadPipBackgroundSound: async () => 0, isAppBackgrounded: () => false,
}));
jest.mock('../src/lib/photoPermission', () => ({ requestPhotoPermission: async () => ({ granted: false }) }));
jest.mock('../src/contexts/WatchPipContext', () => ({ useWatchPipOptional: () => mockPip }));
jest.mock('../src/contexts/ThemeContext', () => {
  const pair = { primary: '#111', secondary: '#222' };
  return { useTheme: () => ({ colors: { primary: '#0af', text: pair, surface: pair, border: pair, background: pair }, isDarkMode: false }) };
});
jest.mock('../src/contexts/ToastContext', () => {
  const toast = { showSuccess: () => {}, showError: () => {}, showInfo: () => {} };
  return { useToast: () => toast };
});
jest.mock('../src/theme/watchTokens', () => ({
  useWatchTokens: () => new Proxy({}, { get: (_t, key) => (key === 'chromeElevation' ? {} : key === 'isDarkMode' ? false : '#112233') }),
}));
jest.mock('../src/hooks/useAudioEqualizer', () => ({ useAudioEqualizer: () => ({ state: {}, presets: [], isSupported: false }) }));
jest.mock('../src/components/EqualizerModal', () => () => null);
jest.mock('../src/components/PlayerOptionSheet', () => ({ __esModule: true, default: () => null }));
jest.mock('../src/components/Thumbnail', () => ({ Thumbnail: () => null }));
jest.mock('../src/components/SystemBarsModal', () => ({ __esModule: true, default: ({ visible, children }: any) => (visible ? children : null) }));
jest.mock('../src/components/KeyboardSafeView', () => ({ __esModule: true, default: ({ children }: any) => children }));
jest.mock('../src/components/VoiceTextInput', () => {
  const { TextInput } = require('react-native');
  return { __esModule: true, default: TextInput };
});
jest.mock('@react-native-community/slider', () => ({ __esModule: true, default: () => null }));
jest.mock('react-native-vector-icons/MaterialIcons', () => ({ __esModule: true, default: () => null }), { virtual: true });
jest.mock('react-native-safe-area-context', () => ({ SafeAreaView: ({ children }: any) => children }));
jest.mock('@react-navigation/native', () => ({
  useNavigation: () => ({ navigate: () => {} }),
  useFocusEffect: (effect: any) => require('react').useEffect(effect, [effect]),
}));
jest.mock('react-redux', () => ({ useSelector: (pick: any) => pick({ profile: { _id: 'me' } }) }));
jest.mock('expo-screen-orientation', () => ({ unlockAsync: async () => {}, lockAsync: async () => {}, OrientationLock: {} }));
jest.mock('expo-image-picker', () => ({}));

jest.setTimeout(60000); // real waits, and a busy computer

const SONG = {
  videoId: 'abcdefghijk',
  url: 'https://www.youtube.com/watch?v=abcdefghijk',
  title: 'আমার সোনার বাংলা',
  thumbnail: '',
  channelTitle: 'Channel',
};
const PAGE = SONG.url;

const mockLibraries: Record<string, any> = {
  react: require('react'),
  'react-native': require('react-native'),
  'react-test-renderer': require('react-test-renderer'),
};

let act: any;
let tree: any;
let alert: jest.Mock;

const settle = async (ms = 0) => {
  await act(async () => {
    for (let i = 0; i < 15; i += 1) await new Promise<void>(resolve => setImmediate(() => resolve()));
    if (ms) await new Promise(resolve => setTimeout(resolve, ms));
    for (let i = 0; i < 15; i += 1) await new Promise<void>(resolve => setImmediate(() => resolve()));
  });
};

/** Opens the app from nothing: only the phone's storage is still there. */
async function openApp(params: any = {}) {
  jest.resetModules();
  mockServer.app += 1;
  // The app's own code starts afresh; React and React Native need not.
  Object.entries(mockLibraries).forEach(([name, library]) => jest.doMock(name, () => library));
  mockNetListeners = [];
  mockTransfers.length = 0;
  mockVideo = null;
  const React = require('react');
  const renderer = require('react-test-renderer');
  act = renderer.act;
  alert = jest.fn();
  require('react-native').Alert.alert = alert;
  const MediaPlayer = require('../src/screens/MediaPlayer').default;
  const navigation = { goBack: () => {}, navigate: () => {} };
  await act(async () => { tree = renderer.create(<MediaPlayer route={{ params }} navigation={navigation} />); });
  await settle();
  return MediaPlayer;
}
const closeApp = async () => { await act(async () => { tree.unmount(); }); };

const words = () => {
  const out: string[] = [];
  const walk = (node: any) => {
    if (node == null) return;
    if (typeof node === 'string') out.push(node);
    else if (Array.isArray(node)) node.forEach(walk);
    else walk(node.children);
  };
  walk(tree.toJSON());
  return out.join('');
};
const queue = () => JSON.parse(mockStore.get('videoPlayerPlayQueue') || '[]');
const press = async (match: (props: any) => boolean) => {
  const [node] = tree.root.findAll((item: any) => typeof item.props?.onPress === 'function' && match(item.props));
  if (!node) throw new Error('nothing to press');
  await act(async () => { node.props.onPress(); });
  await settle();
};
/** Presses the smallest thing with this text in it. */
const pressText = async (text: string | RegExp) => {
  const holds = (node: any): boolean =>
    typeof node === 'string'
      ? typeof text === 'string' ? node.includes(text) : text.test(node)
      : (node.children || []).some(holds);
  const nodes = tree.root.findAll((item: any) => typeof item.props?.onPress === 'function' && holds(item));
  if (!nodes.length) throw new Error(`no "${text}" to press`);
  await act(async () => { nodes[nodes.length - 1].props.onPress(); });
  await settle();
};
const search = async () => {
  const { TextInput } = require('react-native');
  const [input] = tree.root.findAllByType(TextInput);
  await act(async () => { input.props.onChangeText('song'); });
  await settle(400);
};
const playing = () => mockVideo?.source?.uri;
const finishServer = (extra = {}) => {
  mockServer.progress.p1 = { status: 'completed', pct: 100, file_url: 'https://srv.test/files/song.mp4', title: SONG.title, ...extra };
};
/** The server is done and the file is on the phone. */
const finishDownload = async () => {
  finishServer({ watch_posted: true, watch_id: 'w1' });
  await settle(1100);
  expect(mockTransfers).toHaveLength(1);
  await act(async () => { mockTransfers[0].finish(); });
  await settle();
};

beforeEach(() => {
  mockDisk.clear();
  mockStore.clear();
  mockOnline = true;
  mockRoot = 'file:///data/one/Documents/';
  Object.assign(mockServer, { progress: {}, asked: [], watches: [], search: [SONG], playlists: [] });
  mockPip.startPip.mockClear();
  jest.spyOn(console, 'warn').mockImplementation(() => {});
  jest.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(async () => {
  await closeApp();
  mockServer.app += 1;
  jest.restoreAllMocks();
});

it('adds a picked song to Up next, saves it on the phone and plays it from there', async () => {
  await openApp();
  await search();
  await pressText(SONG.title);

  expect(queue()).toMatchObject([{ title: SONG.title, url: PAGE }]);
  expect(alert).toHaveBeenCalledWith('Download started', expect.stringContaining('without internet'));
  // On its way: said so, and the page is never given to the video player.
  expect(words()).toContain('Saving on this phone');
  expect(playing()).toBeUndefined();

  await finishDownload();
  const [saved] = queue();
  expect(queue()).toHaveLength(1);
  expect(saved).toMatchObject({ type: 'saved', title: SONG.title });
  expect(saved.url).toMatch(/^file:\/\/\/data\/one\/Documents\/downloads\/.+\.mp4$/);
  expect(mockDisk.has(saved.url)).toBe(true);
  expect(playing()).toBe(saved.url);
  expect(mockVideo.shouldPlay).toBe(true);
  expect(words()).not.toContain('Saving on this phone');
});

it('plays it after a restart with no connection at all', async () => {
  await openApp();
  await search();
  await pressText(SONG.title);
  await finishDownload();
  const { url } = queue()[0];
  await closeApp();

  mockOnline = false;
  await openApp();
  expect(playing()).toBe(url);
  expect(words()).toContain(SONG.title);
  expect(words()).toContain('1 up next');
});

it('finds the file again after an iPhone moved the app folder in an update', async () => {
  await openApp();
  await search();
  await pressText(SONG.title);
  await finishDownload();
  const { url } = queue()[0];
  await closeApp();

  const moved = url.replace('/one/', '/two/');
  mockDisk.clear();
  mockDisk.set(moved, 100);
  mockRoot = 'file:///data/two/Documents/';
  mockOnline = false;
  await openApp();
  expect(playing()).toBe(moved);
  expect(queue()).toMatchObject([{ url: moved, type: 'saved' }]);
});

it('turns the entry into the file when the download ends with the player closed', async () => {
  const MediaPlayer = await openApp();
  await search();
  await pressText(SONG.title);
  await closeApp();
  await finishDownload();
  expect(queue()[0].url).toBe(PAGE);

  const React = require('react');
  const renderer = require('react-test-renderer');
  await act(async () => { tree = renderer.create(<MediaPlayer route={{ params: {} }} navigation={{}} />); });
  await settle();
  expect(queue()).toMatchObject([{ type: 'saved', title: SONG.title }]);
  expect(playing()).toBe(queue()[0].url);
  expect(mockServer.asked).toHaveLength(1);
});

it('starts a download again that was cut off, as soon as there is a connection', async () => {
  await openApp();
  await search();
  await pressText(SONG.title);
  expect(mockServer.asked).toHaveLength(1);
  await closeApp();

  mockOnline = false;
  await openApp();
  expect(words()).toContain('Not on this phone yet');
  expect(playing()).toBeUndefined();
  expect(mockServer.asked).toHaveLength(1);

  mockOnline = true;
  await act(async () => { [...mockNetListeners].forEach(listener => listener({ type: 'wifi', isConnected: true, details: {} })); });
  await settle();
  expect(mockServer.asked).toHaveLength(2);
  await finishDownload();
  expect(queue()).toMatchObject([{ type: 'saved' }]);
  expect(mockStore.has('videoPlayerPendingDownloads')).toBe(false);
});

it('does not start a cancelled download again', async () => {
  await openApp();
  await search();
  await pressText(SONG.title);
  const { getBackgroundDownloadJobs, cancelBackgroundDownload } = require('../src/lib/ytDownloadManager');
  await act(async () => { cancelBackgroundDownload(getBackgroundDownloadJobs()[0].id); });
  await settle(1100);
  expect(words()).toContain('Not on this phone yet');
  expect(mockStore.has('videoPlayerPendingDownloads')).toBe(false);
  await closeApp();

  await openApp();
  expect(mockServer.asked).toHaveLength(1);
  // Asked for once more, by tapping Play.
  await press(props => props.accessibilityLabel === 'Pause' || props.accessibilityLabel === 'Play');
  expect(mockServer.asked).toHaveLength(2);
});

it('says why a download failed and tries again on request', async () => {
  await openApp();
  await search();
  await pressText(SONG.title);
  mockServer.progress.p1 = { status: 'failed', error: 'This video is private' };
  await settle(1100);
  expect(words()).toContain('This video is private');
  mockServer.progress = {};
  await pressText('Try again');
  expect(mockServer.asked).toHaveLength(2);
  expect(mockServer.asked[1]).toContain('post_as_watch=true');
  await finishDownload();
  expect(queue()).toMatchObject([{ type: 'saved' }]);
});

it('picking the same song twice keeps one entry and one download', async () => {
  await openApp();
  await search();
  await pressText(SONG.title);
  await search();
  await pressText('Channel');
  expect(queue()).toHaveLength(1);
  expect(queue()[0].playCount).toBe(1);
  expect(mockServer.asked).toHaveLength(1);
  await finishDownload();
  // Now on the phone: it plays, nothing is downloaded.
  await search();
  await pressText('Channel');
  expect(queue()).toHaveLength(1);
  expect(mockServer.asked).toHaveLength(1);
});

it('a song that is on Watch plays at once and is saved for later', async () => {
  const stream = 'https://srv.test/api/media/drive/w9';
  mockServer.search = [{ ...SONG, localWatch: { _id: 'w9', videoUrl: stream, caption: SONG.title, youtubeId: SONG.videoId } }];
  await openApp();
  await search();
  await pressText('In Watch');
  expect(playing()).toBe(stream);
  expect(words()).toContain('Saving on this phone');
  expect(mockTransfers.map(transfer => transfer.url)).toEqual([stream]);
  await act(async () => { mockTransfers[0].finish(); });
  await settle();
  // Not switched half-way through the song.
  expect(playing()).toBe(stream);
  expect(words()).toContain('on this phone');
  // The connection breaks off: it goes on from the file.
  await act(async () => { mockVideo.onPlaybackStatusUpdate({ isLoaded: false, hasError: true }); });
  expect(playing()).toBe('file:///data/one/Documents/downloads/watch-w9.mp4');
  await closeApp();

  mockOnline = false;
  await openApp();
  expect(playing()).toBe('file:///data/one/Documents/downloads/watch-w9.mp4');
});

it('goes past a song still downloading when one ends', async () => {
  const song = (id: string) => ({ queueId: id, videoId: id, url: `https://srv.test/${id}.mp3`, title: id, thumbnail: '', type: 'url', playCount: 1 });
  mockStore.set('videoPlayerPlayQueue', JSON.stringify([
    song('first'),
    { queueId: 'q2', videoId: `youtube-${SONG.videoId}`, url: PAGE, title: SONG.title, thumbnail: '', type: 'url', playCount: 1 },
    song('third'),
  ]));
  await openApp();
  expect(playing()).toBe('https://srv.test/first.mp3');
  const end = async () => {
    await act(async () => {
      mockVideo.onPlaybackStatusUpdate({ isLoaded: true, isPlaying: false, positionMillis: 1000, durationMillis: 1000, didJustFinish: true });
    });
    await settle();
  };
  await end();
  expect(playing()).toBe('https://srv.test/third.mp3');
  // The pop-out never gets the page either.
  await closeApp();
  const { playlist, videoUrl } = mockPip.startPip.mock.calls[0][0];
  expect(videoUrl).toBe('https://srv.test/third.mp3');
  expect(playlist.map((item: any) => item.id)).toEqual(['first', 'third']);
  await openApp();
});

it('a playlist kept in the account works on another phone', async () => {
  await openApp();
  await search();
  await pressText(SONG.title);
  await finishDownload();
  await pressText('Playlists');
  const { TextInput } = require('react-native');
  const input = tree.root.findAllByType(TextInput).find((node: any) => /Name this queue/.test(node.props.placeholder));
  await act(async () => { input.props.onChangeText('Mine'); });
  await pressText(/^Save$/);
  expect(mockServer.playlists[0].items).toMatchObject([{ url: PAGE, title: SONG.title }]);
  // Loaded here again it is the file at once.
  await pressText('Mine');
  expect(queue()).toMatchObject([{ type: 'saved' }]);
  expect(mockServer.asked).toHaveLength(1);
});

it('says so when the file was deleted, and does not hang', async () => {
  await openApp();
  await search();
  await pressText(SONG.title);
  await finishDownload();
  await closeApp();
  mockDisk.clear();
  await openApp();
  expect(words()).toContain('This file is no longer on this phone.');
  expect(playing()).toBeUndefined();
});

it('the AI agent’s download is in Up next as well', async () => {
  await openApp();
  await closeApp();
  const { startAgentYoutubeDownload } = require('../src/lib/agentYoutube');
  const React = require('react');
  const renderer = require('react-test-renderer');
  const MediaPlayer = require('../src/screens/MediaPlayer').default;
  await act(async () => { await startAgentYoutubeDownload({ url: PAGE, title: SONG.title, audioOnly: true }); });
  await act(async () => {
    tree = renderer.create(<MediaPlayer route={{ params: { playUrl: PAGE, playTitle: SONG.title } }} navigation={{}} />);
  });
  await settle();
  expect(queue()).toMatchObject([{ url: `${PAGE}#audio`, title: SONG.title }]);
  await finishDownload();
  expect(queue()).toHaveLength(1);
  expect(queue()[0].url).toMatch(/\.mp3$/);
  expect(playing()).toBe(queue()[0].url);
});

// Android 15 and newer: a player that starts before its place is on the screen
// can stay black for the whole song, with the sound on.
describe('on Android', () => {
  const library = mockLibraries['react-native'];
  const phone = Object.getOwnPropertyDescriptor(library, 'Platform')!;
  const realFrame = globalThis.requestAnimationFrame;
  const frames: any[] = [];
  const drawFrame = () => act(async () => { frames.splice(0).forEach((next) => next(0)); });
  let url: string;

  beforeEach(async () => {
    await openApp();
    await search();
    await pressText(SONG.title);
    await finishDownload();
    url = queue()[0].url;
    await closeApp();
    // Every openApp loads React Native's parts afresh: the phone is set on the library.
    const { Platform } = library;
    Object.defineProperty(library, 'Platform', {
      configurable: true,
      get: () => ({ ...Platform, OS: 'android', Version: 35, select: (from: any) => from.android ?? from.native ?? from.default }),
    });
    frames.length = 0;
    mockSeeks.length = 0;
    globalThis.requestAnimationFrame = ((next: any) => frames.push(next)) as any;
  });
  afterEach(() => {
    Object.defineProperty(library, 'Platform', phone);
    globalThis.requestAnimationFrame = realFrame;
    mockPip.pip = null;
  });

  it('the video starts once its place is on the screen', async () => {
    await openApp();
    expect(playing()).toBeUndefined();
    await drawFrame();
    expect(playing()).toBeUndefined();
    await drawFrame();
    expect(playing()).toBe(url);
  });

  it('full screen and the way back go on where the song was', async () => {
    await openApp();
    await drawFrame();
    await drawFrame();
    await act(async () => {
      mockVideo.onPlaybackStatusUpdate({ isLoaded: true, isPlaying: true, positionMillis: 42000, durationMillis: 200000 });
    });
    mockSeeks.length = 0;
    mockVideo = null;
    await press((props) => props.accessibilityLabel === 'Fullscreen');
    expect(playing()).toBeUndefined();
    await drawFrame();
    await drawFrame();
    expect(playing()).toBe(url);
    // The new player is told where to start (avCompat's `startAt`, in seconds).
    expect(mockVideo.startAt).toBe(42);

    mockSeeks.length = 0;
    mockVideo = null;
    let back = tree.root.findAll((node: any) => node.props?.name === 'fullscreen-exit')[0];
    while (typeof back.props.onPress !== 'function') back = back.parent;
    await act(async () => { back.props.onPress(); });
    await drawFrame();
    await drawFrame();
    expect(playing()).toBe(url);
    expect(mockVideo.startAt).toBe(42);
  });
});
