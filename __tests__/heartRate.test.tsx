// Menu → Heart rate: the estimator copy embedded in the camera page, the page
// itself, and the screen around it.
import React from 'react';
import renderer, { act } from 'react-test-renderer';

const mockWebView: { props: any; commands: any[] } = { props: null, commands: [] };
const mockStorage: Record<string, string> = {};
const mockPermission = { granted: true, canAskAgain: true };

jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: {
    getItem: jest.fn(async (key: string) => mockStorage[key] ?? null),
    setItem: jest.fn(async (key: string, value: string) => {
      mockStorage[key] = value;
    }),
    removeItem: jest.fn(async (key: string) => {
      delete mockStorage[key];
    }),
  },
}));
jest.mock('react-native-vector-icons/MaterialIcons', () => 'Icon', { virtual: true });
jest.mock('@react-navigation/native', () => ({
  useNavigation: () => ({ canGoBack: () => true, goBack: jest.fn() }),
  useIsFocused: () => true,
}));
jest.mock('expo-camera', () => ({
  useCameraPermissions: () => [mockPermission, jest.fn(async () => mockPermission)],
}));
jest.mock('../src/lib/callSession', () => ({ isCallBusy: () => false }));
jest.mock('react-native-webview', () => {
  const ReactActual = require('react');
  const WebView = ReactActual.forwardRef((props: any, ref: any) => {
    mockWebView.props = props;
    ReactActual.useImperativeHandle(ref, () => ({
      injectJavaScript: (js: string) => {
        const match = js.match(/window\.__hrHandle\((.*)\); true;$/);
        if (match) mockWebView.commands.push(JSON.parse(match[1]));
      },
    }));
    return null;
  });
  return { WebView };
});

import { parse } from '@babel/parser';
import { ThemeProvider } from '../src/contexts/ThemeContext';
import HeartRateScreen, { MEASURE_SECONDS } from '../src/screens/HeartRateScreen';
import { HEART_RATE_HTML } from '../src/lib/heartRateHtml';
import { PULSE_ESTIMATOR_JS } from '../src/lib/pulseEstimatorSource';

declare const __dirname: string;
const fs = require('fs');
const path = require('path');
const { render } = require('../scripts/sync-pulse-estimator.js');

const estimator = new Function(
  `${PULSE_ESTIMATOR_JS}; return { createPulseSession, createPulseFaceTracker, readFaceColour, PULSE_MODES };`,
)() as {
  createPulseSession: (options: any) => { push: (...args: any[]) => any };
  createPulseFaceTracker: () => {
    update: (landmarks: any, t: number, spentMs: number) => void;
    current: (t: number) => any;
    nextDelay: () => number;
  };
  readFaceColour: (ctx: any, width: number, height: number, landmarks: any) => { covered: boolean };
  PULSE_MODES: Record<string, { measureSeconds: number }>;
};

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
    (node) =>
      typeof node.props?.onPress === 'function' && texts({ root: node } as any).includes(label),
  )[0];
  await act(async () => {
    await button.props.onPress();
  });
};
const mounted: renderer.ReactTestRenderer[] = [];
const mount = async () => {
  let tree!: renderer.ReactTestRenderer;
  await act(async () => {
    tree = renderer.create(
      <ThemeProvider>
        <HeartRateScreen />
      </ThemeProvider>,
    );
  });
  mounted.push(tree);
  return tree;
};

afterEach(async () => {
  await act(async () => {
    mounted.splice(0).forEach((tree) => tree.unmount());
  });
});

beforeEach(() => {
  mockWebView.props = null;
  mockWebView.commands = [];
  Object.keys(mockStorage).forEach((key) => delete mockStorage[key]);
});

