// The media player as a music player: a video opened from Downloads plays,
// whatever played before; a file that cannot be played says so and the next one
// plays; a song goes on from its spot (last time, fullscreen, the pop-out); and
// nothing starts or changes by itself. The real screen runs here; the phone's
// storage, the server, the pop-out and the video player are faked.
const mockDisk = new Map<string, number>(); // the phone's files
const mockStore = new Map<string, string>(); // AsyncStorage
const mockTransfers: Array<{ url: string; finish: (status?: number) => void; fail: () => void }> = [];
let mockRoot = 'file:///data/one/Documents/';
let mockOnline = true;
let mockNetListeners: Array<(net: any) => void> = [];
let mockVideo: any = null; // what the video player on the screen was given
const mockGiven: string[] = []; // every file or link it was given, in order
const mockPlayers: Array<{ uri?: string; startAt?: number }> = []; // players new on the screen
const mockSeeks: number[] = []; // spots it was moved to
const mockToasts: string[] = [];
const mockServer = {
  app: 0,
  progress: {} as Record<string, any>,
  asked: [] as string[],
  watches: [] as any[],
  search: [] as any[],
  playlists: [] as any[],
  // Streams of YouTube videos: undefined is a server that does not know them.
  stream: undefined as undefined | 'yes' | 'none',
  streamAsked: [] as string[],
  streamsGiven: 0,
};
const mockPip: any = { startPip: jest.fn(), updatePip: jest.fn(), closePip: jest.fn(), pip: null as any };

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
    if (url.includes('/yt-download/stream-link')) {
      const sound = options?.params?.audio === '1';
      mockServer.streamAsked.push(`${options?.params?.url}|${sound ? 'sound' : 'picture'}`);
      if (!mockServer.stream) return { data: {} };
      if (mockServer.stream === 'none') {
        throw Object.assign(new Error('Request failed with status code 404'), {
          response: { status: 404, data: { error: 'No stream for this video', code: 'no_stream' } },
        });
      }
      mockServer.streamsGiven += 1;
      return {
        data: {
          stream_url: `https://srv.test/api/yt-download/stream/ticket${mockServer.streamsGiven}/${sound ? 'audio.m4a' : 'master.m3u8'}`,
          kind: sound ? 'file' : 'hls',
          has_video: !sound,
          expires_at: Date.now() + 6 * 60 * 60 * 1000,
        },
      };
    }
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
        setPositionAsync: async (ms: number) => { mockSeeks.push(ms / 1000); },
        getStatusAsync: async () => ({ isLoaded: true, isPlaying: !!mockVideo?.shouldPlay, positionMillis: 0, durationMillis: 200000 }),
      }));
      React.useEffect(() => { mockPlayers.push({ uri: props.source?.uri, startAt: props.startAt }); }, []);
      mockVideo = props;
      if (props.source?.uri && mockGiven[mockGiven.length - 1] !== props.source.uri) mockGiven.push(props.source.uri);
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
  const toast = { showSuccess: () => {}, showError: (message: string) => { mockToasts.push(message); }, showInfo: () => {} };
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
let screen: any; // the element on the screen, to draw it again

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
  screen = <MediaPlayer route={{ params }} navigation={navigation} />;
  await act(async () => { tree = renderer.create(screen); });
  await settle();
  return MediaPlayer;
}
/** Another screen opens the player that is already there, for another video. */
const openAgain = async (params: any) => {
  screen = require('react').cloneElement(screen, { route: { params } });
  await act(async () => { tree.update(screen); });
  await settle();
};
/** The screen is drawn again, as when the pop-out (not a part of it) changes. */
const redraw = async () => {
  await act(async () => { tree.update(require('react').cloneElement(screen)); });
  await settle();
};
const popOut = async (pip: any) => {
  mockPip.pip = pip;
  await redraw();
};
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
  Object.assign(mockServer, {
    progress: {}, asked: [], watches: [], search: [SONG], playlists: [],
    stream: undefined, streamAsked: [], streamsGiven: 0,
  });
  mockPip.startPip = jest.fn();
  mockPip.updatePip = jest.fn();
  mockPip.closePip = jest.fn(() => { mockPip.pip = null; });
  mockPip.pip = null;
  mockGiven.length = 0;
  mockPlayers.length = 0;
  mockSeeks.length = 0;
  mockToasts.length = 0;
  jest.spyOn(console, 'warn').mockImplementation(() => {});
  jest.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(async () => {
  await closeApp();
  mockServer.app += 1;
  jest.restoreAllMocks();
});

