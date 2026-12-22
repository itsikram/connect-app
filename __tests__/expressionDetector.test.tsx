// On-device expression detection: the classifier copy that runs inside the
// detector WebView, the page around it, and the hidden WebView component.
import React from 'react';
import renderer, { act } from 'react-test-renderer';

type MockPage = { props: any; commands: any[]; mounted: boolean };
const mockPages: MockPage[] = [];
let mockCallBusy = false;

jest.mock('react-native-webview', () => {
  const ReactActual = require('react');
  const WebView = ReactActual.forwardRef((props: any, ref: any) => {
    const pageRef = ReactActual.useRef(null);
    if (!pageRef.current) {
      pageRef.current = { props, commands: [], mounted: true };
      mockPages.push(pageRef.current);
    }
    pageRef.current.props = props;
    ReactActual.useEffect(
      () => () => {
        pageRef.current.mounted = false;
      },
      [],
    );
    ReactActual.useImperativeHandle(ref, () => ({
      injectJavaScript: (js: string) => {
        const match = js.match(/window\.__exprHandle\((.*)\); true;$/);
        if (match) pageRef.current.commands.push(JSON.parse(match[1]));
      },
    }));
    return null;
  });
  return { WebView };
});

const mockStorage = new Map<string, string>();
jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: {
    getItem: jest.fn(async (key: string) => mockStorage.get(key) ?? null),
    setItem: jest.fn(async (key: string, value: string) => void mockStorage.set(key, value)),
    removeItem: jest.fn(async (key: string) => void mockStorage.delete(key)),
  },
}));
jest.mock('../src/lib/callSession', () => ({ isCallBusy: () => mockCallBusy }));

import { EXPRESSION_CLASSIFIER_JS } from '../src/lib/expressionClassifierSource';
import { EXPRESSION_DETECTOR_HTML } from '../src/lib/expressionDetectorHtml';
import { FACE_MODEL_JS } from '../src/lib/faceModelPage';
import { MOOD_ENGINE_JS } from '../src/lib/moodEnginePage';
import { FACE_PROFILE_KEY } from '../src/lib/faceProfile';
import { averageFace } from './helpers/averageFaces';
import { AppState, DeviceEventEmitter } from 'react-native';
import ExpressionDetector, {
  CAMERA_RESTART_DELAYS_MS,
  IDLE_UNMOUNT_MS,
  __resetExpressionDetectorForTests,
  pauseExpressionDetector,
} from '../src/components/ExpressionDetector';

type Classifier = {
  update: (frame: any, now: number) => {
    label: string | null;
    expression: string;
    changed: boolean;
    face: boolean;
  };
  reset: () => void;
};

const classifierApi = new Function(
  `${EXPRESSION_CLASSIFIER_JS}; return { createExpressionClassifier };`,
)() as { createExpressionClassifier: () => Classifier };

declare const __dirname: string;
const testDir = __dirname;

const STEP = 1000 / 15;

function run(classifier: Classifier, clock: { t: number }, ms: number, frameAt: any) {
  const changes: { t: number; label: string | null; expression: string }[] = [];
  const end = clock.t + ms;
  while (clock.t < end) {
    const out = classifier.update(typeof frameAt === 'function' ? frameAt(clock.t) : frameAt, clock.t);
    if (out.changed) changes.push({ t: clock.t, label: out.label, expression: out.expression });
    clock.t += STEP;
  }
  return changes;
}

