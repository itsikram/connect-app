// The call page (AgoraWebEngine) must fill the screen when a call starts.
//
// Between calls the loaded page is parked in a 1pt box. React Native sends only
// the style values that changed, so what matters is not the style the component
// asks for but what the native view ends up with after the changes. This runs
// the component's styles through React Native's own update code.
import React, { createRef } from 'react';
import { StyleSheet } from 'react-native';
import { act, create, ReactTestRenderer } from 'react-test-renderer';

jest.mock('react-native-webview', () => ({ WebView: 'WebView' }));
jest.mock('../src/lib/callRecordingFiles', () => ({ writeChunk: jest.fn() }));
jest.mock('../src/lib/callRecordingSession', () => ({ handlePageGone: jest.fn(), handlePageRecordingState: jest.fn() }));
jest.mock('../src/lib/callCaptions', () => ({ emitCaptionAudio: jest.fn() }));

import AgoraWebEngine from '../src/components/AgoraWebEngine';

const payload = require('react-native/Libraries/ReactNative/ReactFabricPublicInstance/ReactNativeAttributePayload');
const styleAttributes = require('react-native/Libraries/Components/View/ReactNativeStyleAttributes');
const attributes = { style: styleAttributes.default || styleAttributes };

// VideoCall's styles: on screen, and otherwise.
const fill = StyleSheet.create({
  onTop: { ...StyleSheet.absoluteFill, backgroundColor: '#0b141a' },
  other: { ...StyleSheet.absoluteFill, backgroundColor: '#0b141a' },
});
type State = 'idle' | 'call' | 'minimized';

const engine = (state: State) => (
  <AgoraWebEngine
    ref={createRef()}
    isAudio={false}
    visible={state !== 'idle'}
    foreground={state === 'call'}
    prewarm
    style={state === 'call' ? fill.onTop : fill.other}
  />
);

/** The native view's style after going through these states one by one. */
function nativeStyleAfter(states: State[]) {
  let tree!: ReactTestRenderer;
  let before: any = null;
  let native: Record<string, unknown> = {};
  states.forEach(state => {
    act(() => {
      if (!tree) tree = create(engine(state));
      else tree.update(engine(state));
    });
    // The page is loaded some seconds after the app opens (8 s for the audio
    // engine, 20 s for the video one), so the first scroll is not disturbed.
    act(() => { jest.advanceTimersByTime(21000); });
    const { style } = (tree.toJSON() as any).props;
    const change = (before ? payload.diff({ style: before }, { style }, attributes) : payload.create({ style }, attributes)) || {};
    native = { ...native, ...change };
    before = style;
  });
  act(() => tree.unmount());
  return Object.fromEntries(Object.entries(native).filter(([, value]) => value !== null && value !== undefined));
}

/** The size that box gets in a 375 x 812 screen. */
function sizeOf(native: Record<string, any>) {
  const side = (size: any, from: any, to: any, screen: number) =>
    typeof size === 'number' ? size : typeof from === 'number' && typeof to === 'number' ? screen - from - to : 0;
  return [side(native.width, native.left, native.right, 375), side(native.height, native.top, native.bottom, 812)];
}

beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());

const FULL = [375, 812];

it('is a 1pt box between calls', () => {
  expect(sizeOf(nativeStyleAfter(['idle']))).toEqual([1, 1]);
  expect(sizeOf(nativeStyleAfter(['call', 'idle']))).toEqual([1, 1]);
  expect(nativeStyleAfter(['idle', 'call', 'idle']).opacity).toBe(0);
});

it.each<[string, State[]]>([
  ['the first call', ['idle', 'call']],
  ['a call before the page was loaded', ['call']],
  ['a second call', ['idle', 'call', 'idle', 'call']],
  ['a call opened again after it was minimized', ['idle', 'call', 'minimized', 'call']],
  ['a call answered while minimized', ['idle', 'minimized', 'call']],
])('fills the screen in %s', (_name, states) => {
  const native = nativeStyleAfter(states);
  expect(sizeOf(native)).toEqual(FULL);
  expect(native.position).toBe('absolute');
  expect(native.opacity ?? 1).toBe(1);
});

it('stays full size while the call is minimized', () => {
  // iOS stops the microphone and camera of a page it does not consider visible.
  expect(sizeOf(nativeStyleAfter(['idle', 'call', 'minimized']))).toEqual(FULL);
  expect(sizeOf(nativeStyleAfter(['idle', 'minimized']))).toEqual(FULL);
});