describe('embedded estimator', () => {
  const webFile = path.join(__dirname, '..', '..', 'web', 'src', 'utils', 'pulseEstimator.js');

  (fs.existsSync(webFile) ? test : test.skip)('is the current copy of the website estimator', () => {
    const generated = render(fs.readFileSync(webFile, 'utf8'));
    const current = fs
      .readFileSync(path.join(__dirname, '..', 'src', 'lib', 'pulseEstimatorSource.ts'), 'utf8')
      .replace(/\r\n/g, '\n');
    // Out of date? Run: node scripts/sync-pulse-estimator.js
    expect(current).toBe(generated);
  });

  test('measures a fingertip pulse', () => {
    const session = estimator.createPulseSession({ mode: 'finger' });
    let state: any;
    for (let i = 0; i < 30 * 40 && !state?.done; i++) {
      const t = i / 30;
      const x = (t % (60 / 66)) / (60 / 66);
      const p = Math.exp(-((x - 0.2) ** 2) / 0.0072) + 0.4 * Math.exp(-((x - 0.48) ** 2) / 0.0098);
      state = session.push(i * (1000 / 30), 210 * (1 - 0.005 * p), 60 * (1 - 0.01 * p), 20);
    }
    expect(state.result.bpm).toBeGreaterThanOrEqual(65);
    expect(state.result.bpm).toBeLessThanOrEqual(67);
  });

  test('a scan without a fingertip ends by itself, saying so', () => {
    const session = estimator.createPulseSession({ mode: 'finger' });
    let state: any;
    for (let t = 0; t < 120000 && !state?.done; t += 33) state = session.push(t, 120, 125, 130, false);
    expect(state.done).toBe(true);
    expect(state.result).toBeNull();
    expect(state.reason).toBe('no-contact');
  });

  test('face: bluish light still counts as a face, and the areas hold still', () => {
    const marks = (dx = 0) => {
      const points = Array.from({ length: 478 }, () => ({ x: 0.5 + dx, y: 0.5 }));
      points[33] = { x: 0.4 + dx, y: 0.42 };
      points[263] = { x: 0.6 + dx, y: 0.42 };
      points[10] = { x: 0.5 + dx, y: 0.2 };
      points[152] = { x: 0.5 + dx, y: 0.78 };
      return points;
    };
    const ctx = {
      getImageData: (_x: number, _y: number, w: number, h: number) => {
        const data = new Uint8ClampedArray(w * h * 4);
        for (let i = 0; i < data.length; i += 4) {
          data[i] = 96; // skin under a screen's light: more blue than red
          data[i + 1] = 104;
          data[i + 2] = 132;
          data[i + 3] = 255;
        }
        return { data };
      },
    };
    const colour = estimator.readFaceColour(ctx, 320, 240, marks());
    expect(colour.covered).toBe(true);
    const tracker = estimator.createPulseFaceTracker();
    const first = marks();
    tracker.update(first, 1000, 60);
    tracker.update(marks(0.001), 1300, 60); // the detector's own tremble
    expect(tracker.current(1310)).toBe(first);
    tracker.update(null, 1600, 60); // one miss
    expect(tracker.current(1610)).toBe(first);
    expect(tracker.nextDelay()).toBeGreaterThanOrEqual(4 * 55); // most of the time is left for the camera
  });

  test('the screen counts down the same seconds as the estimator', () => {
    expect(MEASURE_SECONDS.finger).toBe(estimator.PULSE_MODES.finger.measureSeconds);
    expect(MEASURE_SECONDS.face).toBe(estimator.PULSE_MODES.face.measureSeconds);
  });
});

