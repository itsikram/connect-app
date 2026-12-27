// Less internet on an iPhone while it is on mobile data: when it applies, the
// size of pictures, what the Videos list and the headers ask for.
import React from 'react';
import { AppState, Dimensions, PixelRatio, Platform } from 'react-native';
import renderer, { act } from 'react-test-renderer';

// The Videos screen takes long to load on a slow computer.
jest.setTimeout(60000);

const mockStorage = new Map<string, string>();
jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: {
    getItem: async (key: string) => mockStorage.get(key) ?? null,
    setItem: async (key: string, value: string) => { mockStorage.set(key, value); },
  },
}));
let mockNetListener: ((net: any) => void) | null = null;
jest.mock('@react-native-community/netinfo', () => ({
  __esModule: true,
  default: { addEventListener: (listener: any) => { mockNetListener = listener; return () => {}; } },
}));
let mockNative: any = null;
jest.mock('expo-modules-core', () => ({ requireOptionalNativeModule: () => mockNative }));

const mockGet = jest.fn(async (_url: string) => ({ data: { connectPlusActive: true } }));
jest.mock('../src/lib/api', () => ({
  __esModule: true,
  default: { get: (url: string) => mockGet(url), post: async () => ({ status: 200, data: {} }) },
  profileAPI: {},
}));

// Every player there is, with the video it loads.
const mockPlayers: any[] = [];
jest.mock('../src/lib/avCompat', () => {
  const React = require('react');
  return {
    ResizeMode: { CONTAIN: 'contain' },
    Video: (props: any) => {
      const mine = React.useRef(props);
      mine.current = props;
      React.useEffect(() => {
        mockPlayers.push(mine);
        return () => { mockPlayers.splice(mockPlayers.indexOf(mine), 1); };
      }, []);
      return null;
    },
  };
});
jest.mock('@react-navigation/native', () => {
  const React = require('react');
  return {
    useNavigation: () => ({ navigate: () => {} }),
    useFocusEffect: (effect: any) => React.useEffect(effect, [effect]),
  };
});
jest.mock('react-redux', () => ({
  useDispatch: () => () => {},
  useSelector: (pick: any) => pick({ profile: { _id: 'me' } }),
}));
jest.mock('react-native-vector-icons/Ionicons', () => 'Icon', { virtual: true });
jest.mock('react-native-vector-icons/MaterialIcons', () => 'Icon', { virtual: true });
jest.mock('../src/lib/mediaCover', () => ({ useNowPlaying: () => undefined }));
jest.mock('../src/lib/saveWatchVideo', () => ({
  isWatchDownloadActive: () => false,
  subscribeWatchDownloads: () => () => {},
  saveWatchVideoFromUrl: async () => ({}),
}));
jest.mock('../src/theme/watchTokens', () => ({
  useWatchTokens: () => ({}),
  fitWatchContainSize: () => ({ width: 390, height: 600 }),
}));
jest.mock('../src/contexts/ToastContext', () => ({ useToast: () => ({}) }));
jest.mock('../src/contexts/WatchPipContext', () => ({ useWatchPip: () => ({ pip: null, isPipActive: false }) }));
jest.mock('../src/components/report/useReport', () => ({ useReport: () => ({ open: () => {}, sheet: null }) }));
jest.mock('../src/components/post/PostFeedControls', () => ({
  FeedMenuSheet: () => null,
  FeedSheets: () => null,
  usePostFeed: () => ({ busy: false, state: null }),
}));
jest.mock('../src/components/glass', () => ({ useGlassHeaderInset: () => 0 }));
for (const name of ['SystemBarsModal', 'KeyboardSafeView', 'VoiceTextInput', 'UserPP', 'skeleton/WatchSkeleton']) {
  jest.doMock(`../src/components/${name}`, () => ({ __esModule: true, default: () => null }));
}
jest.mock('../src/components/post/ReactIcons', () => ({ ReactIcon: () => null, LikeReactIcon: () => null }));
jest.mock('../src/store', () => ({}));

const saver = require('../src/lib/dataSaver') as typeof import('../src/lib/dataSaver');
const images = require('../src/lib/imageUrl') as typeof import('../src/lib/imageUrl');
const { VideoItem } = require('../src/screens/Videos');
const { resetWatchViews } = require('../src/utils/watchSeen');
const { useConnectPlus, resetConnectPlus } = require('../src/hooks/useConnectPlus');

