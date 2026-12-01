// On-device expression detection: the classifier copy that runs inside the
// detector WebView, the page around it, and the hidden WebView component.
import fs from 'fs';
import path from 'path';
import React from 'react';
import renderer, { act } from 'react-test-renderer';

const mockWebView: { props: any; commands: any[] } = { props: null, commands: [] };

jest.mock('react-native-webview', () => {
  const ReactActual = require('react');
  const WebView = ReactActual.forwardRef((props: any, ref: any) => {
    mockWebView.props = props;
    ReactActual.useImperativeHandle(ref, () => ({
      injectJavaScript: (js: string) => {
        const match = js.match(/window\.__exprHandle\((.*)\); true;$/);
        if (match) mockWebView.commands.push(JSON.parse(match[1]));
      },
    }));
    return null;
  });
  return { WebView };
});

import { EXPRESSION_CLASSIFIER_JS } from '../src/lib/expressionClassifierSource';
import { EXPRESSION_DETECTOR_HTML } from '../src/lib/expressionDetectorHtml';
import ExpressionDetector from '../src/components/ExpressionDetector';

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
  `${EXPRESSION_CLASSIFIER_JS}; return { createExpressionClassifier, blendshapeMap, poseFromLandmarks };`,
)() as {
  createExpressionClassifier: () => Classifier;
  blendshapeMap: (categories: any) => Record<string, number>;
  poseFromLandmarks: (landmarks: any) => { reliable: boolean };
};

const STEP = 1000 / 15;
const REST = {
  mouthSmileLeft: 0.03,
  mouthSmileRight: 0.04,
  jawOpen: 0.02,
  browInnerUp: 0.08,
  browDownLeft: 0.12,
  browDownRight: 0.12,
  eyeSquintLeft: 0.15,
  eyeSquintRight: 0.15,
  mouthPressLeft: 0.1,
  mouthPressRight: 0.1,
  mouthShrugLower: 0.1,
};

function run(classifier: Classifier, clock: { t: number }, ms: number, shapes: any) {
  const changes: { t: number; label: string | null; expression: string }[] = [];
  const end = clock.t + ms;
  while (clock.t < end) {
    const value = typeof shapes === 'function' ? shapes(clock.t) : shapes;
    const frame = value === null ? null : { blendshapes: { ...REST, ...value }, pose: { reliable: true } };
    const out = classifier.update(frame, clock.t);
    if (out.changed) changes.push({ t: clock.t, label: out.label, expression: out.expression });
    clock.t += STEP;
  }
  return changes;
}

describe('classifier copy used by the detector page', () => {
  it('is the website classifier word for word', () => {
    // Only checkable in the full workspace, where web/ sits next to the app.
    const webFile = path.resolve(__dirname, '../../web/src/utils/expressionClassifier.js');
    if (!fs.existsSync(webFile)) return;
    const web = fs.readFileSync(webFile, 'utf8').replace(/\r\n/g, '\n').replace(/^export /gm, '').trim();
    expect(EXPRESSION_CLASSIFIER_JS.trim()).toBe(web);
  });

  it('labels a smile, speech and a relaxed face quickly', () => {
    const classifier = classifierApi.createExpressionClassifier();
    const clock = { t: 0 };
    expect(run(classifier, clock, 1000, {}).map((c) => c.label)).toEqual(['Neutral']);

    const smileAt = clock.t;
    const smile = run(classifier, clock, 1000, { mouthSmileLeft: 0.75, mouthSmileRight: 0.75 });
    expect(smile.map((c) => c.label)).toEqual(['Smiling']);
    expect(smile[0].t - smileAt).toBeLessThanOrEqual(400);

    run(classifier, clock, 1500, {});
    const talkAt = clock.t;
    const talk = run(classifier, clock, 2000, (t: number) => ({
      jawOpen: 0.04 + 0.26 * (0.5 + 0.5 * Math.sin((2 * Math.PI * 3 * t) / 1000)),
    }));
    expect(talk.map((c) => c.label)).toEqual(['Speaking']);
    expect(talk[0].t - talkAt).toBeLessThanOrEqual(1100);
  });

  it('keeps the last label instead of reporting an empty frame as Neutral', () => {
    const classifier = classifierApi.createExpressionClassifier();
    const clock = { t: 0 };
    run(classifier, clock, 1000, {});
    run(classifier, clock, 1000, { mouthSmileLeft: 0.75, mouthSmileRight: 0.75 });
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

describe('ExpressionDetector', () => {
  const page = (event: Record<string, unknown>) =>
    act(async () => {
      mockWebView.props.onMessage({ nativeEvent: { data: JSON.stringify(event) } });
    });

  beforeEach(() => {
    mockWebView.props = null;
    mockWebView.commands = [];
  });

  it('starts the camera once the page loads and forwards expressions', async () => {
    const onExpression = jest.fn();
    let tree!: renderer.ReactTestRenderer;
    await act(async () => {
      tree = renderer.create(<ExpressionDetector active onExpression={onExpression} />);
    });
    expect(mockWebView.commands).toEqual([]);
    await page({ type: 'loaded' });
    expect(mockWebView.commands).toEqual([{ type: 'start' }]);

    await page({ type: 'expression', label: 'Smiling', expression: 'none', emoji: '😄', confidence: 0.8 });
    expect(onExpression).toHaveBeenCalledWith({
      label: 'Smiling',
      expression: 'none',
      emoji: '😄',
      confidence: 0.8,
    });

    // Inactive (app in the background, a call, another screen): camera off.
    await act(async () => {
      tree.update(<ExpressionDetector active={false} onExpression={onExpression} />);
    });
    expect(mockWebView.commands[mockWebView.commands.length - 1]).toEqual({ type: 'stop' });
    await act(async () => tree.unmount());
  });

  it('reports a page that cannot run the model', async () => {
    const onUnavailable = jest.fn();
    let tree!: renderer.ReactTestRenderer;
    await act(async () => {
      tree = renderer.create(
        <ExpressionDetector active onExpression={jest.fn()} onUnavailable={onUnavailable} />,
      );
    });
    await page({ type: 'unsupported', message: 'WebAssembly is not available' });
    expect(onUnavailable).toHaveBeenCalledWith('WebAssembly is not available');
    await act(async () => tree.unmount());
  });

  it('restarts the camera after another app took it', async () => {
    jest.useFakeTimers();
    try {
      let tree!: renderer.ReactTestRenderer;
      await act(async () => {
        tree = renderer.create(<ExpressionDetector active onExpression={jest.fn()} />);
      });
      await page({ type: 'loaded' });
      await page({ type: 'camera-ended' });
      await act(async () => {
        jest.advanceTimersByTime(1600);
      });
      expect(mockWebView.commands.filter((c) => c.type === 'start')).toHaveLength(2);
      await act(async () => tree.unmount());
    } finally {
      jest.useRealTimers();
    }
  });
});