const DOWNLOADS = 'file:///data/one/Documents/downloads/';
const CLIP = `${DOWNLOADS}clip.mp4`;
const song = (id: string) => ({
  queueId: id, videoId: id, url: `https://srv.test/${id}.mp3`, title: `Song ${id}`, thumbnail: '', type: 'url', playCount: 1,
});
const urlOf = (id: string) => song(id).url;
const upNext = (...ids: string[]) => mockStore.set('videoPlayerPlayQueue', JSON.stringify(ids.map(song)));
const lastTime = (id: string, more: any = {}) =>
  mockStore.set('videoPlayerPlaybackState', JSON.stringify({
    queueId: id, videoId: id, url: urlOf(id), queueIndex: 0, currentVideoIndex: 0,
    playPass: 1, positionSeconds: 0, isPlaying: true, isLooping: false, ...more,
  }));
/** The player says where it is, as often as it does while a song plays. */
const at = async (seconds: number, more: any = {}) => {
  await act(async () => {
    mockVideo.onPlaybackStatusUpdate({
      isLoaded: true, isPlaying: !!mockVideo.shouldPlay, positionMillis: seconds * 1000, durationMillis: 200000, ...more,
    });
  });
  await settle();
};
const fails = async () => {
  await act(async () => { mockVideo.onPlaybackStatusUpdate({ isLoaded: false, hasError: true }); });
  await settle();
};
const pressLabel = async (label: string, nth = 0) => {
  const nodes = tree.root.findAll((item: any) => typeof item.props?.onPress === 'function' && item.props.accessibilityLabel === label);
  if (!nodes[nth]) throw new Error(`no "${label}" to press`);
  await act(async () => { nodes[nth].props.onPress(); });
  await settle();
};
const fromDownloads = (uri = CLIP, title = 'My clip') => ({ source: { type: 'video', uri, title, poster: '' } });

