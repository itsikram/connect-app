// A post whose photo field holds a video file: first frame, play, one at a
// time, stops when scrolled away, retry, and no player for posts far away.
import React from 'react';
import { Dimensions, View } from 'react-native';
import renderer, { act } from 'react-test-renderer';

type Listener = (payload?: any) => void;

class MockPlayer {
  listeners = new Map<string, Set<Listener>>();
  playing = false;
  muted = false;
  status = 'loading';
  duration = 8;
  currentTime = 0;
  bufferOptions: any = {};
  videoTrack: any = null;
  uri = '';
  async replaceAsync(source: { uri: string }) {
    this.uri = source.uri;
    this.currentTime = 0;
  }
  addListener(name: string, fn: Listener) {
    if (!this.listeners.has(name)) this.listeners.set(name, new Set());
    this.listeners.get(name)!.add(fn);
    return { remove: () => this.listeners.get(name)!.delete(fn) };
  }
  emit(name: string, payload?: any) {
    [...(this.listeners.get(name) || [])].forEach(fn => fn(payload));
  }
  setPlaying(playing: boolean) {
    if (this.playing === playing) return;
    this.playing = playing;
    this.emit('playingChange', { isPlaying: playing });
  }
  play() { this.setPlaying(true); }
  pause() { this.setPlaying(false); }
  become(status: string) {
    this.status = status;
    this.emit('statusChange', { status });
  }
}

const mockPlayers: MockPlayer[] = [];
const mockMakePlayer = () => new MockPlayer();
jest.mock('expo-video', () => {
  const { useEffect, useState } = require('react');
  return {
    VideoView: 'VideoView',
    useVideoPlayer: (_source: any, setup: any) => {
      const [player] = useState(() => {
        const created = mockMakePlayer();
        setup(created);
        return created;
      });
      useEffect(() => {
        mockPlayers.push(player);
        return () => { mockPlayers.splice(mockPlayers.indexOf(player), 1); };
      }, [player]);
      return player;
    },
  };
});
jest.mock('expo-audio', () => ({ RecordingPresets: {}, AudioQuality: {}, IOSOutputFormat: {} }));
jest.mock('expo-audio/build/AudioModule', () => ({ __esModule: true, default: {} }));
jest.mock('../src/lib/expoGo', () => ({ isExpoGo: () => true }));
jest.mock('../src/lib/callSession', () => ({ isCallBusy: () => false }));
const mockScreen = { focused: true };
jest.mock('@react-navigation/native', () => ({ useIsFocused: () => mockScreen.focused }));
jest.mock('react-native-vector-icons/MaterialIcons', () => 'Icon', { virtual: true });

import PostVideo from '../src/components/post/PostVideo';
import { resetDataSaver, SAVING_BUFFER_SECONDS, setDataSaverMode, startDataSaver } from '../src/lib/dataSaver';

const SCREEN = 800;
/** Where each video is on the page, and how far the page is scrolled. */
let spots: number[] = [];
let scrolled = 0;

let tree: renderer.ReactTestRenderer;
const uriOf = (index: number) => `https://x.com/api/media/drive1/clip-${index}.mp4`;
const page = (props: any = {}) => (
  <>{spots.map((_, index) => <PostVideo key={index} uri={uriOf(index)} {...props} />)}</>
);
const pass = (ms: number) => act(async () => { jest.advanceTimersByTime(ms); });
/** Long enough to get a player, and for its view to be drawn. */
const wait = async () => { await pass(600); await pass(60); };
// The preset's View never answers measureInWindow. The videos are asked in
// order, so the first one to be asked is the first on the page.
let boxes: any[] = [];
(View as any).prototype.measureInWindow = function (found: any) {
  if (!boxes.includes(this)) boxes.push(this);
  found(0, spots[boxes.indexOf(this)] - scrolled, 390, 400);
};
const show = async (tops: number[], props?: any) => {
  spots = tops;
  boxes = [];
  await act(async () => { tree = renderer.create(page(props)); });
  await wait();
};
const scrollTo = async (to: number) => { scrolled = to; await wait(); };
const player = (index = 0) => mockPlayers.find(p => p.uri === uriOf(index))!;
const buttons = (label: string) =>
  tree.root.findAll(n => n.props?.accessibilityLabel === label && n.props.onPress && typeof n.type !== 'string');
const press = (label: string, index = 0) =>
  act(async () => { buttons(label)[index].props.onPress(); });
const views = () => tree.root.findAll(n => (n.type as unknown) === 'VideoView');

beforeEach(() => {
  jest.useFakeTimers();
  jest.spyOn(Dimensions, 'get').mockReturnValue({ width: 390, height: SCREEN, scale: 2, fontScale: 1 });
  scrolled = 0;
  mockScreen.focused = true;
});
afterEach(async () => {
  await act(async () => tree.unmount());
  expect(mockPlayers).toHaveLength(0);
  // Nothing left to look after: no more checks
  const asked = boxes.length;
  boxes = [];
  jest.advanceTimersByTime(1000);
  expect([asked > 0, boxes]).toEqual([true, []]);
  jest.useRealTimers();
  jest.restoreAllMocks();
});

it('shows the first frame without playing, and plays with controls when pressed', async () => {
  await show([100]);
  expect(player().playing).toBe(false);
  expect(player().bufferOptions).toEqual({ preferredForwardBufferDuration: 1 });
  expect(views()[0].props.nativeControls).toBe(false);

  await press('Play post video');
  expect(player().playing).toBe(true);
  expect(player().muted).toBe(false);
  expect(player().bufferOptions).toEqual({});
  expect(views()[0].props.nativeControls).toBe(true);
  expect(buttons('Play post video')).toHaveLength(0);
});