describe('classifier copy used by the detector page', () => {
  it('is the website classifier word for word', () => {
    // Node built-ins (Jest runs on Node; the app's tsconfig has no Node types).
    const fs = require('fs');
    const path = require('path');
    // Only checkable in the full workspace, where web/ sits next to the app.
    const webFile = path.resolve(testDir, '../../web/src/utils/expressionClassifier.js');
    if (!fs.existsSync(webFile)) return;
    const web = fs.readFileSync(webFile, 'utf8').replace(/\r\n/g, '\n').replace(/^export /gm, '').trim();
    expect(EXPRESSION_CLASSIFIER_JS.trim()).toBe(web);
  });

  it('names every mood of a clear face quickly', () => {
    for (const label of ['Smiling', 'Surprised', 'Fear', 'Angry', 'Sad', 'Disgust']) {
      const classifier = classifierApi.createExpressionClassifier();
      const clock = { t: 0 };
      expect(run(classifier, clock, 2500, averageFace()).map((c) => c.label)).toEqual(['Neutral']);
      const madeAt = clock.t;
      const seen = run(classifier, clock, 1500, averageFace(label));
      expect(seen.map((c) => c.label)).toEqual([label]);
      expect(seen[0].t - madeAt).toBeLessThanOrEqual(500);
    }
  });

  it('sees speech within about a second', () => {
    const classifier = classifierApi.createExpressionClassifier();
    const clock = { t: 0 };
    run(classifier, clock, 2500, averageFace());
    const talkAt = clock.t;
    const talk = run(classifier, clock, 2000, (t: number) =>
      averageFace('Neutral', { shapes: { jawOpen: 0.04 + 0.26 * (0.5 + 0.5 * Math.sin((2 * Math.PI * 3 * t) / 1000)) } }),
    );
    expect(talk.map((c) => c.label)).toEqual(['Speaking']);
    expect(talk[0].t - talkAt).toBeLessThanOrEqual(1100);
  });

  it('keeps the last label instead of reporting an empty frame as Neutral', () => {
    const classifier = classifierApi.createExpressionClassifier();
    const clock = { t: 0 };
    run(classifier, clock, 2500, averageFace());
    run(classifier, clock, 1000, averageFace('Smiling'));
    expect(run(classifier, clock, 3000, null)).toEqual([]);
    expect(classifier.update(null, clock.t)).toMatchObject({ label: 'Smiling', face: false });
  });
});