describe('a video opened from Downloads', () => {
  it('plays, also when other songs are in Up next', async () => {
    mockDisk.set(CLIP, 100);
    upNext('one', 'two');
    lastTime('two', { positionSeconds: 30 });
    await openApp(fromDownloads());
    expect(playing()).toBe(CLIP);
    expect(mockVideo.shouldPlay).toBe(true);
    // Nothing else was loaded on the way: not the first song, not last time's.
    expect(mockGiven).toEqual([CLIP]);
    expect(mockPlayers).toEqual([{ uri: CLIP, startAt: 0 }]);
    // It is in Up next now, once, after what was there.
    expect(queue().map((item: any) => item.url)).toEqual([urlOf('one'), urlOf('two'), CLIP]);
    expect(words()).toContain('Up next 3/3');
  });

  it('plays from the Library when Up next is empty', async () => {
    mockDisk.set(`${DOWNLOADS}a.mp4`, 100);
    mockDisk.set(CLIP, 100);
    mockDisk.set(`${DOWNLOADS}z.mp4`, 100);
    await openApp(fromDownloads());
    expect(playing()).toBe(CLIP);
    expect(mockGiven).toEqual([CLIP]);
    expect(queue()).toEqual([]);
  });

  it('plays a video of the phone that is not in the Library', async () => {
    const own = 'file:///storage/emulated/0/DCIM/Camera/holiday.mp4';
    upNext('one');
    await openApp(fromDownloads(own, 'holiday.mp4'));
    expect(playing()).toBe(own);
    expect(mockGiven).toEqual([own]);
    expect(words()).toContain('holiday.mp4');
  });

  it('is asked for once: the next tap and a refresh do not bring it back', async () => {
    mockDisk.set(CLIP, 100);
    upNext('one', 'two');
    await openApp(fromDownloads());
    expect(playing()).toBe(CLIP);
    await pressText('Song two');
    expect(playing()).toBe(urlOf('two'));
    await pressLabel('Refresh library');
    await settle(50);
    expect(playing()).toBe(urlOf('two'));
    expect(queue()).toHaveLength(3);
  });

  it('plays when the player is open already, and again for the next one', async () => {
    mockDisk.set(CLIP, 100);
    mockDisk.set(`${DOWNLOADS}other.mp4`, 100);
    upNext('one', 'two');
    await openApp();
    expect(playing()).toBe(urlOf('one'));
    await pressLabel('Pause');
    await openAgain(fromDownloads());
    expect(playing()).toBe(CLIP);
    expect(mockVideo.shouldPlay).toBe(true);
    await openAgain(fromDownloads(`${DOWNLOADS}other.mp4`, 'Other'));
    expect(playing()).toBe(`${DOWNLOADS}other.mp4`);
    // The same one again: it is in Up next once.
    await openAgain(fromDownloads());
    expect(playing()).toBe(CLIP);
    expect(queue().filter((item: any) => item.url === CLIP)).toHaveLength(1);
  });

  it('takes the music back from the pop-out', async () => {
    mockDisk.set(CLIP, 100);
    upNext('one', 'two');
    mockPip.pip = {
      source: 'library', libraryVideoId: 'two', videoId: 'two', videoUrl: urlOf('two'),
      title: 'Song two', playing: true, currentTime: 80, playPass: 1, playlist: [],
    };
    await openApp(fromDownloads());
    expect(mockPip.closePip).toHaveBeenCalled();
    expect(words()).not.toContain('Playing in pop-out mode');
    expect(playing()).toBe(CLIP);
    expect(mockVideo.shouldPlay).toBe(true);
    // From its beginning, not from where the pop-out's song was.
    expect(mockPlayers).toEqual([{ uri: CLIP, startAt: 0 }]);
  });
});