const WIFI = { type: 'wifi', details: { isConnectionExpensive: false } };
const DATA = { type: 'cellular', details: { isConnectionExpensive: true } };
const on = (net: any) => act(async () => { mockNetListener!(net); });
const settle = () => act(async () => { for (let i = 0; i < 5; i += 1) await Promise.resolve(); });
let photo = 0;
const newPhoto = () => `https://onlinestorefrontsigns.com/api/media/drive1/1hlCFdk2YVqIOECXK${(photo += 1)}/photo.jpg`;
const widthOf = (url: string) => Number(/[?&]w=(\d+)/.exec(url)?.[1] || 0);

const os = Platform.OS;
beforeEach(() => {
  mockStorage.clear();
  mockNative = null;
  mockNetListener = null;
  mockGet.mockClear();
  resetConnectPlus();
  saver.resetDataSaver();
  (Platform as any).OS = 'ios';
  jest.spyOn(PixelRatio, 'get').mockReturnValue(3);
  jest.spyOn(Dimensions, 'get').mockReturnValue({ width: 375, height: 800, scale: 3, fontScale: 1 });
});
afterEach(() => {
  resetWatchViews();
  (Platform as any).OS = os;
  jest.restoreAllMocks();
  jest.useRealTimers();
});

it('saves on mobile data and not on Wi-Fi', async () => {
  saver.startDataSaver();
  await on(WIFI);
  expect(saver.isSavingData()).toBe(false);
  await on(DATA);
  expect(saver.isSavingData()).toBe(true);
  await on(WIFI);
  expect(saver.isSavingData()).toBe(false);
});

it('also saves on a hotspot and in Low Data Mode, which our own iPhone part knows', async () => {
  let tell: any;
  mockNative = {
    addListener: (_name: string, listener: any) => { tell = listener; },
    getState: () => ({ expensive: true, constrained: false }),
  };
  saver.startDataSaver();
  expect(mockNetListener).toBeNull();
  expect(saver.isSavingData()).toBe(true);
  tell({ expensive: false, constrained: false });
  expect(saver.isSavingData()).toBe(false);
  tell({ expensive: false, constrained: true });
  expect(saver.isSavingData()).toBe(true);
});

it('does what the person chose, also after the app was closed', async () => {
  saver.startDataSaver();
  await on(DATA);
  saver.setDataSaverMode('off');
  expect(saver.isSavingData()).toBe(false);
  saver.setDataSaverMode('always');
  await on(WIFI);
  expect(saver.isSavingData()).toBe(true);

  saver.resetDataSaver();
  saver.startDataSaver();
  await settle();
  await on(WIFI);
  expect(saver.isSavingData()).toBe(true);
});

it('changes nothing on Android', () => {
  (Platform as any).OS = 'android';
  saver.startDataSaver();
  expect(mockNetListener).toBeNull();
  saver.setDataSaverMode('always');
  expect(saver.isSavingData()).toBe(false);
});

it('asks for smaller pictures, and leaves small ones alone', async () => {
  saver.startDataSaver();
  await on(WIFI);
  expect(widthOf(images.screenImage(newPhoto()))).toBe(960);
  const original = newPhoto();
  expect(images.viewerImage(original)).toBe(original);

  await on(DATA);
  expect(widthOf(images.screenImage(newPhoto()))).toBe(640);
  expect(widthOf(images.sizedImage(newPhoto(), 320))).toBe(384);
  expect(widthOf(images.sizedImage(newPhoto(), 72))).toBe(192);
  expect(widthOf(images.viewerImage(newPhoto()))).toBe(1280);
  expect(images.viewerImage('file:///photo.jpg')).toBe('file:///photo.jpg');
});

it('never downloads a picture again because the connection changed', async () => {
  saver.startDataSaver();
  await on(WIFI);
  const seenOnWifi = newPhoto();
  images.screenImage(seenOnWifi);
  await on(DATA);
  expect(widthOf(images.screenImage(seenOnWifi))).toBe(960);
  // Wanted at another size: the copy that is here already will do
  expect(widthOf(images.sizedImage(seenOnWifi, 320))).toBe(960);

  const seenOnData = newPhoto();
  images.screenImage(seenOnData);
  await on(WIFI);
  expect(widthOf(images.screenImage(seenOnData))).toBe(640);
});

