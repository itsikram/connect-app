import React from 'react';
import renderer, { act } from 'react-test-renderer';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useGameAudio, type GameSounds } from '../src/lib/gameAudio';

type Fake = { source: number; open: boolean; plays: number };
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
        const fake = { source, open: true, plays: 0 };
        mockSounds.push(fake);
        return {
          sound: {
            getStatusAsync: async () => ({ isLoaded: fake.open }),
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
