// Adding many videos of the phone to the media player at once: the list of the
// phone's videos (PhoneVideoPicker), what Up next and the Library get, that they
// are still there after a restart, and the phone's own picker as the other way.
// The real screen runs here; the phone's gallery and storage are faked.
const mockGallery: any = {};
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
  isVideo: jest.requireActual('../src/lib/mediaThumbnails').isVideo,
  saveThumbnail: async () => null, saveThumbnails: async () => {}, useThumbnail: () => ({ uri: null, onError: () => {} }),
}));
jest.mock('../src/lib/pipBackgroundPlayback', () => ({
  configurePipAudioMode: async () => {}, createPipBackgroundSound: async () => null,
  unloadPipBackgroundSound: async () => 0, isAppBackgrounded: () => false,
}));
jest.mock('../src/contexts/WatchPipContext', () => ({ useWatchPipOptional: () => mockPip }));
jest.mock('../src/contexts/ThemeContext', () => {
  const pair = { primary: '#111', secondary: '#222' };
  return { useTheme: () => ({ colors: { primary: '#0af', text: pair, surface: pair, border: pair, background: pair }, isDarkMode: false }) };
});
jest.mock('../src/contexts/ToastContext', () => {
  const toast = { showSuccess: (message: string) => { mockToasts.push(message); }, showError: (message: string) => { mockToasts.push(message); }, showInfo: () => {} };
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
jest.mock('react-native-safe-area-context', () => ({
  SafeAreaView: ({ children }: any) => children,
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
jest.mock('@react-navigation/native', () => ({
  useNavigation: () => ({ navigate: () => {} }),
  useFocusEffect: (effect: any) => require('react').useEffect(effect, [effect]),
}));
jest.mock('react-redux', () => ({ useSelector: (pick: any) => pick({ profile: { _id: 'me' } }) }));
jest.mock('expo-screen-orientation', () => ({ unlockAsync: async () => {}, lockAsync: async () => {}, OrientationLock: {} }));
jest.mock('expo-image-picker', () => ({
  VideoExportPreset: { Passthrough: 0 },
  UIImagePickerPreferredAssetRepresentationMode: { Current: 'current' },
  launchImageLibraryAsync: async (options: any) => {
    mockGallery.pickerOptions = options;
    if (mockGallery.pickerError) throw new Error('No space left on device');
    const assets = mockGallery.picks;
    assets.forEach((asset: any) => mockDisk.set(asset.uri, 100));
    return assets.length ? { canceled: false, assets } : { canceled: true, assets: null };
  },
}));
jest.mock('expo-media-library', () => {
  class Query {
    max = 0;
    from = 0;
    eq(field: string, value: string) { mockGallery.asked.push(`${field}=${value}`); return this; }
    orderBy(order: any) { mockGallery.asked.push(`${order.key} ${order.ascending ? 'up' : 'down'}`); return this; }
    limit(count: number) { this.max = count; return this; }
    offset(count: number) { this.from = count; return this; }
    async exeForMetadata() {
      if (mockGallery.broken) throw new Error('no gallery');
      return mockGallery.videos.slice(this.from, this.from + this.max);
    }
  }
  class Asset {
    id: string;
    constructor(id: string) { this.id = id; }
    async getUri() {
      const video = mockGallery.videos.find((one: any) => one.id === this.id);
      if (!video || video.gone) throw new Error('not found');
      return `file:///storage/emulated/0/Movies/${encodeURIComponent(video.filename)}`;
    }
  }
  return {
    Query,
    Asset,
    AssetField: { MEDIA_TYPE: 'mediaType', CREATION_TIME: 'creationTime', MODIFICATION_TIME: 'modificationTime' },
    MediaType: { VIDEO: 'video' },
    getPermissionsAsync: async (writeOnly: boolean, kinds: string[]) => {
      mockGallery.asked.push(`check ${writeOnly} ${kinds}`);
      return mockGallery.permission;
    },
    requestPermissionsAsync: async () => {
      mockGallery.asked.push('ask');
      mockGallery.permission = mockGallery.answer || mockGallery.permission;
      return mockGallery.permission;
    },
    presentPermissionsPicker: async (kinds: string[]) => {
      mockGallery.asked.push(`more ${kinds}`);
      mockGallery.more?.();
    },
    addListener: () => ({ remove: () => {} }),
  };
});

jest.setTimeout(120000); // a busy computer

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
  onPhone();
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
const playing = () => mockVideo?.source?.uri;
/** The player gets its video a moment after Up next changes. */
const nowPlaying = async () => {
  for (let i = 0; i < 40 && !playing(); i += 1) await settle(25);
  return playing();
};
const library = () => JSON.parse(mockStore.get('videoPlayerCustomPlaylist') || '[]');

const ALL = { granted: true, status: 'granted', canAskAgain: true, accessPrivileges: 'all' };
const SOME = { ...ALL, accessPrivileges: 'limited' };
const NOT_YET = { granted: false, status: 'undetermined', canAskAgain: true, accessPrivileges: 'none' };
const NEVER = { ...NOT_YET, status: 'denied', canAskAgain: false };

const clip = (number: number, filename: string, duration: number | null = 65_000) => ({
  id: `content://media/external/video/media/${number}`, filename, duration, mediaType: 'video',
});
const fileOf = (name: string) => `file:///storage/emulated/0/Movies/${encodeURIComponent(name)}`;
const SEA = clip(1, 'Sea #1 100%.mp4');
const RAIN = clip(2, 'বৃষ্টির গান.mkv', 3_725_000);
const TRAIN = clip(3, 'Train.webm', null);

let phone = 'android';
/** Every start of the app has its own Platform. */
const onPhone = () =>
  Object.defineProperty(require('react-native').Platform, 'OS', { configurable: true, get: () => phone });

const openList = async () => {
  await pressText('Add');
  await pressText('Choose from this phone');
};
/** A row of the list; undefined when it is not there. */
const row = (title: string) =>
  tree.root.findAll(
    (item: any) => item.props?.accessibilityRole === 'checkbox' && item.props.accessibilityLabel === title && item.props.onPress,
  )[0];
const tap = async (title: string) => {
  await act(async () => { row(title).props.onPress(); });
  await settle();
};
const label = (text: string) => (props: any) => props.accessibilityLabel === text;

beforeEach(() => {
  mockDisk.clear();
  mockStore.clear();
  mockOnline = true;
  mockRoot = 'file:///data/one/Documents/';
  Object.assign(mockServer, { progress: {}, asked: [], watches: [], search: [], playlists: [] });
  Object.assign(mockGallery, {
    videos: [SEA, RAIN, TRAIN], permission: ALL, answer: null, more: null, asked: [],
    picks: [], pickerOptions: null, pickerError: false, broken: false,
  });
  mockPip.pip = null;
  mockGiven.length = 0;
  mockPlayers.length = 0;
  mockSeeks.length = 0;
  mockToasts.length = 0;
  phone = 'android';
  jest.spyOn(console, 'warn').mockImplementation(() => {});
  jest.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(async () => {
  await closeApp();
  mockServer.app += 1;
  jest.restoreAllMocks();
});

it('adds the chosen videos in the order they were tapped, and plays them from where they are', async () => {
  await openApp();
  await openList();
  // Newest first, videos only, and only the right to read them.
  expect(mockGallery.asked).toEqual(['check false video', 'mediaType=video', 'modificationTime down']);
  expect(words()).toContain('1:05');
  expect(words()).toContain('1:02:05');

  await tap('Train');
  await tap('Sea #1 100%');
  await tap('বৃষ্টির গান');
  await tap('Sea #1 100%');
  await tap('Sea #1 100%');
  expect(words()).toContain('3 chosen');
  await pressText('Add 3 videos');

  const names = ['Train.webm', 'বৃষ্টির গান.mkv', 'Sea #1 100%.mp4'];
  expect(queue().map((item: any) => item.url)).toEqual(names.map(fileOf));
  expect(queue().map((item: any) => item.title)).toEqual(['Train', 'বৃষ্টির গান', 'Sea #1 100%']);
  expect(queue().every((item: any) => item.type === 'file' && item.playCount === 1 && item.thumbnail === item.url)).toBe(true);
  expect(library().map((item: any) => item.url)).toEqual(names.map(fileOf));
  expect(mockToasts).toEqual(['3 videos added to Up next']);
  // The list is closed, Up next is shown and the first one plays; nothing was copied.
  expect(row('Train')).toBeUndefined();
  expect(await nowPlaying()).toBe(fileOf('Train.webm'));
  expect(mockVideo.shouldPlay).toBe(true);
  expect(mockDisk.size).toBe(0);
});

it('still has them after a restart', async () => {
  await openApp();
  await openList();
  await pressText('Select all');
  await pressText('Add 3 videos');
  await closeApp();
  mockOnline = false;
  await openApp();
  expect(queue()).toHaveLength(3);
  expect(await nowPlaying()).toBe(fileOf(SEA.filename));
  await pressText('Library');
  expect(words()).toContain('Local · File');
});

it('does not add a video twice, and says which ones are there', async () => {
  await openApp();
  await openList();
  await tap('Sea #1 100%');
  await pressText('Add 1 video');
  expect(mockToasts).toEqual(['Video added to Up next']);
  await openList();
  expect(row('Sea #1 100%').props.disabled).toBe(true);
  expect(words()).toContain('In Up next');
  await pressText('Select all');
  await pressText('Add 2 videos');
  expect(queue().map((item: any) => [item.title, item.playCount])).toEqual([
    ['Sea #1 100%', 1], ['বৃষ্টির গান', 1], ['Train', 1],
  ]);

  // Out of Up next but still in the Library: it can be chosen, and the Library keeps one.
  await pressText('Clear');
  await openList();
  await tap('Train');
  await pressText('Add 1 video');
  expect(queue()).toHaveLength(1);
  expect(library()).toHaveLength(3);
});

it('finds videos by name, and "Select all" takes what the search shows', async () => {
  await openApp();
  await openList();
  await tap('Train');
  await pressText('Clear');
  const { TextInput } = require('react-native');
  const input = tree.root.findAllByType(TextInput).find((one: any) => one.props.placeholder === 'Search by name');
  await act(async () => { input.props.onChangeText(' SEA '); });
  expect(row('Train')).toBeUndefined();
  await pressText('Select all');
  await press(label('Clear search'));
  // What was chosen stays chosen when the search changes.
  await tap('Train');
  await pressText('Add 2 videos');
  expect(queue().map((item: any) => item.title)).toEqual(['Sea #1 100%', 'Train']);
});

it('lists thousands of videos, each once, and takes a hundred at a time', async () => {
  mockGallery.videos = Array.from({ length: 2350 }, (_, index) => clip(index, `Clip ${index}.mp4`));
  // One that arrived while the list was read: the next part starts with the last of the one before.
  mockGallery.videos.splice(100, 0, mockGallery.videos[99]);
  await openApp();
  await openList();
  const { FlatList } = require('react-native');
  const shown = () => tree.root.findAllByType(FlatList).flatMap((list: any) => list.props.data);
  expect(shown()).toHaveLength(2350);
  await pressText('Select all');
  expect(words()).toContain('100 chosen');
  expect(words()).toContain('You can add 100 videos at a time.');
  await pressText('Add 100 videos');
  expect(queue()).toHaveLength(100);
});

it('leaves out a video that was deleted meanwhile', async () => {
  await openApp();
  await openList();
  await pressText('Select all');
  mockGallery.videos = [SEA, { ...RAIN, gone: true }, TRAIN];
  await pressText('Add 3 videos');
  expect(queue().map((item: any) => item.title)).toEqual(['Sea #1 100%', 'Train']);
  expect(mockToasts).toEqual(['2 videos added to Up next']);

  await pressText('Clear');
  await openList();
  await tap('Train');
  mockGallery.videos = [SEA];
  await pressText('Add 1 video');
  // Nothing left to add: the list stays open, and is read again.
  expect(words()).toContain('These videos are no longer on this phone.');
  expect(row('Train')).toBeUndefined();
  expect(row('Sea #1 100%')).toBeTruthy();
  expect(queue()).toHaveLength(0);
});

it('asks for access once, and lets the person choose more when it is for some videos only', async () => {
  mockGallery.permission = NOT_YET;
  mockGallery.answer = SOME;
  mockGallery.videos = [SEA];
  mockGallery.more = () => { mockGallery.videos = [SEA, RAIN]; };
  await openApp();
  await openList();
  expect(mockGallery.asked.filter((what: string) => what === 'ask')).toHaveLength(1);
  await tap('Sea #1 100%');
  expect(words()).toContain('You let Connect see some videos only.');
  await pressText('Choose more');
  expect(mockGallery.asked).toContain('more video');
  expect(mockGallery.asked.filter((what: string) => what === 'ask')).toHaveLength(1);
  // What was chosen before stays chosen.
  await tap('বৃষ্টির গান');
  await pressText('Add 2 videos');
  expect(queue()).toHaveLength(2);
});

it('without access: the phone’s own picker, whose copies are kept and go with the video', async () => {
  mockGallery.permission = NEVER;
  mockGallery.picks = [
    { uri: 'file:///cache/ImagePicker/aa.mp4', fileName: 'Eid day.mp4' },
    { uri: 'file:///cache/ImagePicker/bb.mov', fileName: null },
  ];
  await openApp();
  await openList();
  expect(words()).toContain('Connect cannot see your videos');
  const openSettings = jest.spyOn(require('react-native').Linking, 'openSettings').mockResolvedValue(undefined as never);
  await pressText('Open settings');
  expect(openSettings).toHaveBeenCalledTimes(1);

  await pressText('Use the phone’s picker');
  expect(mockGallery.pickerOptions).toMatchObject({ mediaTypes: ['videos'], allowsMultipleSelection: true, selectionLimit: 100 });
  expect(queue().map((item: any) => item.title)).toEqual(['Eid day', 'Video 2']);
  const [first, second] = queue().map((item: any) => item.url);
  expect(first).toMatch(/^file:\/\/\/data\/one\/Documents\/player-videos\/\d+-0\.mp4$/);
  expect(second).toMatch(/-1\.mov$/);
  // Moved out of the cache, not copied.
  expect([...mockDisk.keys()].sort()).toEqual([first, second].sort());

  // An iPhone moves the app's folder with an update: they are found again.
  await closeApp();
  mockRoot = 'file:///data/two/Documents/';
  [first, second].forEach(url => { mockDisk.delete(url); mockDisk.set(url.replace('/one/', '/two/'), 100); });
  await openApp();
  expect(await nowPlaying()).toBe(first.replace('/one/', '/two/'));

  await pressText('Library');
  await press(label('Remove from library'));
  expect([...mockDisk.keys()]).toEqual([second.replace('/one/', '/two/')]);
  expect(library()).toHaveLength(1);
});

it('gives a readable title when Android’s picker only tells a number', async () => {
  mockGallery.permission = NEVER;
  mockGallery.picks = [
    { uri: 'file:///cache/ImagePicker/aa.mp4', fileName: '1000000041.mp4', duration: 65_400 },
    { uri: 'file:///cache/ImagePicker/bb.mp4', fileName: '1000000042', duration: null },
    { uri: 'file:///cache/ImagePicker/cc.mp4', fileName: '2026 trip.mp4', duration: 5_000 },
  ];
  await openApp();
  await openList();
  await pressText('Use the phone’s picker');
  expect(queue().map((item: any) => item.title)).toEqual(['Video 1 · 1:05', 'Video 2', '2026 trip']);
});

it('says so when the phone’s picker has no room, or when nothing was chosen in it', async () => {
  mockGallery.permission = NEVER;
  await openApp();
  await openList();
  await pressText('Use the phone’s picker');
  expect(queue()).toHaveLength(0);
  mockGallery.pickerError = true;
  await pressText('Use the phone’s picker');
  expect(words()).toContain('Is there enough free space on this phone?');
  expect(queue()).toHaveLength(0);
});

it('offers another try when the phone does not list its videos', async () => {
  mockGallery.broken = true;
  await openApp();
  await openList();
  expect(words()).toContain('Could not list your videos');
  mockGallery.broken = false;
  await pressText('Try again');
  await tap('Train');
  await pressText('Add 1 video');
  expect(queue()).toHaveLength(1);
});

it('on an iPhone a video plays by its place in the photo library', async () => {
  phone = 'ios';
  mockGallery.videos = [{ ...SEA, id: 'ph://AB-1/L0/001', filename: 'IMG_0001.MOV' }];
  await openApp();
  await openList();
  expect(mockGallery.asked).toContain('creationTime down');
  await tap('IMG_0001');
  await pressText('Add 1 video');
  expect(queue()[0]).toMatchObject({ url: 'ph://AB-1/L0/001', title: 'IMG_0001', thumbnail: 'ph://AB-1/L0/001' });
  expect(await nowPlaying()).toBe('ph://AB-1/L0/001');
});

it('gives one video the title that was typed, and a saved playlist says what is only here', async () => {
  await openApp();
  await pressText('Add');
  const { TextInput } = require('react-native');
  const title = tree.root.findAllByType(TextInput).find((one: any) => one.props.placeholder === 'Give it a name');
  await act(async () => { title.props.onChangeText('My trip'); });
  await pressText('Choose from this phone');
  await tap('Sea #1 100%');
  await pressText('Add 1 video');
  expect(queue()[0].title).toBe('My trip');

  await pressText('Playlists');
  const name = tree.root.findAllByType(TextInput).find((one: any) => /name/i.test(one.props.placeholder || ''));
  await act(async () => { name.props.onChangeText('Road'); });
  await pressText('Save');
  expect(alert).toHaveBeenCalledWith('Playlist saved', expect.stringContaining('1 video is on this phone only'));
});

it('never reads a video as a picture', () => {
  const { isVideo, thumbnailOnPhone } = jest.requireActual('../src/lib/mediaThumbnails');
  for (const url of [fileOf(SEA.filename), fileOf(RAIN.filename), 'file:///a.3gp', 'file:///a.AVI', 'ph://AB/L0/001', 'content://media/1']) {
    expect([url, isVideo(url), thumbnailOnPhone(url)]).toEqual([url, true, null]);
  }
  expect(thumbnailOnPhone('file:///doc/cover.jpg')).toBe('file:///doc/cover.jpg');
});
