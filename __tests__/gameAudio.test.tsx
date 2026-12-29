import React from 'react';
import { Platform } from 'react-native';
import renderer, { act } from 'react-test-renderer';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useGameAudio, type GameSounds } from '../src/lib/gameAudio';

type Fake = { source: number; open: boolean; plays: number; busy: boolean; volumes: number[] };
const mockSounds: Fake[] = [];
let mockSlow = 0; // how long a sound takes to load
let mockFailing = false;

jest.mock('@react-native-async-storage/async-storage', () => require('@react-native-async-storage/async-storage/jest/async-storage-mock'));
jest.mock('../src/lib/avCompat', () => ({
  InterruptionModeAndroid: {},
  InterruptionModeIOS: {},
  Audio: {
    setIsEnabledAsync: async () => undefined,
    setAudioModeAsync: async () => undefined,
    Sound: {
      createAsync: async (source: number) => {
        if (mockSlow) await new Promise((r) => setTimeout(r, mockSlow));
        if (mockFailing) throw new Error('no more tracks');
        const fake: Fake = { source, open: true, plays: 0, busy: false, volumes: [] };
        mockSounds.push(fake);
        return {
          sound: {
            getStatusAsync: async () => ({ isLoaded: fake.open && !fake.busy, isBuffering: fake.open && fake.busy }),
            setVolumeAsync: async (value: number) => {
              fake.volumes.push(value);
            },
            setRateAsync: async () => undefined,
            replayAsync: async () => {
              fake.plays += 1;
            },
            unloadAsync: async () => {
              fake.open = false;
            },
          },
        };
      },
    },
  },
}));

let game = 0;
const newGame = (): GameSounds<'move' | 'win' | 'click'> => ({ sources: { move: 1, win: 2, click: 3 }, fallback: 'click', storeKey: `test.${(game += 1)}` });
const openNow = () => mockSounds.filter((s) => s.open).length;
const settle = (ms = 0) => act(async () => { await jest.advanceTimersByTimeAsync(ms + 20); });

/** A screen of a game: its menu or its board. */
const makeScreen = (set: GameSounds<any>) => {
  const seen: { audio?: ReturnType<typeof useGameAudio> } = {};
  const Screen = () => {
    seen.audio = useGameAudio(set);
    return null;
  };
  let tree: renderer.ReactTestRenderer;
  act(() => { tree = renderer.create(<Screen />); });
  return { seen, close: () => act(() => tree.unmount()) };
};

beforeEach(() => {
  jest.useFakeTimers();
  mockSounds.length = 0;
  mockSlow = 0;
  mockFailing = false;
  AsyncStorage.clear();
});
afterEach(() => jest.useRealTimers());

test('the menu and the board of a game share one set of sounds', async () => {
  const set = newGame();
  const menu = makeScreen(set);
  await settle();
  const board = makeScreen(set);
  await settle();
  expect(mockSounds).toHaveLength(3);
  board.seen.audio!.playSound('move');
  await settle();
  expect(mockSounds.find((s) => s.source === 1)!.plays).toBe(1);

  // Back on the menu the sounds are still there; they close with the last screen.
  board.close();
  await settle(3000);
  expect(openNow()).toBe(3);
  menu.close();
  await settle(3000);
  expect(openNow()).toBe(0);
});

test('from one screen straight to the next keeps the sounds open', async () => {
  const set = newGame();
  const first = makeScreen(set);
  await settle();
  first.close();
  const second = makeScreen(set);
  await settle(3000);
  expect(mockSounds).toHaveLength(3);
  expect(openNow()).toBe(3);
  second.close();
  await settle(3000);
  expect(openNow()).toBe(0);
});

test('another game makes room for its own sounds at once', async () => {
  const first = makeScreen(newGame());
  await settle();
  expect(openNow()).toBe(3);
  // Left a moment ago: its sounds would stay open a little longer.
  first.close();
  const second = makeScreen(newGame());
  await settle(200);
  expect(mockSounds.slice(0, 3).every((s) => !s.open)).toBe(true);
  expect(openNow()).toBe(3);
  // The next screen may be there before the last one has gone.
  const third = makeScreen(newGame());
  await settle(200);
  second.close();
  await settle(200);
  expect(openNow()).toBe(3);
  third.close();
  await settle(3000);
  expect(openNow()).toBe(0);
});

