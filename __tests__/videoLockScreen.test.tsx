// iPhone: the Videos list keeps the next video ready, paused, in a player of its
// own. That player must stay paused, and the lock screen and Control Centre
// must show (and start) the video that is really playing.
//
// The players here behave like the iPhone ones in expo-video 58:
// - giving a player a speed sets the speed of the phone's player, which starts it;
// - the lock screen follows one player. It takes the first one that asks, and
//   moves to another only when it sees that one start, which it cannot see
//   before that player has asked.
import React from 'react';
import { Platform } from 'react-native';
import renderer, { act } from 'react-test-renderer';

type Listener = (payload?: any) => void;

let mockIsIphone = true;
let mockMade: any[] = [];

const mockLockScreen = {
  players: new Set<any>(),
  shown: null as any,
  register(player: any) {
    this.players.add(player);
    player.watched = true;
    if (!this.shown) this.shown = player;
  },
  unregister(player: any) {
    this.players.delete(player);
    player.watched = false;
    // Like the phone: any player with a speed, playing or not.
    if (this.shown === player) this.shown = [...this.players].find(other => other.speed !== 0) || null;
  },
  rateChanged(player: any) {
    if (player.rate === 0 && this.shown === player) {
      const playing = [...this.players].find(other => other.rate !== 0);
      if (playing) this.shown = playing;
    } else if (player.rate !== 0 && this.shown !== player) {
      this.shown = player;
    }
  },
  /** The play button on the lock screen. */
  pressPlay() {
    if (this.shown && this.shown.rate === 0) this.shown.play();
  },
};

const mockNewPlayer = (source: any) => {
  const listeners = new Map<string, Set<Listener>>();
  const emit = (name: string) => [...(listeners.get(name) || [])].forEach(fn => fn());
  const player: any = {
    name: source?.uri,
    status: 'readyToPlay',
    duration: 60,
    currentTime: 0,
    rate: 0,
    speed: 1,
    watched: false,
    released: false,
    notification: false,
    speedsSent: [] as number[],
    addListener: (name: string, fn: Listener) => {
      if (!listeners.has(name)) listeners.set(name, new Set());
      listeners.get(name)!.add(fn);
      return { remove: () => listeners.get(name)!.delete(fn) };
    },
    setRate(rate: number) {
      if (player.rate === rate) return;
      player.rate = rate;
      if (player.watched) mockLockScreen.rateChanged(player);
      emit('playingChange');
    },
    play: () => player.setRate(player.speed),
    pause: () => player.setRate(0),
  };
  Object.defineProperties(player, {
    playing: { get: () => player.rate !== 0 },
    muted: {
      get: () => Boolean(player.isMuted),
      set: (muted: boolean) => {
        if (player.isMuted === muted) return;
        player.isMuted = muted;
        emit('mutedChange');
      },
    },
    playbackRate: {
      get: () => player.speed,
      set: (speed: number) => {
        player.speedsSent.push(speed);
        player.speed = speed;
        if (mockIsIphone) player.setRate(speed);
      },
    },
    showNowPlayingNotification: {
      get: () => player.notification,
      set: (show: boolean) => {
        if (player.released) throw new Error('released');
        player.notification = show;
        if (show) mockLockScreen.register(player);
        else mockLockScreen.unregister(player);
      },
    },
  });
  mockMade.push(player);
  return player;
};

jest.mock('expo-audio', () => ({ RecordingPresets: {}, AudioQuality: {}, IOSOutputFormat: {} }));
jest.mock('expo-audio/build/AudioModule', () => ({ __esModule: true, default: {} }));
jest.mock('../src/lib/expoGo', () => ({ isExpoGo: () => false }));
jest.mock('../src/lib/callSession', () => ({ isCallBusy: () => false }));
jest.mock('expo-video', () => {
  const { useEffect, useRef } = require('react');
  return {
    VideoView: () => null,
    // Like the real hook: a player for each video on the screen, released
    // when its video leaves.
    useVideoPlayer: (source: any, setup: any) => {
      const made = useRef(null as any);
      if (made.current === null) {
        made.current = mockNewPlayer(source);
        setup(made.current);
      }
      useEffect(
        () => () => {
          const player = made.current;
          player.pause();
          mockLockScreen.unregister(player);
          player.released = true;
        },
        [],
      );
      return made.current;
    },
  };
});

import { Video } from '../src/lib/avCompat';

type Shown = { uri: string; play?: boolean; muted?: boolean; rate?: number; key?: string; hold?: boolean };