describe('a file that cannot be played', () => {
  it('is tried once more, then says so and the next song plays', async () => {
    mockDisk.set(CLIP, 100);
    mockStore.set('videoPlayerPlayQueue', JSON.stringify([
      { queueId: 'bad', videoId: `saved-${CLIP}`, url: CLIP, title: 'Broken clip', thumbnail: '', type: 'saved', playCount: 1 },
      song('two'),
      song('three'),
    ]));
    await openApp();
    expect(playing()).toBe(CLIP);
    const reloads = mockVideo.reloadKey;
    await fails();
    expect(playing()).toBe(CLIP);
    expect(mockVideo.reloadKey).toBe(reloads + 1);
    await fails();
    expect(playing()).toBe(urlOf('two'));
    expect(mockVideo.shouldPlay).toBe(true);
    expect(mockToasts).toEqual(['Could not play "Broken clip". Playing the next one.']);
    await at(5);
    // Tapped again: it gets its try, and says so when it fails again.
    await pressText('Broken clip');
    expect(playing()).toBe(CLIP);
    expect(words()).not.toContain('could not be played');
    await fails();
    await fails();
    expect(playing()).toBe(urlOf('two'));
  });

  it('stops with a way to try again when nothing else can play', async () => {
    mockDisk.set(CLIP, 100);
    mockStore.set('videoPlayerPlayQueue', JSON.stringify([
      { queueId: 'bad', videoId: `saved-${CLIP}`, url: CLIP, title: 'Broken clip', thumbnail: '', type: 'saved', playCount: 1 },
    ]));
    await openApp();
    await fails();
    await fails();
    expect(playing()).toBe(CLIP);
    expect(mockVideo.shouldPlay).toBe(false);
    expect(words()).toContain('This file could not be played.');
    expect(mockToasts).toEqual([]);
    const reloads = mockVideo.reloadKey;
    await pressText('Try again');
    expect(mockVideo.reloadKey).toBe(reloads + 1);
    expect(mockVideo.shouldPlay).toBe(true);
    expect(words()).not.toContain('could not be played');
    // It plays this time.
    await at(3);
    expect(words()).not.toContain('could not be played');
  });

  it('does not go round and round when no song can play (no connection)', async () => {
    upNext('one', 'two', 'three');
    await openApp();
    const { setRepeatPlaylist } = require('../src/lib/playerRepeat');
    await act(async () => { setRepeatPlaylist(true); });
    await settle();
    for (let i = 0; i < 12 && mockVideo.shouldPlay; i += 1) await fails();
    expect(mockVideo.shouldPlay).toBe(false);
    expect(mockToasts).toHaveLength(1);
    expect(words()).toContain('Check your connection');
    await act(async () => { setRepeatPlaylist(false); });
  });

  it('goes on from where it broke off when it loads again', async () => {
    upNext('one', 'two');
    await openApp();
    await at(50);
    const reloads = mockVideo.reloadKey;
    await fails();
    expect(mockVideo.reloadKey).toBe(reloads + 1);
    // It got further: when it breaks off again, it is loaded again.
    await at(90);
    await fails();
    expect(mockVideo.reloadKey).toBe(reloads + 2);
    expect(playing()).toBe(urlOf('one'));
  });

  it('whose file is gone: Play goes to the next song that can play', async () => {
    mockStore.set('videoPlayerPlayQueue', JSON.stringify([
      { queueId: 'gone', videoId: `saved-${CLIP}`, url: CLIP, title: 'Deleted clip', thumbnail: '', type: 'saved', playCount: 1 },
      song('two'),
    ]));
    await openApp();
    expect(words()).toContain('This file is no longer on this phone.');
    expect(playing()).toBeUndefined();
    await press(props => props.accessibilityLabel === 'Pause' || props.accessibilityLabel === 'Play');
    expect(playing()).toBe(urlOf('two'));
    expect(mockVideo.shouldPlay).toBe(true);
  });
});

describe('the song from last time', () => {
  it('is there again, paused where it was, and nothing else was loaded', async () => {
    upNext('one', 'two', 'three');
    lastTime('two', { positionSeconds: 42, isPlaying: false });
    await openApp();
    expect(playing()).toBe(urlOf('two'));
    expect(mockVideo.shouldPlay).toBe(false);
    expect(mockGiven).toEqual([urlOf('two')]);
    expect(mockPlayers).toEqual([{ uri: urlOf('two'), startAt: 42 }]);
    await at(42);
    expect(mockVideo.shouldPlay).toBe(false);
    expect(mockSeeks).toEqual([]);
  });

  it('plays on when it was playing', async () => {
    upNext('one', 'two', 'three');
    lastTime('three', { positionSeconds: 12, isPlaying: true });
    await openApp();
    expect(playing()).toBe(urlOf('three'));
    expect(mockVideo.shouldPlay).toBe(true);
    expect(mockPlayers).toEqual([{ uri: urlOf('three'), startAt: 12 }]);
  });
});

describe('fullscreen', () => {
  it('goes on from the same spot, and so does the small player afterwards', async () => {
    mockDisk.set(CLIP, 100);
    await openApp(fromDownloads());
    await at(61);
    await pressLabel('Fullscreen');
    expect(mockPlayers[mockPlayers.length - 1]).toEqual({ uri: CLIP, startAt: 61 });
    expect(mockVideo.trackKey).toBeTruthy();
    await at(61);
    await at(95);
    const [modal] = tree.root.findAll((item: any) => typeof item.props?.onRequestClose === 'function');
    await act(async () => { await modal.props.onRequestClose(); });
    await settle();
    expect(mockPlayers).toHaveLength(3);
    expect(mockPlayers[2]).toEqual({ uri: CLIP, startAt: 95 });
    expect(mockVideo.shouldPlay).toBe(true);
  });
});

