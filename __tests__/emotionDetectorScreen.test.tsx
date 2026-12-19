// Menu → Emotions: the visible detector page and the screen around it.
import React from 'react';
import renderer, { act } from 'react-test-renderer';

const mockWebView: { props: any; commands: any[] } = { props: null, commands: [] };
const mockFocus = { focused: true };
const mockPermission = { granted: true, canAskAgain: true };

const mockStorage = new Map<string, string>();
jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: {
    getItem: jest.fn(async (key: string) => mockStorage.get(key) ?? null),
    setItem: jest.fn(async (key: string, value: string) => void mockStorage.set(key, value)),
    removeItem: jest.fn(async (key: string) => void mockStorage.delete(key)),
  },
}));
jest.mock('react-native-vector-icons/MaterialIcons', () => 'Icon', { virtual: true });
jest.mock('@react-navigation/native', () => ({
  useNavigation: () => ({ canGoBack: () => true, goBack: jest.fn() }),
  useIsFocused: () => mockFocus.focused,
}));
jest.mock('expo-camera', () => ({
  useCameraPermissions: () => [mockPermission, jest.fn(async () => mockPermission)],
}));
jest.mock('react-native-webview', () => {
  const ReactActual = require('react');
  const WebView = ReactActual.forwardRef((props: any, ref: any) => {
    mockWebView.props = props;
    ReactActual.useImperativeHandle(ref, () => ({
      injectJavaScript: (js: string) => {
        const match = js.match(/window\.__labHandle\((.*)\); true;$/);
        if (match) mockWebView.commands.push(JSON.parse(match[1]));
      },
    }));
    return null;
  });
  return { WebView };
});

import { ThemeProvider } from '../src/contexts/ThemeContext';
import EmotionDetectorScreen from '../src/screens/EmotionDetectorScreen';
import { EXPRESSION_LAB_HTML } from '../src/lib/expressionLabHtml';
import { EMOTION_CHECK_KEY, FACE_PROFILE_KEY } from '../src/lib/faceProfile';
import { averageFace } from './helpers/averageFaces';

const texts = (tree: renderer.ReactTestRenderer) =>
  tree.root
    .findAll((node) => (node.type as unknown) === 'Text')
    .map((node) => node.children.map((c) => (typeof c === 'string' ? c : '')).join(''))
    .join('\n');
const page = (event: Record<string, unknown>) =>
  act(async () => {
    mockWebView.props.onMessage({ nativeEvent: { data: JSON.stringify(event) } });
  });
const press = async (tree: renderer.ReactTestRenderer, label: string) => {
  const button = tree.root.findAll(
    (node) => typeof node.props?.onPress === 'function' && texts({ root: node } as any).includes(label),
  )[0];
  await act(async () => {
    await button.props.onPress();
  });
};

const FRAME = {
  type: 'frame',
  label: 'Smiling',
  expression: 'none',
  emoji: '😄',
  confidence: 0.93,
  face: true,
  reliable: true,
  emotion: 'Smiling',
  maybe: null,
  probabilities: { Neutral: 0.02, Smiling: 0.93, Angry: 0.01, Sad: 0.01, Fear: 0.01, Disgust: 0.01, Surprised: 0.01 },
  moods: { Neutral: 1000, Smiling: 3000 },
  guide: null,
  fps: 19.8,
  ms: 23,
  delegate: 'GPU',
};
const GUIDE = { kind: 'train', index: 1, total: 7, label: 'Smiling', phase: 'hold', progress: 0.5, lost: false };
const PROFILE = { version: 1, at: 1766000000000, faces: { Neutral: [0.1], Smiling: [0.9] } };

jest.setTimeout(90000);

beforeEach(() => {
  mockWebView.props = null;
  mockWebView.commands = [];
  mockFocus.focused = true;
  mockPermission.granted = true;
  mockStorage.clear();
});

const scripts = [...EXPRESSION_LAB_HTML.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]);

