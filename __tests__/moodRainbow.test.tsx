import React from 'react';
import { AccessibilityInfo, Animated, StyleSheet } from 'react-native';
import renderer, { act } from 'react-test-renderer';
import MoodRainbow from '../src/components/MoodRainbow';
import { RAINBOW_MS, RAINBOW_ROWS, createMoodWatcher, layoutMoodRainbow } from '../src/lib/moodRainbow';

const mockListeners = new Set<(data: any) => void>();
const mockSocket = {
  isConnected: true,
  on: (event: string, fn: any) => event === 'emotion_change' && mockListeners.add(fn),
  off: (event: string, fn: any) => event === 'emotion_change' && mockListeners.delete(fn),
};
jest.mock('../src/contexts/SocketContext', () => ({ useSocket: () => mockSocket }));

const COUNT = RAINBOW_ROWS[0] + RAINBOW_ROWS[1];
const EMOJI: Record<string, string> = { Smiling: '😄', Sad: '😢', Neutral: '😐', Speaking: '🗣️' };
const mood = (label: string, extra = {}) => ({
  profileId: 'ana',
  emotion: `${EMOJI[label]} ${label}`,
  emotionText: label,
  emoji: EMOJI[label],
  expression: 'none',
  ...extra,
});
const ENDED = { profileId: 'ana', emotion: '', emotionText: '', emoji: '', expression: 'none', ended: true };

let tree: renderer.ReactTestRenderer;
const receive = (data: any) => act(() => mockListeners.forEach(fn => fn(data)));
const show = (friendId: string, active = true) =>
  act(() => tree.update(<MoodRainbow friendId={friendId} active={active} />));
const emojis = () => tree.root.findAllByType(Animated.Text).map(node => node.props.children);
const playing = () => {
  const shown = emojis();
  if (shown.length) expect(shown).toHaveLength(COUNT);
  return shown[0] || null;
};
const wait = (ms: number) => act(() => { jest.advanceTimersByTime(ms); });
const finish = () => wait(RAINBOW_MS);

beforeEach(async () => {
  jest.useFakeTimers();
  await act(async () => {
    tree = renderer.create(<MoodRainbow friendId="ana" active />);
  });
  act(() =>
    tree.toJSON() &&
    tree.root.findByProps({ pointerEvents: 'none' }).props.onLayout({
      nativeEvent: { layout: { x: 0, y: 0, width: 360, height: 560 } },
    }),
  );
});
afterEach(() => {
  act(() => tree.unmount());
  expect(mockListeners.size).toBe(0);
  jest.useRealTimers();
});

test('every new emotion or expression plays its emoji once, for two seconds', () => {
  receive(mood('Smiling'));
  expect(playing()).toBe('😄');
  finish();
  expect(playing()).toBeNull();
  receive(mood('Speaking', { expression: 'happy' }));
  expect(playing()).toBe('🗣️');
  finish();
  receive(mood('Speaking', { expression: 'sad' }));
  expect(playing()).toBe('🗣️');
});

test('a newer one replaces the one that is playing', () => {
  receive(mood('Smiling'));
  wait(200);
  receive(mood('Sad'));
  expect(emojis()).toEqual(Array(COUNT).fill('😢'));
  wait(RAINBOW_MS - 200);
  expect(playing()).toBe('😢'); // not cut short by the first one's timer
  wait(200);
  expect(playing()).toBeNull();
});

test('nothing plays when sharing ends or the same expression comes again', () => {
  receive(mood('Smiling'));
  finish();
  receive(mood('Smiling'));
  receive(ENDED);
  receive(mood('Smiling'));
  expect(playing()).toBeNull();
  receive(mood('Sad'));
  expect(playing()).toBe('😢');
});

test('the one shown because the chat opened does not play, the next change does', () => {
  receive(mood('Smiling', { current: true }));
  expect(playing()).toBeNull();
  receive(mood('Neutral'));
  expect(playing()).toBe('😐');
});

test('only the friend whose chat is open', () => {
  receive(mood('Sad', { profileId: 'cleo' }));
  expect(playing()).toBeNull();
  receive(mood('Smiling'));
  show('cleo');
  expect(playing()).toBeNull();
  receive(mood('Sad'));
  expect(playing()).toBeNull();
  receive(mood('Sad', { profileId: 'cleo' }));
  expect(playing()).toBe('😢');
});

test('nothing plays while the chat is not on screen, or later because of it', () => {
  receive(mood('Smiling'));
  show('ana', false);
  expect(playing()).toBeNull();
  receive(mood('Sad'));
  expect(playing()).toBeNull();
  show('ana', true);
  receive(mood('Sad'));
  expect(playing()).toBeNull();
  receive(mood('Smiling'));
  expect(playing()).toBe('😄');
});

test('it never takes a tap, and lies over the messages', () => {
  const overlay = tree.root.findByProps({ pointerEvents: 'none' });
  expect(StyleSheet.flatten(overlay.props.style)).toMatchObject({ position: 'absolute', zIndex: 3 });
});

test('only a symbol is shown, never words another device sends', () => {
  const watcher = createMoodWatcher();
  expect(watcher.next(mood('Sad', { emoji: '' }), 'ana')).toBe('😢');
  expect(watcher.next(mood('Smiling', { emoji: 'buy this' }), 'ana')).toBeNull();
});

test('the emojis appear, form the arc and are gone at the end', () => {
  const { moments, flakes } = layoutMoodRainbow(360, 560, () => 0.5);
  expect(flakes).toHaveLength(COUNT);
  expect(moments[moments.length - 1]).toBe(1);
  flakes.forEach(flake => {
    expect(flake.opacity[0]).toBe(0);
    expect(flake.opacity[moments.indexOf(0.48)]).toBe(1);
    expect(flake.opacity[moments.length - 1]).toBe(0);
  });
});

// Last: the switch is remembered for the whole app (glass/motion.ts).
test('nothing plays for someone who asked for less motion', () => {
  const listener = (AccessibilityInfo.addEventListener as jest.Mock).mock.calls.find(
    ([event]) => event === 'reduceMotionChanged',
  )[1];
  act(() => listener(true));
  receive(mood('Smiling'));
  expect(playing()).toBeNull();
});