const clip = (index: number) => ({
  _id: `v${index}`,
  videoUrl: `https://x.com/clip-${index}.mp4`,
  thumbnail: `https://x.com/clip-${index}.jpg`,
  author: { _id: 'friend' },
});
/** What the list keeps mounted: the video on screen, one above and one below. */
const list = (active: number) => (
  <>
    {[0, 1, 2].map(index => (
      <VideoItem key={index} post={clip(index)} isActive={index === active} containerHeight={700} />
    ))}
  </>
);
const loading = () => mockPlayers.map(player => player.current.source.uri).sort();

it('loads the videos above and below only on Wi-Fi', async () => {
  saver.startDataSaver();
  await on(WIFI);
  let tree!: renderer.ReactTestRenderer;
  await act(async () => { tree = renderer.create(list(1)); });
  expect(loading()).toEqual([0, 1, 2].map(index => clip(index).videoUrl));
  expect(mockPlayers[0].current.forwardBufferSeconds).toBeUndefined();
  await act(async () => tree.unmount());

  await on(DATA);
  await act(async () => { tree = renderer.create(list(1)); });
  expect(loading()).toEqual([clip(1).videoUrl]);
  expect(mockPlayers[0].current.forwardBufferSeconds).toBe(saver.SAVING_BUFFER_SECONDS);
  expect(mockPlayers[0].current.shouldPlay).toBe(true);

  // Swiped on: the next one starts, and the one before keeps what it loaded
  await act(async () => tree.update(list(2)));
  expect(loading()).toEqual([clip(1).videoUrl, clip(2).videoUrl]);
  await act(async () => tree.unmount());
});

it('stops a video that nobody touches after three rounds, on mobile data only', async () => {
  saver.startDataSaver();
  const round = (player: any) => act(async () => {
    for (const at of [0, 2, 5, 8, 9.8]) {
      player.current.onPlaybackStatusUpdate({ isPlaying: true, positionMillis: at * 1000, durationMillis: 10000 });
    }
  });
  let tree!: renderer.ReactTestRenderer;
  for (const [net, playing] of [[WIFI, true], [DATA, false]] as const) {
    await on(net);
    await act(async () => { tree = renderer.create(list(1)); });
    const player = mockPlayers.find(p => p.current.source.uri === clip(1).videoUrl);
    for (let i = 0; i < 3; i += 1) await round(player);
    expect(player.current.shouldPlay).toBe(true);
    await round(player);
    expect(player.current.shouldPlay).toBe(playing);
    await act(async () => tree.unmount());
  }
});

it('asks for Connect Plus once for all headers, less often on mobile data, never in the background', async () => {
  jest.useFakeTimers();
  saver.startDataSaver();
  await on(WIFI);
  const answers: boolean[] = [];
  const Header = ({ index }: { index: number }) => {
    answers[index] = useConnectPlus('me');
    return null;
  };
  let tree!: renderer.ReactTestRenderer;
  await act(async () => {
    tree = renderer.create(<>{[0, 1, 2, 3, 4].map(index => <Header key={index} index={index} />)}</>);
  });
  await settle();
  expect(answers).toEqual([true, true, true, true, true]);
  expect(mockGet).toHaveBeenCalledTimes(1);

  const minutes = async (count: number) => {
    for (let i = 0; i < count; i += 1) await act(async () => { jest.advanceTimersByTime(60000); });
  };
  mockGet.mockClear();
  await minutes(10);
  expect(mockGet).toHaveBeenCalledTimes(10);

  await on(DATA);
  mockGet.mockClear();
  await minutes(20);
  expect(mockGet).toHaveBeenCalledTimes(2);

  mockGet.mockClear();
  const state = AppState.currentState;
  (AppState as any).currentState = 'background';
  await minutes(60);
  expect(mockGet).not.toHaveBeenCalled();
  (AppState as any).currentState = state;
  await act(async () => tree.unmount());
});