describe('emotion detector page', () => {
  it('embeds the shared classifier and face model, with every placeholder filled in', () => {
    expect(scripts).toHaveLength(2);
    expect(scripts[0]).toContain('function createExpressionClassifier');
    expect(scripts[0]).toContain('function createFaceModel');
    expect(EXPRESSION_LAB_HTML).not.toContain('${');
    expect(EXPRESSION_LAB_HTML).not.toContain('undefined/');
  });

  it('has page scripts that parse', () => {
    for (const script of scripts) {
      expect(() => new Function(script.replace(/\bimport\(/g, 'Promise.resolve('))).not.toThrow();
    }
  });
});

// Runs the page's own scripts against a fake browser; the face in view is whatever `face()` returns.
function openPage(face: () => any) {
  const posted: any[] = [];
  let clock = 0;
  let timers: { at: number; run: () => void; id: number }[] = [];
  let lastId = 0;
  const setTimer = (fn: () => void, ms = 0) => {
    lastId += 1;
    timers.push({ at: clock + ms, run: fn, id: lastId });
    return lastId;
  };
  const clearTimer = (id: number) => {
    timers = timers.filter((timer) => timer.id !== id);
  };
  const track = { stop: jest.fn(), addEventListener: () => {} };
  const stream = { getTracks: () => [track], getVideoTracks: () => [track] };
  const context = { clearRect() {}, beginPath() {}, arc() {}, fill() {} };
  const video: any = {
    readyState: 4,
    videoWidth: 640,
    videoHeight: 480,
    play: () => Promise.resolve(),
    get currentTime() {
      return clock / 1000;
    },
  };
  const canvas = { width: 0, height: 0, clientWidth: 300, clientHeight: 400, getContext: () => context };
  const landmarker = {
    detectForVideo: () => {
      const seen = face();
      if (!seen) return { faceLandmarks: [], faceBlendshapes: [] };
      const categories = Object.entries(seen.blendshapes).map(([categoryName, score]) => ({ categoryName, score }));
      return { faceLandmarks: [seen.landmarks], faceBlendshapes: [{ categories }] };
    },
  };
  const vision = {
    FilesetResolver: { forVisionTasks: async () => ({}) },
    FaceLandmarker: { createFromOptions: async () => landmarker },
  };
  const win: any = {
    ReactNativeWebView: { postMessage: (message: string) => posted.push(JSON.parse(message)) },
    addEventListener: () => {},
  };
  const doc = { hidden: false, getElementById: (id: string) => (id === 'video' ? video : canvas) };
  const nav = { mediaDevices: { getUserMedia: async () => stream } };
  const code = scripts.join('\n').replace(/\bimport\(/g, '__import(');
  new Function('window', 'document', 'navigator', 'performance', 'setTimeout', 'clearTimeout', 'fetch', 'caches', '__import', code)(
    win,
    doc,
    nav,
    { now: () => clock },
    setTimer,
    clearTimer,
    undefined,
    undefined,
    async () => vision,
  );
  return {
    posted,
    track,
    command: (message: object) => win.__labHandle(message),
    last: (type: string) => posted.filter((message) => message.type === type).slice(-1)[0],
    async pass(ms: number) {
      const end = clock + ms;
      for (let i = 0; i < 20; i += 1) await Promise.resolve();
      while (true) {
        timers.sort((a, b) => a.at - b.at);
        if (!timers.length || timers[0].at > end) break;
        const next = timers.shift()!;
        clock = Math.max(clock, next.at);
        next.run();
      }
      clock = end;
    },
  };
}

describe('emotion detector page at work', () => {
  it('reports the mood, the session and what it only leans towards', async () => {
    let shown = averageFace();
    const lab = openPage(() => shown);
    // The model gets ready while the screen is read; the camera waits for Start.
    expect(lab.posted.map((message) => message.type)).toEqual(['loaded', 'loading']);
    lab.command({ type: 'start' });
    await lab.pass(2500);
    expect(lab.posted.filter((message) => message.type === 'loading')).toHaveLength(1);
    expect(lab.last('ready')).toMatchObject({ delegate: 'GPU', width: 640, height: 480 });
    shown = averageFace('Angry');
    await lab.pass(2000);
    expect(lab.last('expression')).toMatchObject({ label: 'Angry' });
    expect(lab.last('frame')).toMatchObject({ label: 'Angry', face: true, reliable: true, guide: null });
    expect(lab.last('frame').moods.Angry).toBeGreaterThan(1000);
    shown = averageFace('Fear', { strength: 0.4 });
    await lab.pass(2000);
    expect(lab.last('frame')).toMatchObject({ emotion: 'Neutral', maybe: 'Fear', mood: 'Unsure' });
    expect(lab.last('frame').moods.Unsure).toBeGreaterThan(0);
    expect(lab.last('expression')).toMatchObject({ label: 'Unsure' });
    lab.command({ type: 'stop' });
    expect(lab.track.stop).toHaveBeenCalled();
  });

  it('learns faces that hardly show, then reads them all right', async () => {
    let asked = 'Neutral';
    const lab = openPage(() => averageFace(asked, { strength: 0.68 }));
    const guided = async (kind: string) => {
      const before = lab.posted.length;
      lab.command({ type: 'guide', kind });
      for (let i = 0; i < 2000; i += 1) {
        await lab.pass(50);
        const done = lab.posted.slice(before).find((message) => message.type === 'guide-done');
        if (done) return done;
        asked = lab.last('frame')?.guide?.label || 'Neutral';
      }
      throw new Error('the guided run never ended');
    };
    lab.command({ type: 'start' });
    await lab.pass(500);
    const first = await guided('check');
    expect(first).toMatchObject({ kind: 'check', total: 14 });
    expect(first.right).toBeLessThan(14);
    const taught = await guided('train');
    expect(taught).toMatchObject({ kind: 'train', weak: [] });
    expect(Object.keys(taught.profile.faces)).toHaveLength(7);
    expect(await guided('check')).toMatchObject({ right: 14, wrong: 0, unsure: 0, total: 14 });
  });
});

describe('EmotionDetectorScreen', () => {
  const screen = (
    <ThemeProvider>
      <EmotionDetectorScreen />
    </ThemeProvider>
  );
  const open = async () => {
    let tree!: renderer.ReactTestRenderer;
    await act(async () => {
      tree = renderer.create(screen);
    });
    await page({ type: 'loaded' });
    return tree;
  };
  const lastCommand = () => mockWebView.commands[mockWebView.commands.length - 1];

  it('starts on request, shows the mood and the session, stops when left', async () => {
    const tree = await open();
    // The camera stays off until the user starts it.
    expect(mockWebView.commands).toEqual([]);
    expect(texts(tree)).toContain('Not running');

    await press(tree, 'Start');
    expect(mockWebView.commands).toEqual([{ type: 'start' }]);
    await page({ type: 'ready', delegate: 'GPU', width: 640, height: 480, loadMs: 2400 });
    await page(FRAME);
    await page({ type: 'expression', label: 'Smiling', expression: 'none' });
    const shown = texts(tree);
    expect(shown).toContain('Happy');
    expect(shown).toContain('93% sure');
    expect(shown).toContain('This session');
    expect(shown).toContain('75%');
    expect(shown).toContain('20 frames a second');

    // Not sure enough to name it: the screen says so, never "Relaxed".
    const leaning = { ...FRAME, label: 'Neutral', emotion: 'Neutral', probabilities: { Neutral: 0.2, Sad: 0.64 } };
    await page({ ...leaning, mood: 'Unsure', maybe: 'Sad' });
    expect(texts(tree)).toContain('Maybe sad\n64% sure');
    await page({ ...leaning, mood: 'Unsure' });
    expect(texts(tree)).toContain('No clear mood on your face');

    // Leaving the screen releases the camera.
    mockFocus.focused = false;
    await act(async () => {
      tree.update(<ThemeProvider><EmotionDetectorScreen /></ThemeProvider>);
    });
    expect(lastCommand()).toEqual({ type: 'stop' });
    await act(async () => tree.unmount());
  });

  it('teaches and checks in one tap, and keeps the result on the phone', async () => {
    const tree = await open();
    await press(tree, 'Teach it your face');
    expect(mockWebView.commands).toEqual([{ type: 'start' }]);
    await page({ type: 'ready', delegate: 'GPU', width: 640, height: 480, loadMs: 900 });
    expect(lastCommand()).toEqual({ type: 'guide', kind: 'train' });
    await page({ ...FRAME, guide: GUIDE });
    expect(texts(tree)).toContain('Hold it: Happy');
    await page({ type: 'guide-done', kind: 'train', profile: PROFILE, weak: ['Sad'] });
    expect(texts(tree)).toContain('Hard to tell from your relaxed face: Sad');
    expect(JSON.parse(mockStorage.get(FACE_PROFILE_KEY)!)).toEqual(PROFILE);

    await press(tree, 'Check accuracy');
    expect(lastCommand()).toEqual({ type: 'guide', kind: 'check' });
    const steps = [
      { label: 'Sad', seen: 'Unsure', ok: false, unsure: true, leaned: true },
      { label: 'Fear', seen: 'Surprised', ok: false, unsure: false, leaned: false },
      { label: 'Smiling', seen: 'Smiling', ok: true, unsure: false, leaned: false },
    ];
    await page({ type: 'guide-done', kind: 'check', right: 12, wrong: 1, unsure: 1, total: 14, steps });
    const shown = texts(tree);
    expect(shown).toContain('12 right · 1 wrong · 1 not sure');
    expect(shown).toContain('leaned that way, but not sure enough');
    expect(shown).toContain('read as 😲 Surprised');
    expect(JSON.parse(mockStorage.get(EMOTION_CHECK_KEY)!)).toMatchObject({ right: 12, total: 14, trained: true });

    await press(tree, 'Forget my face');
    expect(lastCommand()).toEqual({ type: 'profile', profile: null });
    expect(mockStorage.has(FACE_PROFILE_KEY)).toBe(false);
    await act(async () => tree.unmount());
  });

  it('uses what was taught before', async () => {
    mockStorage.set(FACE_PROFILE_KEY, JSON.stringify(PROFILE));
    const tree = await open();
    await press(tree, 'Start');
    expect(mockWebView.commands.slice(-2)).toEqual([{ type: 'profile', profile: PROFILE }, { type: 'start' }]);
    expect(texts(tree)).toContain('Teach it again');
    await act(async () => tree.unmount());
  });

  it('explains a model that cannot run', async () => {
    const tree = await open();
    await press(tree, 'Start');
    await page({ type: 'unsupported', message: 'WebAssembly is not available' });
    expect(texts(tree)).toContain('WebAssembly is not available');
    expect(lastCommand()).toEqual({ type: 'stop' });
    await act(async () => tree.unmount());
  });
});
