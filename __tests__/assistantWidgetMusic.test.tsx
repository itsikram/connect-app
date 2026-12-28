// The Music widget and the app's players (src/lib/musicWidget.ts): what the
// widget is told (the player's list as it is, 200 tracks at most, without the
// address of a track the phone cannot play by itself), who takes its buttons,
// and how the app's player goes on from where the widget's own small player
// got (Android).
import React from 'react';
import renderer, { act } from 'react-test-renderer';
import { DeviceEventEmitter, NativeModules, Platform } from 'react-native';

jest.mock('@react-native-async-storage/async-storage', () => require('../__mocks__/accountSession').asyncStorageMock);

jest.setTimeout(30000);
const initialOS = Platform.OS;
let clock = 1_000_000;

const load = (os: 'android' | 'ios' = 'android') => {
  jest.resetModules();
  jest.doMock('react', () => React);
  jest.doMock('react-native', () => ({ DeviceEventEmitter, NativeModules, Platform }));
  // The cover is the track's own picture here; drawing covers is mediaCover's business.
  jest.doMock('../src/lib/mediaCover', () => ({ artworkFor: (thumbnail = '') => thumbnail || undefined }));
  // The video library itself is real; what it loads over the network is not needed.
  jest.doMock('../src/lib/api', () => ({ __esModule: true, default: {} }));
  jest.doMock('../src/lib/config', () => ({ __esModule: true, default: {} }));
  jest.doMock('../src/lib/downloads', () => ({ listDownloads: async () => [], currentDownloadUri: (uri: string) => uri }));
  jest.doMock('../src/lib/mediaThumbnails', () => ({ saveThumbnails: () => {} }));
  jest.doMock('../src/lib/saveWatchVideo', () => ({ getWatchSavedMetaMap: async () => ({}), parseWatchIdFromFileName: () => '' }));
  const order: string[] = [];
  let progress: string | null = null;
  const listeners = new Set<(event?: unknown) => void>();
  const native = {
    takeLaunch: jest.fn(async () => null),
    setMusic: jest.fn(),
    stopMusic: jest.fn(() => {
      order.push('stop');
    }),
    takeMusic: jest.fn(async (): Promise<string | null> => {
      order.push('take');
      const given = progress;
      progress = null;
      return given;
    }),
    addListener: (_event: string, listener: (event?: unknown) => void) => {
      listeners.add(listener);
      return { remove: () => listeners.delete(listener) };
    },
  };
  jest.doMock('expo-modules-core', () => ({
    requireOptionalNativeModule: () => (os === 'ios' ? native : null),
  }));
  (Platform as any).OS = os;
  NativeModules.AssistantWidget = os === 'android' ? native : undefined;
  const { phoneStorage } = require('../__mocks__/accountSession');
  phoneStorage.clear();
  return {
    music: require('../src/lib/musicWidget') as typeof import('../src/lib/musicWidget'),
    library: require('../src/utils/videoPlayerLibrary') as typeof import('../src/utils/videoPlayerLibrary'),
    native,
    order,
    phoneStorage: phoneStorage as Map<string, string>,
    /** The widget's own small player got this far while the app was away. */
    leave: (own: object | string) => {
      progress = typeof own === 'string' ? own : JSON.stringify(own);
    },
    /** A button of the widget. */
    press: (command: string) => {
      if (os === 'android') DeviceEventEmitter.emit('AssistantWidgetMusic', { command });
      else listeners.forEach(listener => listener({ command }));
    },
    /** Everything the widget was told, in order. */
    told: () => native.setMusic.mock.calls.map(([json]) => (json ? JSON.parse(json) : json)),
  };
};

beforeEach(() => {
  clock = 1_000_000;
  jest.spyOn(Date, 'now').mockImplementation(() => clock);
});
afterAll(() => {
  (Platform as any).OS = initialOS;
  delete NativeModules.AssistantWidget;
});

const song = (n: number) => ({
  queueId: `q${n}`,
  url: `https://cdn.example/${n}.mp3`,
  title: `Song ${n}`,
  thumbnail: `https://cdn.example/${n}.jpg`,
});
const songs = (count: number) => Array.from({ length: count }, (_, n) => song(n));
const item = (n: number) => ({ id: `q${n}`, url: `https://cdn.example/${n}.mp3`, title: `Song ${n}`, cover: `https://cdn.example/${n}.jpg` });