let tree: any;
const show = (videos: Shown[]) =>
  act(async () => {
    const element = (
      <>
        {videos.map(video => (
          <Video
            key={video.key || video.uri}
            source={{ uri: video.uri }}
            shouldPlay={video.play}
            isMuted={video.muted}
            rate={video.rate}
            holdPaused={video.hold}
            isLooping
          />
        ))}
      </>
    );
    if (tree) tree.update(element);
    else tree = renderer.create(element);
  });
const player = (uri: string) => mockMade.filter(made => made.name === uri).pop();
const playing = () => mockMade.filter(made => made.playing).map(made => made.name);
const onLockScreen = () => mockLockScreen.shown?.name ?? null;

const setPhone = (os: 'ios' | 'android') => {
  mockIsIphone = os === 'ios';
  Object.defineProperty(Platform, 'OS', { configurable: true, get: () => os });
};

beforeEach(() => {
  jest.useFakeTimers();
  setPhone('ios');
  mockMade = [];
  mockLockScreen.players.clear();
  mockLockScreen.shown = null;
  tree = null;
});

afterEach(async () => {
  await act(async () => {
    tree?.unmount();
  });
  jest.useRealTimers();
});

const later = () =>
  act(async () => {
    jest.advanceTimersByTime(400);
  });

describe('on iPhone', () => {
  it('leaves the next video paused while it is kept ready', async () => {
    await show([{ uri: 'one', play: true }]);
    await later();
    await show([{ uri: 'one', play: true }, { uri: 'two', play: false }]);
    await later();
    expect(playing()).toEqual(['one']);
    // No speed was sent to it: on iPhone that alone starts a player.
    expect(player('two').speedsSent).toEqual([]);
  });

  it('plays only the video swiped to, and the lock screen follows it', async () => {
    await show([{ uri: 'one', play: true }, { uri: 'two', play: false }]);
    await later();
    expect(onLockScreen()).toBe('one');

    await show([
      { uri: 'one', play: false },
      { uri: 'two', play: true },
      { uri: 'three', play: false },
    ]);
    await later();
    expect(playing()).toEqual(['two']);
    expect(onLockScreen()).toBe('two');

    // Back up the list: the video before comes first on the screen.
    await show([
      { uri: 'one', play: true },
      { uri: 'two', play: false },
      { uri: 'three', play: false },
    ]);
    await later();
    expect(playing()).toEqual(['one']);
    expect(onLockScreen()).toBe('one');
  });

  it('starts the video on the screen again from the lock screen, not another one', async () => {
    await show([{ uri: 'one', play: true }, { uri: 'two', play: false }]);
    await show([{ uri: 'one', play: false }, { uri: 'two', play: true }, { uri: 'three', play: false }]);
    await later();
    // Paused from the lock screen, then played again there.
    await act(async () => {
      mockMade.forEach(made => made.pause());
    });
    await act(async () => {
      mockLockScreen.pressPlay();
    });
    expect(playing()).toEqual(['two']);
  });

  it('shows a video that starts as it opens, over one that was playing before', async () => {
    // The Videos list under an opened video: its player is still there, paused.
    await show([{ uri: 'list', play: true }]);
    await later();
    await show([{ uri: 'list', play: false }, { uri: 'opened', play: true }]);
    expect(onLockScreen()).toBe('opened');
    await later();
    expect(onLockScreen()).toBe('opened');

    // Closed again: the list's video plays and is shown.
    await show([{ uri: 'list', play: true }]);
    await later();
    expect(playing()).toEqual(['list']);
    expect(onLockScreen()).toBe('list');
  });

  it('keeps a paused video on the lock screen until another one plays', async () => {
    await show([{ uri: 'one', play: true }, { uri: 'two', play: false }]);
    await show([{ uri: 'one', play: false }, { uri: 'two', play: false }]);
    await later();
    expect(playing()).toEqual([]);
    expect(onLockScreen()).toBe('one');
  });

  it('follows a video started with its own controls', async () => {
    await show([{ uri: 'one', play: true }, { uri: 'tile' }]);
    await later();
    await act(async () => {
      player('tile').play();
    });
    expect(playing()).toEqual(['tile']);
    expect(onLockScreen()).toBe('tile');
  });

  it('never gives the lock screen to a silent video', async () => {
    await show([{ uri: 'music', play: true }]);
    await later();
    await show([{ uri: 'music', play: true }, { uri: 'silent', play: true, muted: true }]);
    await later();
    expect(playing()).toEqual(['music', 'silent']);
    expect(onLockScreen()).toBe('music');
  });

  it('gives a paused video its speed only when it is played', async () => {
    await show([{ uri: 'song', play: false, rate: 1.5 }]);
    await later();
    expect(playing()).toEqual([]);
    expect(player('song').speedsSent).toEqual([]);

    await show([{ uri: 'song', play: true, rate: 1.5 }]);
    expect(playing()).toEqual(['song']);
    expect(player('song').speed).toBe(1.5);

    // A new speed while it plays is sent once.
    await show([{ uri: 'song', play: true, rate: 2 }]);
    await show([{ uri: 'song', play: true, rate: 2 }]);
    expect(player('song').speedsSent).toEqual([1.5, 2]);
  });

  it('frees the lock screen when its video leaves the screen', async () => {
    await show([{ uri: 'one', play: true }, { uri: 'two', play: false }]);
    await later();
    await show([{ uri: 'two', play: false }]);
    await later();
    expect(onLockScreen()).toBe(null);
    await show([{ uri: 'two', play: true }]);
    expect(onLockScreen()).toBe('two');
  });
});

