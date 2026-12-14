// Face login / registration camera panel: the scan flow around the WebView
// camera page (auto-scan, one automatic retry, results shown in place).
import React from 'react';
import renderer, { act } from 'react-test-renderer';

const mockWebView: { props: any; commands: any[] } = { props: null, commands: [] };

jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: { getItem: jest.fn(async () => null), setItem: jest.fn(async () => {}) },
}));
jest.mock('expo-camera', () => {
  // Stable across renders, like the real hook's state.
  const permission = { granted: true, canAskAgain: true };
  const request = jest.fn(async () => ({ granted: true }));
  return { useCameraPermissions: () => [permission, request] };
});
jest.mock('expo-speech', () => ({ speak: jest.fn(), stop: jest.fn() }));
jest.mock('react-native-paper', () => {
  const { Text } = require('react-native');
  return {
    Button: ({ children, onPress, disabled }: any) => (
      <Text accessibilityRole="button" onPress={disabled ? undefined : onPress}>
        {children}
      </Text>
    ),
  };
});
jest.mock('react-native-webview', () => {
  const ReactActual = require('react');
  const WebView = ReactActual.forwardRef((props: any, ref: any) => {
    mockWebView.props = props;
    ReactActual.useImperativeHandle(ref, () => ({
      injectJavaScript: (js: string) => {
        const match = js.match(/window\.__faceHandle\((.*)\); true;$/);
        if (match) mockWebView.commands.push(JSON.parse(match[1]));
      },
    }));
    return null;
  });
  return { WebView };
});
jest.mock('../src/lib/api', () => ({
  authAPI: { faceWarmup: jest.fn(async () => ({})) },
}));

import * as Speech from 'expo-speech';
import { ThemeProvider } from '../src/contexts/ThemeContext';
import FaceCapture from '../src/components/FaceCapture';
import { authAPI } from '../src/lib/api';

const wait = (ms: number) => act(async () => { await new Promise((r) => setTimeout(r, ms)); });
const page = (event: Record<string, unknown>) =>
  act(async () => {
    mockWebView.props.onMessage({ nativeEvent: { data: JSON.stringify(event) } });
  });
const texts = (tree: renderer.ReactTestRenderer) =>
  tree.root
    .findAll((node) => (node.type as unknown) === 'Text')
    .map((node) => node.children.filter((c) => typeof c === 'string').join(''));
const captures = () => mockWebView.commands.filter((c) => c.type === 'capture');
const FRAMES = Array.from({ length: 24 }, (_, i) => `data:image/jpeg;base64,frame${i}`);

const mounted: renderer.ReactTestRenderer[] = [];
const mount = async (element: React.ReactElement) => {
  let tree!: renderer.ReactTestRenderer;
  await act(async () => {
    tree = renderer.create(<ThemeProvider>{element}</ThemeProvider>);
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
  jest.clearAllMocks();
});

test('login: scans by itself, retries a missed blink once, then shows success', async () => {
  const onCapture = jest
    .fn()
    .mockResolvedValueOnce({ success: false, code: 'liveness_failed', error: 'No blink' })
    .mockResolvedValueOnce({ success: true });
  const tree = await mount(<FaceCapture mode="login" onCapture={onCapture} />);

  expect(authAPI.faceWarmup).toHaveBeenCalled();
  // The camera page is served from a secure origin so getUserMedia works.
  expect(mockWebView.props.source.baseUrl).toMatch(/^https:/);
  expect(mockWebView.props.mediaCapturePermissionGrantType).toBe('grant');
  expect(texts(tree)).toContain('Starting camera…');

  await page({ type: 'camera-ready', width: 640, height: 480 });
  expect(texts(tree)).toContain('Center your face in the oval.');
  expect(captures()).toHaveLength(0);
  await wait(800);
  expect(captures()).toEqual([{ type: 'capture', mode: 'login' }]);

  await page({ type: 'progress', value: 50 });
  expect(texts(tree)).toContain('Scanning… 50%');
  await page({ type: 'cue', mode: 'login' });
  expect(Speech.speak).toHaveBeenCalledWith('একবার চোখ পিটপিট করুন', expect.objectContaining({ language: 'bn-BD' }));

  await page({ type: 'frames', frames: FRAMES });
  expect(onCapture).toHaveBeenNthCalledWith(1, FRAMES);
  // The missed blink is retried without a tap.
  await wait(0);
  expect(captures()).toHaveLength(2);
  expect(texts(tree)).toContain("Didn't catch a blink — once more, blink when you see the eye.");

  await page({ type: 'frames', frames: FRAMES });
  await wait(0);
  expect(onCapture).toHaveBeenCalledTimes(2);
  expect(texts(tree)).toContain('Face verified');
  expect(mockWebView.commands).toContainEqual({ type: 'phase', phase: 'success' });
  // The camera is released once the face is verified.
  expect(mockWebView.commands).toContainEqual({ type: 'stop' });
});

test('register: a server refusal is shown in place and "Try again" scans again', async () => {
  const onCapture = jest.fn().mockResolvedValue({
    success: false,
    code: 'face_already_registered',
    error: 'This face is already registered to another account.',
  });
  const tree = await mount(<FaceCapture mode="register" onCapture={onCapture} actionLabel="Register my face" />);
  await page({ type: 'camera-ready', width: 640, height: 480 });
  await wait(800);
  expect(captures()).toEqual([{ type: 'capture', mode: 'register' }]);

  await page({ type: 'cue', mode: 'register' });
  expect(Speech.speak).toHaveBeenCalledWith('ক্যামেরার দিকে তাকিয়ে স্থির থাকুন', expect.anything());
  await page({ type: 'frames', frames: FRAMES.slice(0, 16) });
  await wait(0);
  // Not a blink/framing code, so no automatic retry.
  expect(captures()).toHaveLength(1);
  expect(texts(tree)).toContain('This face is already registered to another account.');

  const retry = tree.root.findAll((n) => n.props.accessibilityRole === 'button' && n.props.children === 'Try again');
  expect(retry.length).toBeGreaterThan(0);
  await act(async () => { retry[0].props.onPress(); });
  expect(captures()).toHaveLength(2);
});

test('a camera stopped mid-scan is reported, not sent', async () => {
  const onCapture = jest.fn();
  const tree = await mount(<FaceCapture onCapture={onCapture} />);
  await page({ type: 'camera-ready', width: 640, height: 480 });
  await wait(800);
  await page({ type: 'interrupted', reason: 'camera-stopped' });
  await wait(0);
  expect(onCapture).not.toHaveBeenCalled();
  expect(texts(tree)).toContain('Capture was interrupted. Please try again.');
});

test('a blocked camera asks for access instead of scanning', async () => {
  const onCapture = jest.fn();
  const tree = await mount(<FaceCapture onCapture={onCapture} />);
  await page({ type: 'camera-error', name: 'NotAllowedError', message: 'Permission denied' });
  await wait(800);
  expect(captures()).toHaveLength(0);
  expect(texts(tree)).toContain('Camera access is required. Allow the camera and try again.');
  expect(texts(tree)).toContain('Allow camera');
});