/** A player of the app, as the Media Player and the pop-out give themselves to the widget. */
const makePlayer = (tracks = songs(3)) => {
  const player = {
    tracks,
    index: 0,
    position: 0,
    playing: true,
    pressed: [] as string[],
    now: () => ({ tracks: player.tracks, index: player.index, position: player.position, playing: player.playing }),
    toggle: () => {
      player.pressed.push('toggle');
    },
    next: () => {
      player.pressed.push('next');
    },
    prev: () => {
      player.pressed.push('prev');
    },
  };
  return player;
};

describe('what the widget is told', () => {
  const mixed = [
    { queueId: 'q1', url: 'https://cdn.example/a.mp3', title: ' One ', thumbnail: 'https://cdn.example/a.jpg' },
    { queueId: 'q2', url: 'https://www.youtube.com/watch?v=abcdefghijk', title: 'A YouTube page', thumbnail: 'https://i.ytimg.com/vi/abcdefghijk/hqdefault.jpg' },
    { queueId: 'q3', url: 'file:///storage/music/b.mp3', title: 'Two', thumbnail: 'file:///storage/covers/b.jpg' },
    { queueId: 'q4', url: 'https://youtu.be/abcdefghijk', title: 'A short YouTube link' },
    { queueId: 'q5', url: 'content://media/external/audio/1', title: "Another app's file" },
    { queueId: 'q6', url: 'https://m.youtube.com/shorts/abcdefghijk', title: 'A YouTube short' },
    { queueId: 'q7', url: '', title: 'Nothing' },
    { queueId: 'q8', url: 'javascript:alert(1)', title: 'Not media' },
    { id: 'w9', url: 'http://server.example/c.mp4', title: 'Three', thumbnail: 'data:image/png;base64,AAAA' },
  ];

  it('is the list as it is: a track the phone cannot play by itself stays, without its address', () => {
    const { musicWidgetJson } = load().music;
    expect(JSON.parse(musicWidgetJson({ tracks: mixed, index: 2, position: 12.34, playing: true }, true))).toEqual({
      items: [
        { id: 'q1', url: 'https://cdn.example/a.mp3', title: 'One', cover: 'https://cdn.example/a.jpg' },
        { id: 'q2', url: '', title: 'A YouTube page', cover: 'https://i.ytimg.com/vi/abcdefghijk/hqdefault.jpg' },
        { id: 'q3', url: 'file:///storage/music/b.mp3', title: 'Two', cover: 'file:///storage/covers/b.jpg' },
        { id: 'q4', url: '', title: 'A short YouTube link', cover: null },
        { id: 'q5', url: '', title: "Another app's file", cover: null },
        { id: 'q6', url: '', title: 'A YouTube short', cover: null },
        { id: 'q7', url: '', title: 'Nothing', cover: null },
        { id: 'q8', url: '', title: 'Not media', cover: null },
        // A cover that is neither a file nor on the web is left out.
        { id: 'w9', url: 'http://server.example/c.mp4', title: 'Three', cover: null },
      ],
      index: 2,
      position: 12.3,
      playing: true,
      alive: true,
    });
  });

  it('knows what the phone can play alone: files and media addresses, no YouTube pages', () => {
    const { isWidgetPlayable } = load().music;
    expect(mixed.filter(track => isWidgetPlayable(track.url)).map(track => track.queueId || track.id)).toEqual(['q1', 'q3', 'w9']);
    for (const url of ['https://youtube.com/watch?v=abcdefghijk', 'HTTPS://WWW.YOUTUBE.COM/watch?v=a', 'https://music.youtube.com/watch?v=a', 'https://www.youtube-nocookie.com/embed/a', 'ftp://server/a.mp3', '/storage/a.mp3', null, undefined, 7]) {
      expect([url, isWidgetPlayable(url)]).toEqual([url, false]);
    }
    // A name that only looks like YouTube's is another site.
    expect(isWidgetPlayable('https://notyoutube.com/a.mp3')).toBe(true);
  });

  it('shows the track the app really plays, also one the phone could not play alone', () => {
    const { musicWidgetJson } = load().music;
    const told = JSON.parse(musicWidgetJson({ tracks: mixed, index: 1, position: 50, playing: true }, true));
    expect(told).toMatchObject({ index: 1, position: 50, playing: true, alive: true });
    expect(told.items[told.index]).toMatchObject({ id: 'q2', title: 'A YouTube page', url: '' });
    // A list with nothing the phone can play is still the list.
    expect(JSON.parse(musicWidgetJson({ tracks: [mixed[1], mixed[4]], index: 1, position: 3, playing: false }, false))).toMatchObject({
      items: [{ id: 'q2', url: '' }, { id: 'q5', url: '' }],
      index: 1,
      position: 3,
      playing: false,
      alive: false,
    });
  });

  it('is empty only for an empty list', () => {
    const { musicWidgetJson } = load().music;
    expect(musicWidgetJson({ tracks: [], index: 0, position: 0, playing: false }, true)).toBe('');
    expect(musicWidgetJson({ tracks: [], index: 4, position: 9, playing: true }, false)).toBe('');
  });

  it('is 200 tracks at most, with the one that plays among them', () => {
    const { musicWidgetJson } = load().music;
    const tracks = songs(450);
    const now = (index: number) => JSON.parse(musicWidgetJson({ tracks, index, position: 1, playing: true }, false));
    const start = now(10);
    expect(start.items).toHaveLength(200);
    expect(start.items[0]).toEqual(item(0));
    expect(start.index).toBe(10);
    for (const index of [199, 200, 317, 449]) {
      const told = now(index);
      expect(told.items).toHaveLength(200);
      expect(told.items[told.index]).toEqual(item(index));
    }
    expect(now(449).items[199]).toEqual(item(449));
    // In a long list with tracks the phone cannot play, places still fit.
    const some = tracks.map((track, n) => (n % 3 ? track : { ...track, url: 'https://youtu.be/abcdefghijk' }));
    const told = JSON.parse(musicWidgetJson({ tracks: some, index: 300, position: 1, playing: true }, true));
    expect(told.items).toHaveLength(200);
    expect(told.items[told.index]).toEqual({ ...item(300), url: '' });
    expect(told.items[told.index + 1]).toEqual(item(301));
  });

  it('never has a place outside the list, before the start of a track, or one that is not a number', () => {
    const { musicWidgetJson } = load().music;
    const tracks = songs(3);
    const told = (index: number, position: number) => {
      const { index: place, position: at } = JSON.parse(musicWidgetJson({ tracks, index, position, playing: false }, false));
      return [place, at];
    };
    expect([told(0, -4), told(1, NaN), told(2, Infinity), told(1, 7.26)]).toEqual([[0, 0], [1, 0], [2, 0], [1, 7.3]]);
    expect([told(-1, 5), told(3, 5), told(NaN, 5)]).toEqual([[0, 5], [2, 5], [0, 5]]);
  });
});