describe('Up next', () => {
  it('a tap on the song that is on plays it', async () => {
    upNext('one', 'two');
    await openApp();
    await at(20);
    await pressLabel('Pause');
    expect(mockVideo.shouldPlay).toBe(false);
    await pressText('Song one');
    expect(playing()).toBe(urlOf('one'));
    expect(mockVideo.shouldPlay).toBe(true);
    // And leaves it alone while it plays.
    await pressText('Song one');
    expect(mockVideo.shouldPlay).toBe(true);
    expect(mockSeeks).toEqual([]);
  });

  it('a song that plays twice starts its second time round on the screen, not in the pop-out', async () => {
    mockStore.set('videoPlayerPlayQueue', JSON.stringify([{ ...song('a'), playCount: 2 }, song('b')]));
    await openApp();
    await at(10);
    await at(200, { didJustFinish: true, isPlaying: false });
    expect(words()).toContain('Repeat 2/2');
    expect(mockPip.startPip).not.toHaveBeenCalled();
    expect(playing()).toBe(urlOf('a'));
    expect(mockVideo.shouldPlay).toBe(true);
    expect(mockSeeks).toEqual([0]);
    // After its second time the next song plays.
    await at(200, { didJustFinish: true, isPlaying: false });
    expect(playing()).toBe(urlOf('b'));
    expect(mockPip.startPip).not.toHaveBeenCalled();
  });

  it('removing the song that is on, while paused, does not start the next one', async () => {
    upNext('one', 'two', 'three');
    await openApp();
    await at(20);
    await pressLabel('Pause');
    await pressLabel('Remove from up next', 0);
    expect(playing()).toBe(urlOf('two'));
    expect(mockVideo.shouldPlay).toBe(false);
    // The next songs play as always.
    await pressLabel('Next');
    expect(playing()).toBe(urlOf('three'));
    expect(mockVideo.shouldPlay).toBe(true);
  });

  it('removing the last song while it plays goes on with the first', async () => {
    upNext('one', 'two', 'three');
    await openApp();
    await pressText('Song three');
    expect(playing()).toBe(urlOf('three'));
    await pressLabel('Remove from up next', 2);
    expect(playing()).toBe(urlOf('one'));
    expect(mockVideo.shouldPlay).toBe(true);
    expect(mockGiven).toEqual([urlOf('one'), urlOf('three'), urlOf('one')]);
  });

  it('removing a song above the one that is on changes nothing', async () => {
    upNext('one', 'two', 'three');
    await openApp();
    await pressText('Song two');
    await at(33);
    await pressLabel('Remove from up next', 0);
    expect(playing()).toBe(urlOf('two'));
    expect(mockVideo.shouldPlay).toBe(true);
    expect(mockGiven).toEqual([urlOf('one'), urlOf('two')]);
  });

  it('Clear stops the music: the Library does not start by itself', async () => {
    mockDisk.set(CLIP, 100);
    upNext('one', 'two');
    await openApp();
    expect(mockVideo.shouldPlay).toBe(true);
    await pressText('Clear');
    expect(queue()).toEqual([]);
    expect(mockVideo.shouldPlay).toBe(false);
    // A tap in the Library plays.
    await pressText('Library');
    await pressText('clip');
    expect(playing()).toBe(CLIP);
    expect(mockVideo.shouldPlay).toBe(true);
  });
});