describe('detector page', () => {
  const scripts = [...EXPRESSION_DETECTOR_HTML.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(
    (match) => match[1],
  );

  it('embeds the classifier and fills in every placeholder', () => {
    expect(scripts).toHaveLength(2);
    expect(scripts[0]).toContain('function createExpressionClassifier');
    expect(scripts[0]).toContain('function createFaceModel');
    // The engine of the Emotion detector screen, not a copy of it.
    expect(scripts[0]).toContain('function createMoodEngine');
    expect(scripts[1]).toContain('createMoodEngine(');
    expect(EXPRESSION_DETECTOR_HTML).not.toContain('${');
    expect(EXPRESSION_DETECTOR_HTML).toContain("var VERSION = '0.10.22-rc.20250304'");
  });

  it('has page scripts that parse', () => {
    // import() is valid in a classic script; Function() cannot parse it here.
    for (const script of scripts) {
      expect(() => new Function(script.replace(/\bimport\(/g, 'Promise.resolve('))).not.toThrow();
    }
  });
});

// Runs the detector page's own script against a fake browser.
function loadPageScript(importModel: (url: string) => Promise<any>) {
  const posted: any[] = [];
  const requests: { constraints: any; resolve: (s: any) => void; reject: (e: any) => void }[] = [];
  const video: any = { srcObject: null, readyState: 0, videoWidth: 0, currentTime: 0, play: () => Promise.resolve() };
  const win: any = {
    ReactNativeWebView: { postMessage: (message: string) => posted.push(JSON.parse(message)) },
    addEventListener: () => {},
  };
  const doc: any = { hidden: false, getElementById: () => video };
  const nav: any = {
    mediaDevices: {
      getUserMedia: (constraints: any) =>
        new Promise((resolve, reject) => requests.push({ constraints, resolve, reject })),
    },
  };
  const pageScript = [...EXPRESSION_DETECTOR_HTML.matchAll(/<script>([\s\S]*?)<\/script>/g)][1][1];
  const sharedModel = FACE_MODEL_JS.replace(/\bimport\(/g, '__import(');
  // Timers wait until the test lets them run.
  let timers: (() => void)[] = [];
  const setTimer = (fn: () => void) => timers.push(fn);
  new Function(
    'window',
    'document',
    'navigator',
    'setTimeout',
    'clearTimeout',
    '__import',
    `${EXPRESSION_CLASSIFIER_JS}\n${sharedModel}\n${MOOD_ENGINE_JS}\n${pageScript}`,
  )(win, doc, nav, setTimer, () => {}, importModel);
  const command = (type: string) => win.__exprHandle({ type });
  const runTimers = () => {
    const due = timers;
    timers = [];
    due.forEach((fn) => fn());
  };
  return { posted, requests, video, command, runTimers };
}

const fakeStream = () => {
  const track = { stop: jest.fn(), addEventListener: jest.fn() };
  return { track, getTracks: () => [track], getVideoTracks: () => [track] };
};
const flush = async () => {
  for (let i = 0; i < 10; i += 1) await Promise.resolve();
};

describe('detector page script', () => {
  it('asks for the camera only, never the microphone, and once at a time', async () => {
    const page = loadPageScript(() => new Promise(() => {}));
    page.command('start');
    page.command('start');
    expect(page.requests).toHaveLength(1);
    expect(page.requests[0].constraints.audio).toBe(false);
    expect(page.requests[0].constraints.video.facingMode).toBe('user');
  });

  it('closes a stream granted after it was stopped and restarted', async () => {
    const page = loadPageScript(() => new Promise(() => {}));
    page.command('start');
    page.command('stop');
    page.command('start');
    expect(page.requests).toHaveLength(2);
    const late = fakeStream();
    const current = fakeStream();
    page.requests[0].resolve(late);
    page.requests[1].resolve(current);
    await flush();
    expect(late.track.stop).toHaveBeenCalled();
    expect(current.track.stop).not.toHaveBeenCalled();
    expect(page.video.srcObject).toBe(current);
    page.command('stop');
    expect(current.track.stop).toHaveBeenCalled();
    expect(page.video.srcObject).toBeNull();
  });

  it('tries the model again before giving up, then releases the camera', async () => {
    let failModel!: (error: Error) => void;
    let loads = 0;
    const page = loadPageScript(
      () =>
        new Promise((_resolve, reject) => {
          loads += 1;
          failModel = reject;
        }),
    );
    page.command('start');
    const stream = fakeStream();
    page.requests[0].resolve(stream);
    await flush();
    // A network that dropped for a moment: twice more, each after a wait.
    for (const attempt of [1, 2]) {
      expect(loads).toBe(attempt);
      failModel(new Error('offline'));
      await flush();
      expect(stream.track.stop).not.toHaveBeenCalled();
      expect(page.posted.some((message) => message.type === 'unsupported')).toBe(false);
      page.runTimers();
      await flush();
    }
    expect(loads).toBe(3);
    failModel(new Error('offline'));
    await flush();
    expect(stream.track.stop).toHaveBeenCalled();
    expect(page.posted).toContainEqual({ type: 'unsupported', message: 'offline' });
  });

  it('does not try the model again for a chat that was left meanwhile', async () => {
    let failModel!: (error: Error) => void;
    let loads = 0;
    const page = loadPageScript(
      () =>
        new Promise((_resolve, reject) => {
          loads += 1;
          failModel = reject;
        }),
    );
    page.command('start');
    await flush();
    failModel(new Error('offline'));
    await flush();
    page.command('stop');
    page.runTimers();
    await flush();
    expect(loads).toBe(1);
    expect(page.posted.some((message) => message.type === 'unsupported')).toBe(false);
  });
});

describe('ExpressionDetector', () => {
  let appStateListener: ((state: string) => void) | null = null;
  const current = () => mockPages.filter((p) => p.mounted).slice(-1)[0];
  const page = (event: Record<string, unknown>, target: MockPage = current()) =>
    act(async () => {
      target.props.onMessage({ nativeEvent: { data: JSON.stringify(event) } });
    });
  const lastCommand = (target: MockPage = current()) =>
    target.commands[target.commands.length - 1];
  const render = async (element: React.ReactElement) => {
    let tree!: renderer.ReactTestRenderer;
    await act(async () => {
      tree = renderer.create(element);
    });
    return tree;
  };
  const setCallBusy = (busy: boolean) =>
    act(async () => {
      mockCallBusy = busy;
      DeviceEventEmitter.emit('communication-session-active', busy);
    });
  const setAppState = (state: string) =>
    act(async () => {
      appStateListener?.(state);
    });

  beforeAll(() => {
    Object.defineProperty(AppState, 'currentState', { get: () => 'active', configurable: true });
  });

  beforeEach(() => {
    mockPages.length = 0;
    mockCallBusy = false;
    mockStorage.clear();
    __resetExpressionDetectorForTests();
    (AppState.addEventListener as jest.Mock).mockImplementation((_type: string, listener: any) => {
      appStateListener = listener;
      return { remove: jest.fn() };
    });
  });

  it('starts the camera once the page loads and forwards expressions', async () => {
    const onExpression = jest.fn();
    const tree = await render(<ExpressionDetector active onExpression={onExpression} />);
    expect(current().commands).toEqual([]);
    await page({ type: 'loaded' });
    expect(current().commands).toEqual([{ type: 'start' }]);

    await page({ type: 'expression', label: 'Smiling', expression: 'none', emoji: 'S', confidence: 0.8 });
    expect(onExpression).toHaveBeenCalledWith({
      label: 'Smiling',
      expression: 'none',
      emoji: 'S',
      confidence: 0.8,
      maybe: false,
      text: 'Smiling',
      reaction: '',
    });

    // A mood it only leans to, as the Emotion detector screen names it.
    await page({
      type: 'expression',
      label: 'Sad',
      expression: 'none',
      emoji: 'D',
      confidence: 0.62,
      maybe: true,
      text: 'Maybe sad',
      reaction: 'D',
    });
    expect(onExpression).toHaveBeenLastCalledWith({
      label: 'Sad',
      expression: 'none',
      emoji: 'D',
      confidence: 0.62,
      maybe: true,
      text: 'Maybe sad',
      reaction: 'D',
    });

    // Inactive (app in the background, a call, another screen): camera off.
    await act(async () => {
      tree.update(<ExpressionDetector active={false} onExpression={onExpression} />);
    });
    expect(lastCommand()).toEqual({ type: 'stop' });
    await act(async () => tree.unmount());
  });

  it('tells the page what the person taught about their face, once', async () => {
    const profile = { version: 1, at: 5, faces: { Neutral: [0.1] } };
    mockStorage.set(FACE_PROFILE_KEY, JSON.stringify(profile));
    const tree = await render(<ExpressionDetector active onExpression={jest.fn()} />);
    await page({ type: 'loaded' });
    expect(current().commands).toEqual([{ type: 'start' }, { type: 'profile', profile }]);
    await setCallBusy(true);
    await setCallBusy(false);
    expect(current().commands.filter((c) => c.type === 'profile')).toHaveLength(1);

    // Forgotten on the emotion detector screen meanwhile.
    mockStorage.clear();
    await setCallBusy(true);
    await setCallBusy(false);
    expect(lastCommand()).toEqual({ type: 'profile', profile: null });
    await act(async () => tree.unmount());
  });

  it('gives the camera to a call and takes it back afterwards', async () => {
    const onExpression = jest.fn();
    const tree = await render(<ExpressionDetector active onExpression={onExpression} />);
    await page({ type: 'loaded' });
    await setCallBusy(true);
    expect(lastCommand()).toEqual({ type: 'stop' });
    // An expression still in flight from the page is not passed on mid-call.
    await page({ type: 'expression', label: 'Sad', expression: 'none', emoji: 'S', confidence: 0.5 });
    expect(onExpression).not.toHaveBeenCalled();
    await setCallBusy(false);
    expect(lastCommand()).toEqual({ type: 'start' });
    await act(async () => tree.unmount());
  });

  it('does not load the page at all while a call runs', async () => {
    mockCallBusy = true;
    const tree = await render(<ExpressionDetector active onExpression={jest.fn()} />);
    expect(mockPages).toHaveLength(0);
    await setCallBusy(false);
    expect(current()).toBeTruthy();
    await page({ type: 'loaded' });
    expect(lastCommand()).toEqual({ type: 'start' });
    await act(async () => tree.unmount());
  });

  it('stops in the background and while paused for the photo camera', async () => {
    const tree = await render(<ExpressionDetector active onExpression={jest.fn()} />);
    await page({ type: 'loaded' });
    await setAppState('background');
    expect(lastCommand()).toEqual({ type: 'stop' });
    await setAppState('active');
    expect(lastCommand()).toEqual({ type: 'start' });

    let resume!: () => void;
    await act(async () => {
      resume = pauseExpressionDetector('photo');
    });
    expect(lastCommand()).toEqual({ type: 'stop' });
    await act(async () => {
      resume();
      resume(); // twice is harmless
    });
    expect(lastCommand()).toEqual({ type: 'start' });
    await act(async () => tree.unmount());
  });

  it('runs one detector at a time', async () => {
    const first = await render(<ExpressionDetector active onExpression={jest.fn()} />);
    const firstPage = current();
    await page({ type: 'loaded' }, firstPage);
    const second = await render(<ExpressionDetector active onExpression={jest.fn()} />);
    expect(lastCommand(firstPage)).toEqual({ type: 'stop' });
    await page({ type: 'loaded' });
    expect(lastCommand()).toEqual({ type: 'start' });
    // The newer one goes away: the first takes the camera back.
    await act(async () => second.unmount());
    expect(lastCommand(firstPage)).toEqual({ type: 'start' });
    await act(async () => first.unmount());
  });

  it('drops the page after a while without detection', async () => {
    jest.useFakeTimers();
    try {
      const tree = await render(<ExpressionDetector active onExpression={jest.fn()} />);
      await page({ type: 'loaded' });
      await act(async () => {
        tree.update(<ExpressionDetector active={false} onExpression={jest.fn()} />);
      });
      await act(async () => {
        jest.advanceTimersByTime(IDLE_UNMOUNT_MS + 10);
      });
      expect(current()).toBeUndefined();
      await act(async () => {
        tree.update(<ExpressionDetector active onExpression={jest.fn()} />);
      });
      expect(current()).toBeTruthy();
      await act(async () => tree.unmount());
    } finally {
      jest.useRealTimers();
    }
  });

  it('reports a page that cannot run the model, and skips the page for a while after', async () => {
    const onUnavailable = jest.fn();
    const tree = await render(
      <ExpressionDetector active onExpression={jest.fn()} onUnavailable={onUnavailable} />,
    );
    await page({ type: 'unsupported', message: 'WebAssembly is not available' });
    expect(onUnavailable).toHaveBeenCalledTimes(1);
    expect(onUnavailable).toHaveBeenCalledWith('WebAssembly is not available');
    await act(async () => tree.unmount());

    // The next chat falls back at once instead of loading the model again.
    mockPages.length = 0;
    const again = jest.fn();
    const next = await render(
      <ExpressionDetector active onExpression={jest.fn()} onUnavailable={again} />,
    );
    expect(again).toHaveBeenCalledWith('WebAssembly is not available');
    expect(mockPages).toHaveLength(0);
    await act(async () => next.unmount());
  });

  it('restarts the camera after another app took it, but not forever', async () => {
    jest.useFakeTimers();
    try {
      const tree = await render(<ExpressionDetector active onExpression={jest.fn()} />);
      await page({ type: 'loaded' });
      for (const delay of CAMERA_RESTART_DELAYS_MS) {
        await page({ type: 'camera-ended' });
        await act(async () => {
          jest.advanceTimersByTime(delay + 10);
        });
      }
      const starts = current().commands.filter((c) => c.type === 'start').length;
      expect(starts).toBe(1 + CAMERA_RESTART_DELAYS_MS.length);
      await page({ type: 'camera-ended' });
      await act(async () => {
        jest.advanceTimersByTime(30000);
      });
      expect(current().commands.filter((c) => c.type === 'start')).toHaveLength(starts);
      await act(async () => tree.unmount());
    } finally {
      jest.useRealTimers();
    }
  });

  it('does not ask for a denied camera again in the same chat', async () => {
    const onCameraError = jest.fn();
    const tree = await render(
      <ExpressionDetector active onExpression={jest.fn()} onCameraError={onCameraError} />,
    );
    await page({ type: 'loaded' });
    await page({ type: 'camera-error', name: 'NotAllowedError', message: 'denied' });
    expect(onCameraError).toHaveBeenCalledWith('NotAllowedError', 'denied');
    await setAppState('background');
    await setAppState('active');
    expect(current().commands.filter((c) => c.type === 'start')).toHaveLength(1);
    await act(async () => tree.unmount());
  });
});