describe('the players of the app', () => {
  it('take the buttons while open; the one that opened last has them', () => {
    const app = load();
    const first = makePlayer();
    const second = makePlayer(songs(2));
    app.press('next'); // nobody is open: nothing happens
    const closeFirst = app.music.registerMusicPlayer(first);
    // Two songs at once would be noise.
    expect(app.native.stopMusic).toHaveBeenCalledTimes(1);
    expect(app.told()).toEqual([{ items: [item(0), item(1), item(2)], index: 0, position: 0, playing: true, alive: true }]);

    app.press('toggle');
    const closeSecond = app.music.registerMusicPlayer(second);
    app.press('next');
    app.press('rewind'); // not a button of the widget
    expect([first.pressed, second.pressed]).toEqual([['toggle'], ['next']]);
    expect(app.told().pop()).toMatchObject({ items: [item(0), item(1)], alive: true });

    closeSecond();
    app.press('prev');
    expect(first.pressed).toEqual(['toggle', 'prev']);
    expect(app.told().pop()).toMatchObject({ items: [item(0), item(1), item(2)], alive: true });

    // The last one closes: where it stopped, and nobody takes the buttons.
    first.index = 2;
    first.position = 41.26;
    closeFirst();
    expect(app.told().pop()).toEqual({ items: [item(0), item(1), item(2)], index: 2, position: 41.3, playing: true, alive: false });
    app.press('toggle');
    expect(first.pressed).toEqual(['toggle', 'prev']);
  });

  it('tell every new track and every play or pause, but where a track is only a few times a minute', () => {
    const app = load();
    const player = makePlayer();
    app.music.registerMusicPlayer(player);
    expect(app.native.setMusic).toHaveBeenCalledTimes(1);

    // The player reports its place several times a second.
    for (let second = 1; second <= 14; second += 1) {
      clock += 1000;
      player.position = second;
      app.music.musicWidgetMoved();
    }
    expect(app.native.setMusic).toHaveBeenCalledTimes(1);
    clock += 1000;
    player.position = 15;
    app.music.musicWidgetMoved();
    expect(app.told().pop()).toMatchObject({ index: 0, position: 15, playing: true });
    expect(app.native.setMusic).toHaveBeenCalledTimes(2);

    // A change is told at once.
    clock += 1000;
    player.playing = false;
    app.music.musicWidgetChanged();
    expect(app.told().pop()).toMatchObject({ position: 15, playing: false });
    player.index = 1;
    player.position = 0;
    app.music.musicWidgetChanged();
    expect(app.told().pop()).toMatchObject({ index: 1, position: 0 });
    // The same again is not sent twice.
    app.music.musicWidgetChanged();
    expect(app.native.setMusic).toHaveBeenCalledTimes(4);
  });

  it('give nothing to the widget once nobody is signed in', () => {
    const app = load();
    const player = makePlayer();
    const close = app.music.registerMusicPlayer(player);
    app.music.setMusicWidgetSignedIn(false);
    expect(app.told().pop()).toBe('');
    player.index = 1;
    app.music.musicWidgetChanged();
    close();
    expect(app.told().pop()).toBe('');

    // Signed in again with a player open: the widget has it back.
    app.music.registerMusicPlayer(player);
    app.music.setMusicWidgetSignedIn(true);
    expect(app.told().pop()).toMatchObject({ index: 1, alive: true });
  });

  it('work the same on an iPhone, which has no small player to stop', () => {
    const app = load('ios');
    const player = makePlayer();
    const close = app.music.registerMusicPlayer(player);
    app.press('next');
    expect(player.pressed).toEqual(['next']);
    expect(app.native.stopMusic).not.toHaveBeenCalled();
    close();
    expect(app.told().map(told => told.alive)).toEqual([true, false]);
  });

  it('are followed by a screen through the hook, without registering again on every drawing', async () => {
    const app = load();
    const player = makePlayer();
    const Screen = ({ active, track, playing }: { active: boolean; track: string; playing: boolean }) => {
      // A new object on every drawing, as in the screens.
      app.music.useMusicWidgetPlayer(active, { ...player }, track, playing, player.tracks);
      return null;
    };
    let tree: renderer.ReactTestRenderer | undefined;
    const draw = (props: { active: boolean; track: string; playing: boolean }) =>
      act(async () => {
        const element = React.createElement(Screen, props);
        if (tree) tree.update(element);
        else tree = renderer.create(element);
      });

    await draw({ active: false, track: 'q0', playing: true });
    expect(app.native.setMusic).not.toHaveBeenCalled();
    await draw({ active: true, track: 'q0', playing: true });
    expect(app.told()).toEqual([expect.objectContaining({ index: 0, playing: true, alive: true })]);

    player.index = 1;
    await draw({ active: true, track: 'q1', playing: true });
    player.playing = false;
    await draw({ active: true, track: 'q1', playing: false });
    await draw({ active: true, track: 'q1', playing: false });
    expect(app.told().slice(1)).toEqual([
      expect.objectContaining({ index: 1, playing: true }),
      expect.objectContaining({ index: 1, playing: false }),
    ]);
    // One player all along: the small player was stopped once.
    expect(app.native.stopMusic).toHaveBeenCalledTimes(1);
    app.press('toggle');
    expect(player.pressed).toEqual(['toggle']);

    await act(async () => tree?.unmount());
    expect(app.told().pop()).toMatchObject({ index: 1, alive: false });
  });
});

