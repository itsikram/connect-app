// Commands for the call's web page (leave, mute, ...). React Native holds its
// own commands back while the app is off the screen, so a call that ended on a
// locked phone left the microphone open. On Android they go through native code.
import React, { createRef } from 'react';
import { NativeModules, Platform } from 'react-native';
import { act, create, ReactTestRenderer } from 'react-test-renderer';

const mockInjected: string[] = [];
let mockWebViewProps: any;
jest.mock('react-native-webview', () => {
  const ReactActual = require('react');
  return {
    WebView: ReactActual.forwardRef((props: any, ref: any) => {
      mockWebViewProps = props;
      ReactActual.useImperativeHandle(ref, () => ({ injectJavaScript: (js: string) => { mockInjected.push(js); } }));
      return null;
    }),
  };
});
jest.mock('../src/lib/callRecordingFiles', () => ({ writeChunk: jest.fn() }));
jest.mock('../src/lib/callRecordingSession', () => ({ handlePageGone: jest.fn(), handlePageRecordingState: jest.fn() }));
jest.mock('../src/lib/callCaptions', () => ({ emitCaptionAudio: jest.fn() }));

import AgoraWebEngine, { AgoraWebEngineHandle } from '../src/components/AgoraWebEngine';

const renderer = require('react-native/Libraries/ReactNative/RendererProxy');
const LEAVE = '"type":"leave"';
const phone = Platform.OS;
let tree: ReactTestRenderer;
let engine: React.RefObject<AgoraWebEngineHandle | null>;
let native: jest.Mock;

const open = async (os: string, answer: () => Promise<boolean>, tag: number | null = 42) => {
  Platform.OS = os as any;
  native = jest.fn(answer);
  NativeModules.CallNotificationModule = { runInCallPage: native };
  jest.spyOn(renderer, 'findNodeHandle').mockReturnValue(tag);
  engine = createRef();
  await act(async () => {
    tree = create(<AgoraWebEngine ref={engine} isAudio visible foreground prewarm />, { createNodeMock: () => ({}) });
  });
  await act(async () => { mockWebViewProps.onMessage({ nativeEvent: { data: JSON.stringify({ type: 'ready' }) } }); });
};
const leave = () => act(async () => { engine.current!.leave(); });

beforeEach(() => { mockInjected.length = 0; });
afterEach(async () => {
  await act(async () => { tree.unmount(); });
  jest.restoreAllMocks();
  delete NativeModules.CallNotificationModule;
  Platform.OS = phone;
});

test('Android: native code tells the page to leave, once', async () => {
  await open('android', async () => true);
  await leave();
  const sent = native.mock.calls.filter(([, js]) => js.includes(LEAVE));
  expect(sent).toHaveLength(1);
  expect(sent[0][0]).toBe(42);
  expect(mockInjected.filter((js) => js.includes(LEAVE))).toHaveLength(0);
});

test.each<[string, () => Promise<boolean>, number | null]>([
  ['native code does not find the page', async () => false, 42],
  ['native code fails', async () => { throw new Error('gone'); }, 42],
  ['the page has no native view', async () => true, null],
])('Android: React Native does it when %s', async (_name, answer, tag) => {
  await open('android', answer, tag);
  await leave();
  expect(mockInjected.filter((js) => js.includes(LEAVE))).toHaveLength(1);
});

test('Android: an app without that native code still leaves', async () => {
  await open('android', async () => true);
  NativeModules.CallNotificationModule = {};
  await leave();
  expect(mockInjected.filter((js) => js.includes(LEAVE))).toHaveLength(1);
});

test('iPhone: as before', async () => {
  await open('ios', async () => true);
  await leave();
  expect(native).not.toHaveBeenCalled();
  expect(mockInjected.filter((js) => js.includes(LEAVE))).toHaveLength(1);
});