test('a sound that is still loading when the game closes is closed as well', async () => {
  mockSlow = 5000;
  const screen = makeScreen(newGame());
  await settle(100);
  screen.close();
  await settle(20000);
  expect(mockSounds.length).toBeLessThanOrEqual(1);
  expect(openNow()).toBe(0);
});

test('asking twice for a sound that is loading opens it once', async () => {
  mockSlow = 300;
  const screen = makeScreen(newGame());
  await settle();
  screen.seen.audio!.playSound('win');
  screen.seen.audio!.playSound('win');
  await settle(5000);
  expect(mockSounds.filter((s) => s.source === 2)).toHaveLength(1);
  screen.close();
  await settle(3000);
});

test('sound switched off: nothing is opened, and every screen knows', async () => {
  const set = newGame();
  await AsyncStorage.setItem(set.storeKey, '0');
  const menu = makeScreen(set);
  const board = makeScreen(set);
  await settle(500);
  expect(mockSounds).toHaveLength(0);
  expect(menu.seen.audio!.soundsEnabled).toBe(false);
  act(() => board.seen.audio!.toggleSounds());
  await settle(500);
  expect(menu.seen.audio!.soundsEnabled).toBe(true);
  expect(mockSounds).toHaveLength(3);
  expect(await AsyncStorage.getItem(set.storeKey)).toBe('1');
  menu.close();
  board.close();
  await settle(3000);
  expect(openNow()).toBe(0);
});

test('a phone that cannot open sounds does not stop the game', async () => {
  mockFailing = true;
  const screen = makeScreen(newGame());
  await settle();
  expect(() => screen.seen.audio!.playSound('move')).not.toThrow();
  await settle(500);
  mockFailing = false;
  screen.seen.audio!.playSound('move');
  await settle(500);
  expect(mockSounds.find((s) => s.source === 1)!.plays).toBe(1);
  screen.close();
  await settle(3000);
});

test('a sound with more recordings takes turns, so it can overlap itself', async () => {
  const set = { ...newGame(), voices: { move: [11, 12] } };
  const screen = makeScreen(set);
  await settle();
  expect(mockSounds.map((s) => s.source).sort((a, b) => a - b)).toEqual([1, 2, 3, 11, 12]);
  for (let i = 0; i < 4; i += 1) screen.seen.audio!.playSound('move');
  await settle();
  const plays = (source: number) => mockSounds.find((s) => s.source === source)!.plays;
  expect([plays(1), plays(11), plays(12)]).toEqual([2, 1, 1]);
  screen.close();
  await settle(3000);
  expect(openNow()).toBe(0);
});

test('volume goes on top of the usual one, and only for that play', async () => {
  const set = { ...newGame(), volume: { move: 0.5 } };
  const screen = makeScreen(set);
  await settle();
  const move = mockSounds.find((s) => s.source === 1)!;
  screen.seen.audio!.playSound('move');
  await settle();
  expect(move.volumes).toEqual([]); // as it was opened: nothing to change
  screen.seen.audio!.playSound('move', { volume: 0.4 });
  await settle();
  screen.seen.audio!.playSound('move', { volume: 0.4 });
  await settle();
  screen.seen.audio!.playSound('move', { volume: 7 });
  await settle();
  screen.seen.audio!.playSound('move');
  await settle();
  expect(move.volumes).toEqual([0.2, 0.5]);
  expect(move.plays).toBe(5);
  screen.close();
  await settle(3000);
});

test('Android: a sound that has only just started again is not opened afresh', async () => {
  const system = Platform.OS;
  const screen = makeScreen(newGame());
  await settle();
  const move = mockSounds.find((s) => s.source === 1)!;
  move.busy = true;
  try {
    Platform.OS = 'android';
    screen.seen.audio!.playSound('move');
    await settle();
    expect(move.plays).toBe(1);
    expect(mockSounds).toHaveLength(3);
    // An iPhone never says that of a good sound, only of a broken one.
    Platform.OS = 'ios';
    screen.seen.audio!.playSound('move');
    await settle();
    expect(move.open).toBe(false);
    expect(mockSounds).toHaveLength(4);
    expect(mockSounds[3].plays).toBe(1);
  } finally {
    Platform.OS = system;
  }
  screen.close();
  await settle(3000);
});
