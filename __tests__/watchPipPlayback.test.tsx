// The pop-out plays the Media Player's list while its screen is closed, which
// is most of the time music plays. A song that cannot be played must not stop
// the music there; and what the pop-out says about its song must be what the
// Media Player's screen knows it by. The real pop-out runs here; the video
// player and the pop-out's state are faked.
import React from 'react';
import renderer, { act } from 'react-test-renderer';

let mockVideo: any = null; // what the video player was given
let mockOtherSource = false; // the same song has another source to play from
let mockRepeat = false;
const mockNavigate = jest.fn();
const mockPip: any = { pip: null, updatePip: null, closePip: null };

jest.mock('../src/lib/avCompat', () => {
  const React = require('react');
  return {
    Audio: {},
    ResizeMode: { CONTAIN: 'contain' },
    supportsNativeVideoBackgroundPlayback: true,
    Video: React.forwardRef((props: any, ref: any) => {
      React.useImperativeHandle(ref, () => ({
        playAsync: async () => {}, pauseAsync: async () => {}, setPositionAsync: async () => {},
        setIsMutedAsync: async () => {},
        getStatusAsync: async () => ({ isLoaded: true, isPlaying: true, positionMillis: 0, durationMillis: 200000 }),
      }));
      mockVideo = props;
      return null;
    }),
  };
});
jest.mock('../src/contexts/WatchPipContext', () => ({ useWatchPipOptional: () => mockPip }));
jest.mock('../src/lib/navigationService', () => ({ navigate: (...args: any[]) => mockNavigate(...args) }));
jest.mock('../src/theme/watchTokens', () => ({
  useWatchTokens: () => new Proxy({}, { get: (_t, key) => (key === 'chromeElevation' ? {} : key === 'isDarkMode' ? false : '#112233') }),
}));
jest.mock('../src/lib/pipBackgroundPlayback', () => ({
  configurePipAudioMode: async () => {}, createPipBackgroundSound: async () => null,
  unloadPipBackgroundSound: async () => 0, isAppBackgrounded: () => false,
}));
jest.mock('../src/lib/playerPreload', () => ({
  useTrackPreload: () => {},
  usePlayableUri: (url?: string) => ({ uri: url, onPlaybackError: () => mockOtherSource }),
}));
jest.mock('../src/lib/ytStream', () => ({ isStreamEntry: () => false }));
jest.mock('../src/lib/musicWidget', () => ({ musicWidgetMoved: () => {}, useMusicWidgetPlayer: () => {} }));
jest.mock('../src/lib/playerMode', () => ({ usePlayerMode: () => 'video', setPlayerMode: () => {} }));
jest.mock('../src/lib/playerRepeat', () => ({ useRepeatPlaylist: () => mockRepeat, setRepeatPlaylist: () => {} }));
jest.mock('../src/lib/mediaCover', () => ({ useNowPlaying: () => undefined }));
jest.mock('../src/utils/videoPlayerLibrary', () => ({ clampPlayCount: (count: any) => Math.max(1, Number(count) || 1) }));
jest.mock('../src/components/PlayerModeViews', () => ({ PlayerArtwork: () => null }));
jest.mock('../src/components/Thumbnail', () => ({ Thumbnail: () => null }));
jest.mock('../src/components/SystemBarsModal', () => ({
  __esModule: true,
  default: ({ children }: any) => children,
  useRealSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
jest.mock('../src/components/tabBarLayout', () => ({ tabBarInset: () => 0 }));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
jest.mock('react-native-vector-icons/MaterialIcons', () => ({ __esModule: true, default: () => null }), { virtual: true });
jest.mock('@react-native-community/slider', () => ({ __esModule: true, default: () => null }));
jest.mock('expo-linear-gradient', () => ({ LinearGradient: ({ children }: any) => children }));

import WatchPipPlayer from '../src/components/watch/WatchPipPlayer';

// As the Media Player hands them over: `id` is the place in Up next, `videoId`
// the video in the Library.
const item = (n: number) => ({ id: `q${n}`, videoId: `v${n}`, url: `https://srv.test/${n}.mp3`, title: `Song ${n}`, thumbnail: '', playCount: 1 });
const LIST = [item(1), item(2), item(3)];

let tree: any;
const redraw = () => act(async () => { tree.update(<WatchPipPlayer />); });
const fails = async () => {
  await act(async () => { mockVideo.onPlaybackStatusUpdate({ isLoaded: false, hasError: true }); });
  await redraw();
};
const at = async (seconds: number) => {
  await act(async () => {
    mockVideo.onPlaybackStatusUpdate({ isLoaded: true, isPlaying: true, positionMillis: seconds * 1000, durationMillis: 200000 });
  });
  await redraw();
};
const pressIcon = async (name: string) => {
  const [button] = tree.root.findAll(
    (node: any) =>
      typeof node.props?.onPress === 'function' &&
      node.findAll((child: any) => child.props?.name === name).length > 0,
  );
  if (!button) throw new Error(`no "${name}" button`);
  await act(async () => { await button.props.onPress(); });
  await redraw();
};

beforeEach(async () => {
  mockOtherSource = false;
  mockRepeat = false;
  mockNavigate.mockClear();
  mockVideo = null;
  mockPip.pip = {
    source: 'library', watchId: null, libraryVideoId: 'q1', videoId: 'v1', videoUrl: LIST[0].url,
    title: 'Song 1', thumbnail: '', playing: true, currentTime: 0, playPass: 1, looping: false, playlist: LIST,
  };
  mockPip.updatePip = jest.fn((updates: any) => { if (mockPip.pip) mockPip.pip = { ...mockPip.pip, ...updates }; });
  mockPip.closePip = jest.fn(() => { mockPip.pip = null; });
  await act(async () => { tree = renderer.create(<WatchPipPlayer />); });
});
afterEach(async () => { await act(async () => { tree.unmount(); }); });

it('loads a song that failed once more, then plays the next one', async () => {
  expect(mockVideo.source).toEqual({ uri: LIST[0].url });
  const reloads = mockVideo.reloadKey;
  await fails();
  expect(mockVideo.reloadKey).toBe(reloads + 1);
  expect(mockPip.pip.videoUrl).toBe(LIST[0].url);
  await fails();
  expect(mockPip.pip).toMatchObject({ videoUrl: LIST[1].url, title: 'Song 2', playing: true, currentTime: 0 });
  expect(mockVideo.source).toEqual({ uri: LIST[1].url });
});

it('tries its other source first', async () => {
  mockOtherSource = true;
  const reloads = mockVideo.reloadKey;
  await fails();
  await fails();
  expect(mockVideo.reloadKey).toBe(reloads);
  expect(mockPip.pip.videoUrl).toBe(LIST[0].url);
});

it('stops at the end of the list when the last songs cannot be played', async () => {
  await fails();
  await fails();
  await at(5);
  await pressIcon('skip-next');
  expect(mockPip.pip.videoUrl).toBe(LIST[2].url);
  await fails();
  await fails();
  expect(mockPip.pip.videoUrl).toBe(LIST[2].url);
  expect(mockPip.pip.playing).toBe(false);
});

it('does not go round and round when nothing can be played', async () => {
  mockRepeat = true;
  await redraw();
  for (let i = 0; i < 12 && mockPip.pip.playing; i += 1) await fails();
  expect(mockPip.pip.playing).toBe(false);
  // Every song got its turn, once.
  const tried = mockPip.updatePip.mock.calls.map(([updates]: any) => updates.videoUrl).filter(Boolean);
  expect(tried).toEqual([LIST[1].url, LIST[2].url]);
});

it('passes over a song that failed until it plays again', async () => {
  mockRepeat = true;
  await redraw();
  // 1 fails, 2 plays, 3 fails: back to 2, not to 1.
  await fails();
  await fails();
  expect(mockPip.pip.videoUrl).toBe(LIST[1].url);
  await at(5);
  await pressIcon('skip-next');
  expect(mockPip.pip.videoUrl).toBe(LIST[2].url);
  await fails();
  await fails();
  expect(mockPip.pip.videoUrl).toBe(LIST[1].url);
});

it('names its song the way the Media Player knows it, also after it moved on', async () => {
  await pressIcon('skip-next');
  expect(mockPip.pip).toMatchObject({ libraryVideoId: 'q2', videoId: 'v2', videoUrl: LIST[1].url, source: 'library' });
  await pressIcon('skip-previous');
  expect(mockPip.pip).toMatchObject({ libraryVideoId: 'q1', videoId: 'v1' });
  // The song ends: the next one.
  await act(async () => {
    mockVideo.onPlaybackStatusUpdate({ isLoaded: true, isPlaying: false, positionMillis: 200000, durationMillis: 200000, didJustFinish: true });
  });
  expect(mockPip.pip).toMatchObject({ libraryVideoId: 'q2', videoId: 'v2' });
});

it('a list of Watches keeps the ids of the Watches', async () => {
  const watches = [1, 2].map(n => ({ id: `w${n}`, url: `https://srv.test/w${n}.mp4`, title: `Watch ${n}` }));
  mockPip.pip = { ...mockPip.pip, source: 'watch', watchId: 'w1', libraryVideoId: null, videoId: 'w1', videoUrl: watches[0].url, playlist: watches };
  await redraw();
  await pressIcon('skip-next');
  expect(mockPip.pip).toMatchObject({ watchId: 'w2', libraryVideoId: 'w2', videoId: 'w2', source: 'watch' });
});

it('"open" tells the Media Player which song of Up next it is, and where', async () => {
  await at(48);
  await pressIcon('fullscreen');
  expect(mockPip.closePip).toHaveBeenCalled();
  expect(mockNavigate).toHaveBeenCalledWith('Menu', {
    screen: 'MediaPlayer',
    params: { videoId: 'v1', queueId: 'q1', resumeAt: 48, autoplay: true, playUrl: LIST[0].url, playTitle: 'Song 1' },
  });
});