describe('the Library, with nothing in Up next', () => {
  const files = ['a', 'b', 'c'].map(name => `${DOWNLOADS}tune-${name}.mp4`);
  const filterInput = () => {
    const { TextInput } = require('react-native');
    return tree.root.findAllByType(TextInput).find((node: any) => node.props.placeholder === 'Filter your library');
  };

  it('keeps its song while the list is searched', async () => {
    files.forEach(file => mockDisk.set(file, 100));
    await openApp();
    await pressText('Library');
    await pressText('tune-b');
    expect(playing()).toBe(files[1]);
    await at(15);
    await act(async () => { filterInput().props.onChangeText('tune-c'); });
    await settle();
    expect(playing()).toBe(files[1]);
    await at(16);
    await act(async () => { filterInput().props.onChangeText(''); });
    await settle();
    expect(playing()).toBe(files[1]);
    // Another sort order, another filter: the same.
    await pressLabel('Change sort order');
    expect(playing()).toBe(files[1]);
    await pressText(/^Server$/);
    expect(words()).not.toContain('tune-a');
    expect(playing()).toBe(files[1]);
    await pressText(/^Local$/);
    expect(playing()).toBe(files[1]);
    expect(mockVideo.shouldPlay).toBe(true);
    expect(mockGiven.filter(uri => uri === files[1])).toHaveLength(1);
    expect(mockPlayers).toHaveLength(1);
    // Next goes into what the Library shows now; with nothing there, it stays.
    await pressText(/^All$/);
    await pressLabel('Next');
    expect(playing()).not.toBe(files[1]);
  });

  it('keeps its song when a new download arrives', async () => {
    files.forEach(file => mockDisk.set(file, 100));
    await openApp();
    await pressText('Library');
    await pressText('tune-b');
    await at(15);
    mockDisk.set(`${DOWNLOADS}a-new-one.mp4`, 100);
    mockDisk.set(`${DOWNLOADS}tune-0.mp4`, 100);
    await pressLabel('Refresh library');
    await settle(50);
    expect(words()).toContain('a-new-one');
    expect(playing()).toBe(files[1]);
    expect(mockGiven.filter(uri => uri === files[1])).toHaveLength(1);
  });

  it('a tap on the song that is on plays it', async () => {
    files.forEach(file => mockDisk.set(file, 100));
    await openApp();
    await pressText('Library');
    await pressText('tune-b');
    await at(15);
    await pressLabel('Pause');
    expect(mockVideo.shouldPlay).toBe(false);
    await pressText('tune-b');
    expect(mockVideo.shouldPlay).toBe(true);
    expect(playing()).toBe(files[1]);
  });
});

describe('the pop-out', () => {
  const pipOf = (id: string, more: any = {}) => ({
    source: 'library', libraryVideoId: id, videoId: id, videoUrl: urlOf(id), title: `Song ${id}`,
    playing: true, currentTime: 0, playPass: 1, playlist: [], ...more,
  });

  it('"open" brings its song to the screen at its spot, also in a player just opened', async () => {
    upNext('one', 'two', 'three');
    lastTime('one', { positionSeconds: 5 });
    await openApp({ videoId: 'three', queueId: 'three', resumeAt: 50, autoplay: true, playUrl: urlOf('three'), playTitle: 'Song three' });
    expect(playing()).toBe(urlOf('three'));
    expect(mockVideo.shouldPlay).toBe(true);
    expect(mockGiven).toEqual([urlOf('three')]);
    expect(mockPlayers).toEqual([{ uri: urlOf('three'), startAt: 50 }]);
    expect(queue()).toHaveLength(3);
  });

  it('"open" of a paused song stays paused', async () => {
    upNext('one', 'two');
    await openApp({ videoId: 'two', queueId: 'two', resumeAt: 33, autoplay: false, playUrl: urlOf('two') });
    expect(playing()).toBe(urlOf('two'));
    expect(mockVideo.shouldPlay).toBe(false);
    expect(mockPlayers).toEqual([{ uri: urlOf('two'), startAt: 33 }]);
  });

  it('the screen follows the pop-out to its next song, and "Return here" goes on there', async () => {
    upNext('one', 'two', 'three');
    await openApp();
    await at(10);
    await popOut(pipOf('one', { currentTime: 10 }));
    expect(words()).toContain('Playing in pop-out mode');
    // The pop-out went on to the next song by itself.
    await popOut(pipOf('two', { currentTime: 0 }));
    expect(words()).toContain('Up next 2/3');
    await popOut(pipOf('two', { currentTime: 70 }));
    mockPlayers.length = 0;
    await pressText('Return here');
    expect(mockPip.closePip).toHaveBeenCalled();
    await redraw();
    expect(playing()).toBe(urlOf('two'));
    expect(mockVideo.shouldPlay).toBe(true);
    expect(mockPlayers).toEqual([{ uri: urlOf('two'), startAt: 70 }]);
  });

  it('closed with its own button: the music stops, the song stays where it was', async () => {
    upNext('one', 'two');
    await openApp();
    await at(10);
    await popOut(pipOf('one', { currentTime: 10 }));
    await popOut(pipOf('one', { currentTime: 64 }));
    mockPlayers.length = 0;
    await popOut(null);
    expect(words()).not.toContain('Playing in pop-out mode');
    expect(playing()).toBe(urlOf('one'));
    expect(mockVideo.shouldPlay).toBe(false);
    expect(mockPlayers).toEqual([{ uri: urlOf('one'), startAt: 64 }]);
    await pressLabel('Play');
    expect(mockVideo.shouldPlay).toBe(true);
  });
});