describe("taking over from the widget's own small player", () => {
  const queue = [1, 2, 3].map(n => ({ queueId: `q${n}`, videoId: `v${n}`, url: `https://cdn.example/${n}.mp3`, title: `Song ${n}`, thumbnail: '', type: 'url', playCount: 1 }));
  const place = (app: ReturnType<typeof load>) => JSON.parse(app.phoneStorage.get('videoPlayerPlaybackState') || 'null');

  const start = async () => {
    const app = load();
    app.phoneStorage.set('videoPlayerPlayQueue', JSON.stringify(queue));
    await app.library.savePlaybackState({ queueId: 'q1', videoId: 'v1', url: queue[0].url, queueIndex: 0, currentVideoIndex: 0, playPass: 2, positionSeconds: 10, isPlaying: true, isLooping: true });
    return app;
  };

  it('stops it first, then goes on from the track and place it reached', async () => {
    const app = await start();
    expect(place(app).savedAt).toBe(clock);
    clock += 60_000;
    app.leave({ id: 'q3', index: 2, position: 41.2, at: clock - 5000 });
    await app.music.takeOverFromMusicWidget();
    expect(app.order).toEqual(['stop', 'take']);
    // As the Media Player reads it when it opens.
    expect(await app.library.loadPlaybackState()).toEqual({
      queueId: 'q3',
      videoId: 'v3',
      url: queue[2].url,
      queueIndex: 2,
      currentVideoIndex: 0,
      playPass: 1,
      positionSeconds: 41.2,
      // The small player has just been stopped: the person presses play.
      isPlaying: false,
      isLooping: true,
      savedAt: clock,
    });
  });

  it("keeps the app's own place when that is the newer one", async () => {
    const app = await start();
    const before = place(app);
    app.leave({ id: 'q3', index: 2, position: 41.2, at: clock - 5000 });
    await app.music.takeOverFromMusicWidget();
    expect(place(app)).toEqual(before);
  });

  it("keeps the app's own place for a track that is not in its list, or an answer it cannot read", async () => {
    const app = await start();
    const before = place(app);
    clock += 60_000;
    for (const own of [{ id: 'watch-77', index: 0, position: 5, at: clock }, { id: 'q3', position: 5 }, { id: 3, position: 5, at: clock }, 'not json', '[]']) {
      app.leave(own);
      await app.music.takeOverFromMusicWidget();
      expect([own, place(app)]).toEqual([own, before]);
    }
    expect(app.native.stopMusic).toHaveBeenCalledTimes(5);
  });

  it('finds the track in the library when there is no queue', async () => {
    const app = load();
    app.phoneStorage.set('videoPlayerCustomPlaylist', JSON.stringify([{ id: 'c1', url: 'file:///music/one.mp3', title: 'One', type: 'file' }]));
    app.leave({ id: 'c1', index: 0, position: 12, at: clock });
    await app.music.takeOverFromMusicWidget();
    expect(await app.library.loadPlaybackState()).toMatchObject({ queueId: 'c1', videoId: 'c1', url: 'file:///music/one.mp3', positionSeconds: 12, isPlaying: false });
  });

  it('only stops the small player when it has nothing to tell', async () => {
    const app = await start();
    const before = place(app);
    await app.music.takeOverFromMusicWidget();
    expect(app.order).toEqual(['stop', 'take']);
    expect(place(app)).toEqual(before);
  });

  it('does not keep the player waiting for a phone that never answers', async () => {
    const app = await start();
    jest.useFakeTimers();
    try {
      app.native.takeMusic.mockImplementationOnce(() => new Promise<string | null>(() => {}));
      let done = false;
      app.music.takeOverFromMusicWidget().then(() => {
        done = true;
      });
      await Promise.resolve();
      expect(done).toBe(false);
      jest.advanceTimersByTime(1500);
      await Promise.resolve();
      await Promise.resolve();
      expect(done).toBe(true);
    } finally {
      jest.useRealTimers();
    }
  });

  it('asks nothing of an iPhone', async () => {
    const app = load('ios');
    await app.music.takeOverFromMusicWidget();
    expect(app.order).toEqual([]);
  });
});