it('gives a player its video only once there is a view to draw on', async () => {
  spots = [100];
  boxes = [];
  await act(async () => { tree = renderer.create(page()); });
  await pass(600);
  expect([views().length, mockPlayers.map(p => p.uri)]).toEqual([1, ['']]);
  await pass(60);
  expect(mockPlayers.map(p => p.uri)).toEqual([uriOf(0)]);
});

it('makes players only for the videos on screen, and lets go of them', async () => {
  await show([100, 700, 810, 9000]);
  expect(mockPlayers.map(p => p.uri)).toEqual([uriOf(0), uriOf(1)]);
  await scrollTo(9000);
  expect(mockPlayers.map(p => p.uri)).toEqual([uriOf(3)]);
  // Only just above the screen: its view may be gone already
  await scrollTo(9401);
  expect(mockPlayers).toHaveLength(0);
});

it('never has more than four players, also with many videos on screen', async () => {
  await show([0, 10, 20, 30, 40, 50, 60]);
  expect(mockPlayers).toHaveLength(4);
  // The one someone presses gets one, whichever it is
  await press('Play post video', 6);
  await wait();
  expect(mockPlayers).toHaveLength(4);
  expect(player(6).playing).toBe(true);
});

it('makes no player for videos that rush past', async () => {
  await show([5000]);
  await act(async () => { scrolled = 4500; jest.advanceTimersByTime(250); });
  expect(mockPlayers).toHaveLength(0);
  await act(async () => { jest.advanceTimersByTime(250); });
  expect(mockPlayers).toHaveLength(1);
});

it('plays one video at a time', async () => {
  await show([0, 450]);
  await press('Play post video', 0);
  await press('Play post video', 0);
  expect(player(0).playing).toBe(false);
  expect(player(1).playing).toBe(true);
});

it('stops when scrolled away, and when another screen opens', async () => {
  await show([100]);
  await press('Play post video');
  await scrollTo(200);
  expect(player().playing).toBe(true);
  await scrollTo(450); // 50 of its 400 still showing
  expect(player().playing).toBe(false);

  await scrollTo(0);
  expect(player().playing).toBe(false);
  await act(async () => player().play());
  player().currentTime = 3;
  mockScreen.focused = false;
  await act(async () => tree.update(page({ still: false })));
  await wait();
  // That screen can take the view away, and the picture with it
  expect(mockPlayers).toHaveLength(0);

  // Back here: one frame, at the spot where it stopped
  mockScreen.focused = true;
  await act(async () => tree.update(page()));
  await wait();
  expect(player().playing).toBe(false);
  expect(player().currentTime).toBe(3);
});

it('keeps playing in full screen', async () => {
  await show([100]);
  await press('Play post video');
  await act(async () => views()[0].props.onFullscreenEnter());
  await scrollTo(5000);
  expect(player().playing).toBe(true);
  await act(async () => views()[0].props.onFullscreenExit());
  await wait();
  expect(player()).toBeUndefined();
});

it('comes back as one frame, at the spot where it stopped', async () => {
  await show([100]);
  await press('Play post video');
  player().currentTime = 5;
  await scrollTo(5000);
  expect(player()).toBeUndefined();
  await scrollTo(0);
  expect(player().playing).toBe(false);
  expect(player().currentTime).toBe(5);
  expect(buttons('Play post video')).toHaveLength(1);
});

it('can be tried again after an error', async () => {
  await show([100]);
  await act(async () => player().become('error'));
  expect(player()).toBeUndefined();
  await press('Reload post video');
  await wait();
  expect(player().status).toBe('loading');
  expect(buttons('Reload post video')).toHaveLength(0);
});

it('takes the shape of the video', async () => {
  await show([100]);
  await act(async () => player().emit('videoTrackChange', { videoTrack: { size: { width: 720, height: 1280 } } }));
  const box = tree.root.findAll(n => n.props?.style?.[1]?.[1]?.aspectRatio)[0];
  expect(box.props.style[1][1].aspectRatio).toBeCloseTo(0.5625);
});

it('is only a picture inside a button, without sound or touches', async () => {
  await show([100], { still: true });
  expect(player().muted).toBe(true);
  expect(views()[0].props.nativeControls).toBe(false);
  expect(tree.root.findAll(n => n.props?.pointerEvents === 'none' && n.props.collapsable === false).length).toBeGreaterThan(0);
});

it('plays at once in a viewer, but not again by itself after another screen', async () => {
  await show([100], { autoPlay: true });
  expect(player().playing).toBe(true);
  expect(views()[0].props.nativeControls).toBe(true);
  mockScreen.focused = false;
  await act(async () => tree.update(page({ autoPlay: true, still: false })));
  await wait();
  mockScreen.focused = true;
  await act(async () => tree.update(page({ autoPlay: true })));
  await wait();
  expect(player().playing).toBe(false);
});

it('loads nothing on mobile data until someone presses play', async () => {
  startDataSaver();
  setDataSaverMode('always');
  try {
    await show([100, 450]);
    expect(mockPlayers).toHaveLength(0);
    await press('Play post video', 1);
    await wait();
    expect(mockPlayers.map(p => p.uri)).toEqual([uriOf(1)]);
    expect(player(1).playing).toBe(true);
    expect(player(1).bufferOptions).toEqual({ preferredForwardBufferDuration: SAVING_BUFFER_SECONDS });
  } finally {
    await act(async () => resetDataSaver());
  }
});