describe('a YouTube song, before its file is on the phone', () => {
  const STREAM = /^https:\/\/srv\.test\/api\/yt-download\/stream\/ticket\d+\/master\.m3u8$/;
  const entry = (more: any = {}) => ({
    queueId: 'yt1', videoId: 'youtube-abcdefghijk', url: PAGE, title: SONG.title, thumbnail: '', type: 'url', playCount: 1, ...more,
  });
  const pick = async () => {
    await openApp();
    await search();
    await pressText(SONG.title);
  };

  beforeEach(() => {
    mockServer.stream = 'yes';
  });

  it('plays at once, as a stream from our server, while it is saved on the phone', async () => {
    await pick();
    expect(playing()).toMatch(STREAM);
    expect(mockVideo.shouldPlay).toBe(true);
    // The page itself is never given to the player.
    expect(mockGiven.some(uri => uri.includes('youtube.com'))).toBe(false);
    expect(mockServer.streamAsked).toEqual([`${PAGE}|picture`]);
    // And its download was started as always.
    expect(mockServer.asked).toHaveLength(1);
    await at(12);
    expect(words()).toContain('Playing from YouTube');
    expect(words()).toContain('saving on this phone');
    // Asked for once: drawing the screen again asks for nothing.
    await redraw();
    await at(13);
    expect(mockServer.streamAsked).toHaveLength(1);
  });

  it('goes on as a stream when its file arrives half-way; paused, it becomes the file at the same spot', async () => {
    await pick();
    const stream = playing();
    await at(40);
    await finishDownload();
    // Nothing is heard of the file arriving.
    expect(playing()).toBe(stream);
    expect(queue()[0].url).toBe(PAGE);
    await at(55);
    expect(playing()).toBe(stream);

    await pressLabel('Pause');
    const [saved] = queue();
    expect(queue()).toHaveLength(1);
    expect(saved).toMatchObject({ type: 'saved', title: SONG.title });
    expect(playing()).toBe(saved.url);
    expect(mockVideo.shouldPlay).toBe(false);
    await at(0); // the file is loaded
    expect(mockSeeks).toEqual([55]);
    await pressLabel('Play');
    expect(mockVideo.shouldPlay).toBe(true);
    expect(playing()).toBe(saved.url);
  });

  it('streamed to its end, it plays from its file the next time', async () => {
    mockStore.set('videoPlayerPlayQueue', JSON.stringify([entry({ playCount: 2 })]));
    await openApp();
    await pressText(SONG.title); // starts its download
    const stream = playing();
    expect(stream).toMatch(STREAM);
    await at(30);
    await finishDownload();
    expect(playing()).toBe(stream);
    await at(200, { didJustFinish: true, isPlaying: false });
    // Its second time round: the file, from the start.
    const [saved] = queue();
    expect(saved.type).toBe('saved');
    expect(playing()).toBe(saved.url);
    expect(mockVideo.shouldPlay).toBe(true);
    await at(0);
    expect(mockSeeks.filter(spot => spot > 1)).toEqual([]);
  });

  it('a stream that breaks off goes on from its file, when that has arrived', async () => {
    await pick();
    const stream = playing();
    await at(30);
    await finishDownload();
    await at(64);
    expect(playing()).toBe(stream);
    await fails();
    const [saved] = queue();
    expect(playing()).toBe(saved.url);
    expect(mockVideo.shouldPlay).toBe(true);
    await at(0);
    expect(mockSeeks).toEqual([64]);
    // No new stream was needed for that.
    expect(mockServer.streamAsked).toHaveLength(1);
  });

  it('a stream that breaks off is asked for anew once; then the song waits for its file and goes on from its spot', async () => {
    await pick();
    const first = playing();
    await at(20);
    await fails();
    expect(playing()).toMatch(STREAM);
    expect(playing()).not.toBe(first);
    expect(mockServer.streamAsked).toHaveLength(2);
    await at(21);

    await fails();
    expect(playing()).toBeUndefined();
    expect(mockServer.streamAsked).toHaveLength(2);
    expect(words()).toContain('Saving on this phone');
    expect(mockToasts).toEqual([]);

    await finishDownload();
    expect(playing()).toBe(queue()[0].url);
    expect(mockVideo.shouldPlay).toBe(true);
    await at(0);
    expect(mockSeeks).toEqual([21]);
  });

  it('waits for its file, as before, when the server knows no streams', async () => {
    mockServer.stream = undefined;
    await pick();
    expect(playing()).toBeUndefined();
    expect(words()).toContain('Saving on this phone');
    await redraw();
    await redraw();
    expect(mockServer.streamAsked).toHaveLength(1);
    await finishDownload();
    expect(playing()).toBe(queue()[0].url);
    expect(mockVideo.shouldPlay).toBe(true);
  });

  it('waits for its file when this video has no stream', async () => {
    mockServer.stream = 'none';
    await pick();
    expect(playing()).toBeUndefined();
    expect(words()).toContain('Saving on this phone');
    expect(mockGiven).toEqual([]);
    await finishDownload();
    expect(playing()).toBe(queue()[0].url);
  });

  it('with music playing: its stream is asked for ahead, Next goes to it, and it plays', async () => {
    mockStore.set('videoPlayerPlayQueue', JSON.stringify([song('a'), entry()]));
    await openApp();
    expect(playing()).toBe(urlOf('a'));
    await at(10);
    expect(mockServer.streamAsked).toEqual([`${PAGE}|picture`]);
    await pressLabel('Next');
    expect(playing()).toMatch(STREAM);
    expect(mockVideo.shouldPlay).toBe(true);
    expect(mockServer.streamAsked).toHaveLength(1);
  });

  it('with music playing and a server without streams, a tap on it changes nothing but starts its download', async () => {
    mockServer.stream = undefined;
    mockStore.set('videoPlayerPlayQueue', JSON.stringify([song('a'), entry()]));
    await openApp();
    await at(10);
    await pressText(SONG.title);
    expect(playing()).toBe(urlOf('a'));
    expect(mockVideo.shouldPlay).toBe(true);
    expect(mockServer.asked).toHaveLength(1);
  });

  it('asks for the sound alone of a song picked as MP3', async () => {
    mockStore.set('videoPlayerPlayQueue', JSON.stringify([entry({ url: `${PAGE}#audio`, videoId: 'youtube-audio-abcdefghijk' })]));
    await openApp();
    expect(mockServer.streamAsked).toEqual([`${PAGE}|sound`]);
    expect(playing()).toMatch(/\/stream\/ticket1\/audio\.m4a$/);
  });

  it('is not tried without a connection', async () => {
    mockOnline = false;
    mockStore.set('videoPlayerPlayQueue', JSON.stringify([entry()]));
    await openApp();
    expect(mockServer.streamAsked).toEqual([]);
    expect(playing()).toBeUndefined();
    expect(words()).toContain('Not on this phone yet');
  });
});