// The Videos page holds every video that is not the one in front: the next one
// kept ready, and all of them once the page is left.
describe('on iPhone, after the Videos page is left', () => {
  const watching = [
    { uri: 'one', play: true, hold: false },
    { uri: 'two', play: false, hold: true },
  ];
  const left = [
    { uri: 'one', play: false, hold: true },
    { uri: 'two', play: false, hold: true },
  ];

  it('leaves nothing in the notification centre to play', async () => {
    await show(watching);
    await later();
    expect(onLockScreen()).toBe('one');

    await show(left);
    await later();
    expect(playing()).toEqual([]);
    expect(onLockScreen()).toBe(null);
    expect(mockLockScreen.players.size).toBe(0);
    await act(async () => {
      mockLockScreen.pressPlay();
    });
    expect(playing()).toEqual([]);
  });

  it('pauses a video again that something starts', async () => {
    await show(watching);
    await later();
    await show(left);
    await later();
    // The one that was playing, and the next one.
    for (const uri of ['one', 'two']) {
      await act(async () => {
        player(uri).play();
      });
      expect(playing()).toEqual([]);
      expect(onLockScreen()).toBe(null);
    }
  });

  it('keeps the next video paused while the one in front plays', async () => {
    await show(watching);
    await later();
    await act(async () => {
      player('two').play();
    });
    expect(playing()).toEqual(['one']);
    expect(onLockScreen()).toBe('one');
  });

  it('plays the video in front again on coming back, and shows that one', async () => {
    await show(watching);
    await later();
    await show(left);
    await later();
    await show(watching);
    await later();
    expect(playing()).toEqual(['one']);
    expect(onLockScreen()).toBe('one');

    // Swiped to the next one: it is free to play, the first one is held.
    await show([
      { uri: 'one', play: false, hold: true },
      { uri: 'two', play: true, hold: false },
    ]);
    await later();
    expect(playing()).toEqual(['two']);
    expect(onLockScreen()).toBe('two');
    await act(async () => {
      player('one').play();
    });
    expect(playing()).toEqual(['two']);
    expect(onLockScreen()).toBe('two');
  });

  it('still lets a video paused by hand be played from the lock screen', async () => {
    // Paused with the button on the page: it is still the one in front.
    await show([{ uri: 'one', play: false, hold: false }]);
    await act(async () => {
      player('one').play();
    });
    await show([{ uri: 'one', play: false, hold: false }]);
    await act(async () => {
      player('one').pause();
    });
    expect(onLockScreen()).toBe('one');
    await act(async () => {
      mockLockScreen.pressPlay();
    });
    expect(playing()).toEqual(['one']);
  });
});

describe('on Android', () => {
  beforeEach(() => setPhone('android'));

  it('still sets up every player for the notification, a moment after it is made', async () => {
    await show([{ uri: 'one', play: true }, { uri: 'two', play: false }]);
    expect(player('one').notification).toBe(false);
    await later();
    expect(player('one').notification).toBe(true);
    expect(player('two').notification).toBe(true);
    expect(player('one').staysActiveInBackground).toBe(true);
    expect(playing()).toEqual(['one']);
  });

  it('pauses a held video again that the notification starts, and keeps its notification set up', async () => {
    await show([{ uri: 'one', play: false, hold: true }]);
    await later();
    expect(player('one').notification).toBe(true);
    await act(async () => {
      player('one').play();
    });
    expect(playing()).toEqual([]);
  });

  it('sends a paused player its speed, which does not start it there', async () => {
    await show([{ uri: 'song', play: false, rate: 1.5 }]);
    expect(player('song').speedsSent).toEqual([1.5]);
    expect(playing()).toEqual([]);
  });
});
