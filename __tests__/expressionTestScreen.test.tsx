// Menu → Expression test: the visible detector page and the screen around it.
import React from 'react';
import renderer, { act } from 'react-test-renderer';

const mockWebView: { props: any; commands: any[] } = { props: null, commands: [] };
const mockFocus = { focused: true };
const mockPermission = { granted: true, canAskAgain: true };

jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: { getItem: jest.fn(async () => null), setItem: jest.fn(async () => {}) },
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
import ExpressionTestScreen, { EMOTION_THRESHOLDS } from '../src/screens/ExpressionTestScreen';
import { EXPRESSION_LAB_HTML } from '../src/lib/expressionLabHtml';
import { EXPRESSION_CLASSIFIER_JS } from '../src/lib/expressionClassifierSource';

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
  confidence: 0.71,
  face: true,
  reliable: true,
  emotion: 'Smiling',
  scores: { Smiling: 0.71, Surprised: 0, Fear: 0, Angry: 0, Sad: 0, Disgust: 0 },
  features: { smile: 0.71, jawOpen: 0.02 },
  speaking: false,
  laughing: false,
  jawTransitions: 0,
  jawAmplitude: 0.01,
  candidate: 'Smiling',
  candidateExpression: 'none',
  pendingMs: 0,
  fps: 14.8,
  ms: 23,
  delegate: 'GPU',
};

jest.setTimeout(30000);

beforeEach(() => {
  mockWebView.props = null;
  mockWebView.commands = [];
  mockFocus.focused = true;
  mockPermission.granted = true;
});

describe('expression test page', () => {
  const scripts = [...EXPRESSION_LAB_HTML.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]);

  it('embeds the shared classifier and fills in every placeholder', () => {
    expect(scripts).toHaveLength(2);
    expect(scripts[0]).toContain('function createExpressionClassifier');
    expect(scripts[0]).toContain('function inspect()');
    expect(EXPRESSION_LAB_HTML).not.toContain('${');
    expect(EXPRESSION_LAB_HTML).toMatch(/var VERSION = '\d/);
  });

  it('has page scripts that parse', () => {
    for (const script of scripts) {
      expect(() => new Function(script.replace(/\bimport\(/g, 'Promise.resolve('))).not.toThrow();
    }
  });

  it('marks the same thresholds the classifier uses', () => {
    const classifier = new Function(`${EXPRESSION_CLASSIFIER_JS}; return ENTER_THRESHOLDS;`)();
    expect(EMOTION_THRESHOLDS).toEqual(classifier);
  });
});

describe('ExpressionTestScreen', () => {
  it('starts on request, shows the live label and logs changes, stops when left', async () => {
    let tree!: renderer.ReactTestRenderer;
    await act(async () => {
      tree = renderer.create(
        <ThemeProvider>
          <ExpressionTestScreen />
        </ThemeProvider>,
      );
    });
    await page({ type: 'loaded' });
    // The camera stays off until the user starts the test.
    expect(mockWebView.commands).toEqual([]);
    expect(texts(tree)).toContain('Not running');

    await press(tree, 'Start test');
    expect(mockWebView.commands).toEqual([{ type: 'start' }]);

    await page({ type: 'ready', delegate: 'GPU', width: 640, height: 480, loadMs: 2400 });
    await page(FRAME);
    await page({ type: 'expression', label: 'Smiling', expression: 'none', emoji: '😄', confidence: 0.7 });
    const shown = texts(tree);
    expect(shown).toContain('Smiling');
    expect(shown).toContain('Face found');
    expect(shown).toContain('14.8');
    expect(shown).toContain('23 ms');
    expect(shown).toContain('2.4 s');
    expect(shown).toContain('first');

    // Leaving the screen ends the test and releases the camera.
    mockFocus.focused = false;
    await act(async () => {
      tree.update(
        <ThemeProvider>
          <ExpressionTestScreen />
        </ThemeProvider>,
      );
    });
    expect(mockWebView.commands[mockWebView.commands.length - 1]).toEqual({ type: 'stop' });
    await act(async () => tree.unmount());
  });

  it('explains a model that cannot run', async () => {
    let tree!: renderer.ReactTestRenderer;
    await act(async () => {
      tree = renderer.create(
        <ThemeProvider>
          <ExpressionTestScreen />
        </ThemeProvider>,
      );
    });
    await page({ type: 'loaded' });
    await press(tree, 'Start test');
    await page({ type: 'unsupported', message: 'WebAssembly is not available' });
    expect(texts(tree)).toContain('WebAssembly is not available');
    expect(mockWebView.commands[mockWebView.commands.length - 1]).toEqual({ type: 'stop' });
    await act(async () => tree.unmount());
  });
});
