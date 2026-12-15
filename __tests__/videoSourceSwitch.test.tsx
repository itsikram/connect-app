// Switching a playing track between sound only and video changes the player's
// source: it must carry on from the same spot, and never report the new
// source's start in between.
import React from 'react';
import renderer, { act } from 'react-test-renderer';

type Listener = (payload?: any) => void;
const mockListeners = new Map<string, Set<Listener>>();
const mockPlayer: any = {};
const mockSeeks: number[] = [];
let mockTime = 0;

const emit = (name: string, payload?: any) => [...(mockListeners.get(name) || [])].forEach(fn => fn(payload));

jest.mock('expo-audio', () => ({ RecordingPresets: {}, AudioQuality: {}, IOSOutputFormat: {} }));
jest.mock('expo-audio/build/AudioModule', () => ({ __esModule: true, default: {} }));
jest.mock('../src/lib/expoGo', () => ({ isExpoGo: () => true }));
jest.mock('../src/lib/callSession', () => ({ isCallBusy: () => false }));
jest.mock('expo-video', () => {
  const { useEffect, useRef } = require('react');
  return {
    VideoView: () => null,
    // Like the real hook: one player, whose source is replaced in an effect.
    useVideoPlayer: (source: any, setup: any) => {
      const key = JSON.stringify(source);
      const loaded = useRef(null);
      if (loaded.current === null) { loaded.current = key; setup(mockPlayer); }
      useEffect(() => {
        if (loaded.current === key) return;
        loaded.current = key;
        mockTime = 0;
        mockPlayer.status = 'loading';
      }, [key]);
      return mockPlayer;
    },
  };
});

import { Video } from '../src/lib/avCompat';

const statuses: any[] = [];
const onStatus = (status: any) => statuses.push(status);
const loaded = () => statuses.filter(status => status.isLoaded).map(status => status.positionMillis / 1000);
const finishLoading = () => act(async () => {
  emit('sourceLoad');
  mockPlayer.status = 'readyToPlay';
  emit('statusChange');
});

let tree: any;
const show = (uri: string, trackKey?: string, shouldPlay = true) => act(async () => {
  const element = <Video source={{ uri }} trackKey={trackKey} shouldPlay={shouldPlay} onPlaybackStatusUpdate={onStatus} />;
  if (tree) tree.update(element);
  else tree = renderer.create(element);
});
const playTo = (seconds: number) => act(async () => {
  mockTime = seconds;
  emit('timeUpdate', { currentTime: seconds });
});

beforeEach(async () => {
  mockListeners.clear();
  mockSeeks.length = 0;
  mockTime = 0;
  Object.assign(mockPlayer, {
    status: 'readyToPlay',
    duration: 200,
    playing: false,
    play: jest.fn(() => { mockPlayer.playing = true; }),
    pause: jest.fn(() => { mockPlayer.playing = false; }),
    addListener: (name: string, fn: Listener) => {
      if (!mockListeners.has(name)) mockListeners.set(name, new Set());
      mockListeners.get(name)!.add(fn);
      return { remove: () => mockListeners.get(name)!.delete(fn) };
    },
  });
  Object.defineProperty(mockPlayer, 'currentTime', {
    configurable: true,
    get: () => mockTime,
    set: (to: number) => { mockSeeks.push(to); mockTime = to; },
  });
  tree = null;
  await show('https://x/a.mp4', 'a');
  await playTo(42);
  statuses.length = 0;
});

afterEach(async () => { await act(async () => { tree.unmount(); }); });

it('carries on from the same spot, playing', async () => {
  await show('https://x/a.mp4?audio=1', 'a');
  expect(mockSeeks).toEqual([]);
  await playTo(0.2);
  expect(loaded()).toEqual([]);
  mockPlayer.play.mockClear();
  await finishLoading();
  expect(mockSeeks).toEqual([42]);
  expect(mockPlayer.play).toHaveBeenCalled();
  expect(new Set(loaded())).toEqual(new Set([42]));
  await playTo(43);
  expect(loaded().pop()).toBe(43);
});

it('stays paused when it was paused', async () => {
  await show('https://x/a.mp4', 'a', false);
  await show('https://x/a.mp4?audio=1', 'a', false);
  mockPlayer.play.mockClear();
  await finishLoading();
  expect(mockSeeks).toEqual([42]);
  expect(mockPlayer.play).not.toHaveBeenCalled();
});

it('keeps the spot when switched back, or when the new source fails', async () => {
  await show('https://x/a.mp4?audio=1', 'a');
  await act(async () => { mockPlayer.status = 'error'; emit('statusChange'); });
  expect(statuses).toEqual([{ isLoaded: false, hasError: true }]);
  await show('https://x/a.mp4', 'a');
  await finishLoading();
  expect(mockSeeks).toEqual([42]);
});

it('does not show the old spot while the player is still on its way there', async () => {
  Object.defineProperty(mockPlayer, 'currentTime', {
    configurable: true,
    get: () => mockTime,
    set: (to: number) => { mockSeeks.push(to); }, // arrives later
  });
  await show('https://x/a.mp4?audio=1', 'a');
  await finishLoading();
  await playTo(0);
  expect(loaded().pop()).toBe(42);
  await playTo(42.4);
  await playTo(10);
  expect(loaded().pop()).toBe(10);
});

it('starts another track, or one without a key, from its beginning', async () => {
  await show('https://x/b.mp4', 'b');
  await finishLoading();
  expect(mockSeeks).toEqual([]);
  await playTo(30);
  await show('https://x/c.mp4');
  await finishLoading();
  expect(mockSeeks).toEqual([]);
});

// The Media Player keeps one player for track after track (a new player would
// stop background playback between tracks on Android).
it('does not report the next track as finished before it has loaded', async () => {
  await playTo(199.95);
  await act(async () => { mockPlayer.playing = false; emit('playToEnd'); });
  expect(statuses.pop().didJustFinish).toBe(true);
  statuses.length = 0;

  await show('https://x/b.mp4', 'b');
  // Still the last track's answers: at its end, not playing.
  await act(async () => {
    mockTime = 199.95;
    emit('statusChange');
    emit('timeUpdate', { currentTime: 199.95 });
  });
  expect(statuses).toEqual([]);

  mockPlayer.play.mockClear();
  mockTime = 0;
  await finishLoading();
  expect(mockPlayer.play).toHaveBeenCalled();
  expect(statuses.some(status => status.didJustFinish)).toBe(false);
  expect(loaded().pop()).toBe(0);
  await playTo(5);
  expect(loaded().pop()).toBe(5);
});

it('plays the same file again from its start when it is the next track', async () => {
  await playTo(199.95);
  await act(async () => { mockPlayer.playing = false; emit('playToEnd'); });
  mockPlayer.play.mockClear();
  await show('https://x/a.mp4', 'a-again');
  expect(mockSeeks).toEqual([0]);
  expect(mockPlayer.play).toHaveBeenCalled();
});