test('the camera page script parses and embeds the estimator', () => {
  const script = HEART_RATE_HTML.split('<script>')[1].split('</script>')[0];
  expect(() => parse(script, { sourceType: 'script', allowReturnOutsideFunction: false })).not.toThrow();
  expect(script).toContain('function createPulseSession');
  expect(script).toContain('window.__hrHandle');
  // The page uses the estimator's frame loop (a scan can't hang when the
  // WebView stops reporting frames) and its flash and exposure care.
  expect(script).toContain('frameLoop = createPulseFrameLoop(video');
  expect(script).toContain('createPulseCamera(how.track');
  expect(script).not.toContain('requestAnimationFrame');
  // Camera calls that never answer can't hold the start.
  expect(script).toContain('pulseWithin(navigator.mediaDevices.enumerateDevices()');
  expect(script).toContain('pulseWithin(turnOnTorch(track)');
  // Face mode: the tracker paces the detector and keeps the areas steady.
  expect(script).toContain('tracker = createPulseFaceTracker()');
  expect(script).toContain('setTimeout(tick, tracker.nextDelay())');
  expect(script).toContain('readFaceColour(sctx, w, h, marks)');
  expect(HEART_RATE_HTML).not.toContain('${');
});

describe('screen', () => {
  // The first render loads the whole screen; on a cold Jest cache that alone
  // can pass the default 5 s.
  jest.setTimeout(30000);

  test('fingertip: starts the camera, shows the live value and saves the result', async () => {
    const tree = await mount();
    await page({ type: 'loaded' });
    await press(tree, 'Fingertip');
    await press(tree, 'Start');
    expect(mockWebView.commands).toEqual([{ type: 'start', mode: 'finger' }]);
    await page({ type: 'ready', mode: 'finger', torch: true });
    expect(texts(tree)).toContain('Place your fingertip over the back camera and flash');
    await page({ type: 'frame', contact: true, progress: 0.5, extended: false, live: 71, quality: 0.8 });
    expect(texts(tree)).toContain('Hold still… 10 s');
    expect(texts(tree)).toContain('71');
    await page({ type: 'result', bpm: 72, quality: 0.82, mode: 'finger' });
    const shown = texts(tree);
    expect(shown).toContain('72');
    expect(shown).toContain('Normal (resting)');
    expect(shown).toContain('Strong signal');
    expect(JSON.parse(mockStorage.heartRateHistory)[0]).toMatchObject({ bpm: 72, mode: 'finger' });
    expect(mockWebView.commands[mockWebView.commands.length - 1]).toEqual({ type: 'stop' });
  });

  test('fingertip: says what to fix while scanning, and why a scan gave no reading', async () => {
    const tree = await mount();
    await page({ type: 'loaded' });
    await press(tree, 'Fingertip');
    await press(tree, 'Start');
    await page({ type: 'ready', mode: 'finger', torch: true });
    await page({ type: 'frame', contact: true, progress: 0.3, extended: false, live: null, hint: 'dark' });
    expect(texts(tree)).toContain('Cover the flash too');
    await page({ type: 'frame', contact: true, progress: 0.4, extended: false, live: null, hint: 'bright' });
    expect(texts(tree)).toContain('Lay your fingertip flat over the camera lens');
    await page({ type: 'frame', contact: true, progress: 0.7, extended: false, live: null, hint: 'still' });
    expect(texts(tree)).toContain('press lightly and keep still');
    // The fingertip slipped off for a moment: the count goes on.
    await page({ type: 'frame', contact: true, away: true, progress: 0.75, extended: false, live: null, hint: null });
    expect(texts(tree)).toContain('Keep your fingertip on the camera');
    expect(texts(tree)).not.toContain('press lightly and keep still');
    await page({ type: 'no-result', mode: 'finger', torch: true, reason: 'dark' });
    expect(texts(tree)).toContain('Not enough light came through your finger');
    expect(mockWebView.commands[mockWebView.commands.length - 1]).toEqual({ type: 'stop' });

    await press(tree, 'Start');
    await page({ type: 'ready', mode: 'finger', torch: true });
    await page({ type: 'no-result', mode: 'finger', torch: true, reason: 'no-contact' });
    expect(texts(tree)).toContain('No fingertip was found on the camera');

    await press(tree, 'Start');
    await page({ type: 'ready', mode: 'finger', torch: true });
    await page({ type: 'no-result', mode: 'finger', torch: true, reason: 'bright' });
    expect(texts(tree)).toContain('The light washed out the picture');

    await press(tree, 'Start');
    await page({ type: 'ready', mode: 'finger', torch: false });
    await page({ type: 'no-result', mode: 'finger', torch: false, reason: 'unsteady' });
    expect(texts(tree)).toContain("The flash couldn't be turned on");

    await press(tree, 'Start');
    await page({ type: 'ready', mode: 'finger', torch: true });
    await page({ type: 'no-result', mode: 'finger', torch: true, reason: 'no-picture' });
    expect(texts(tree)).toContain("The camera didn't give a picture");
  });

  test('face: remembered mode, tracking states and the no-result advice', async () => {
    mockStorage.heartRateMode = 'face';
    const tree = await mount();
    await page({ type: 'loaded' });
    await press(tree, 'Start');
    expect(mockWebView.commands).toEqual([{ type: 'start', mode: 'face' }]);
    await page({ type: 'ready', mode: 'face', torch: false });
    expect(texts(tree)).toContain('Getting face tracking ready…');
    await page({ type: 'tracking', tracking: 'landmarks' });
    await page({ type: 'frame', contact: false, progress: 0, tip: 'closer' });
    expect(texts(tree)).toContain('Move a little closer to the camera');
    await page({ type: 'frame', contact: false, progress: 0, tip: 'bright' });
    expect(texts(tree)).toContain('Too much light on your face');
    await page({ type: 'frame', contact: false, progress: 0, tip: 'dark' });
    expect(texts(tree)).toContain('Your face is too dark');
    await page({ type: 'frame', contact: true, progress: 0.1, extended: false, live: null });
    expect(texts(tree)).toContain(`Hold still and breathe normally… ${Math.ceil(MEASURE_SECONDS.face * 0.9)} s`);
    // What to fix shows while the face is being measured, and a moment out of view says so.
    await page({ type: 'frame', contact: true, progress: 0.3, extended: false, live: null, hint: 'dark' });
    expect(texts(tree)).toContain('Your face is quite dark');
    await page({ type: 'frame', contact: true, progress: 0.5, extended: false, live: null, hint: 'still' });
    expect(texts(tree)).toContain('Keep your head still');
    await page({ type: 'frame', contact: true, away: true, progress: 0.5, extended: false, live: null, hint: 'still' });
    expect(texts(tree)).toContain('Keep your face in view');
    expect(texts(tree)).not.toContain('Keep your head still');
    await page({ type: 'no-result', mode: 'face', torch: false });
    expect(texts(tree)).toContain('keep your head still');
    await press(tree, 'Start');
    await page({ type: 'ready', mode: 'face', torch: false });
    await page({ type: 'no-result', mode: 'face', torch: false, reason: 'dark' });
    expect(texts(tree)).toContain("There wasn't enough light on your face");
    await press(tree, 'Start');
    await page({ type: 'ready', mode: 'face', torch: false });
    await page({ type: 'no-result', mode: 'face', torch: false, reason: 'no-contact' });
    expect(texts(tree)).toContain('No face was found');
  });

  test('defaults to Face on iPhone; switching is saved and not possible while measuring', async () => {
    const tree = await mount(); // the jest preset runs as iOS
    await page({ type: 'loaded' });
    await press(tree, 'Fingertip');
    expect(mockStorage.heartRateMode).toBe('finger');
    await press(tree, 'Face');
    expect(mockStorage.heartRateMode).toBe('face');
    await press(tree, 'Start');
    expect(mockWebView.commands).toEqual([{ type: 'start', mode: 'face' }]);
    const fingerButton = tree.root.findAll(
      (node) => node.props?.accessibilityRole === 'radio' && texts({ root: node } as any).includes('Fingertip'),
    )[0];
    expect(fingerButton.props.disabled).toBe(true);
  });
});
