/**
 * "Request screen share" popup and "Share screen" routing in the app.
 * Native capture itself needs a device (EAS build); here react-native-agora
 * is reported present/absent through NativeModules.
 */
import React from 'react';
import renderer, { act } from 'react-test-renderer';
import { Alert, DeviceEventEmitter, Modal, NativeModules, Platform, Text, TouchableOpacity } from 'react-native';

const handlers: Record<string, (data: any) => void> = {};
const mockEmit = jest.fn();
jest.mock('../src/contexts/SocketContext', () => ({
  useSocket: () => ({
    emit: (...args: any[]) => mockEmit(...args),
    on: (event: string, cb: any) => { handlers[event] = cb; },
    off: (event: string) => { delete handlers[event]; },
  }),
}));
jest.mock('../src/lib/agoraJoin', () => ({ fetchAgoraToken: jest.fn() }));

import ScreenShareRequests from '../src/components/ScreenShareRequests';
import { setAppLockShown } from '../src/lib/appLockState';
import { CALL_EVENTS } from '../src/lib/callEvents';
import * as callSession from '../src/lib/callSession';
import {
  SCREEN_SHARE_EVENTS,
  consumeExpectedScreenShareCall,
  registerScreenShareCall,
  takePendingShare,
} from '../src/lib/screenShare';

const textOf = (tree: renderer.ReactTestRenderer) =>
  tree.root.findAllByType(Text).map((t) => {
    const c = t.props.children;
    return Array.isArray(c) ? c.map((x: any) => (typeof x === 'string' ? x : x?.props?.children ?? '')).join('') : String(c);
  }).join(' | ');

const press = (tree: renderer.ReactTestRenderer, label: string) => {
  const btn = tree.root.findAllByType(TouchableOpacity).find((b) =>
    b.findAllByType(Text).some((t) => t.props.children === label));
  if (!btn) throw new Error(`no button ${label}`);
  act(() => btn.props.onPress());
};

let tree: renderer.ReactTestRenderer;
const setAndroid = (withAgora: boolean) => {
  (Platform as any).OS = 'android';
  (NativeModules as any).AgoraRtcNg = withAgora ? {} : undefined;
};

beforeEach(() => {
  mockEmit.mockReset();
  jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  act(() => { tree = renderer.create(<ScreenShareRequests myId="me1" />); });
});
afterEach(() => {
  act(() => tree.unmount());
  jest.restoreAllMocks();
});

test('incoming request shows the popup; Decline answers and closes it', () => {
  setAndroid(true);
  act(() => handlers['screen-share-request']({ requestId: 'r1', from: 'u2', fromName: 'Rafi', fromProfilePic: '' }));
  expect(textOf(tree)).toContain('Rafi is asking you to share your screen');
  press(tree, 'Decline');
  expect(mockEmit).toHaveBeenCalledWith('screen-share-response', { to: 'u2', requestId: 'r1', accepted: false });
  expect(textOf(tree)).not.toContain('is asking you');
});

test('a request that arrives while Connect is locked waits for the unlock', () => {
  setAndroid(true);
  const popup = () => tree.root.findByType(Modal).props.visible;
  act(() => setAppLockShown(true));
  act(() => handlers['screen-share-request']({ requestId: 'r0', from: 'u2', fromName: 'Rafi', fromProfilePic: '' }));
  expect(popup()).toBe(false);
  act(() => setAppLockShown(false));
  expect(popup()).toBe(true);
});

test('Accept with no call starts a voice call that will share; requester cancel closes popup', () => {
  setAndroid(true);
  jest.spyOn(callSession, 'isCallBusy').mockReturnValue(false);
  const started: any[] = [];
  const sub = DeviceEventEmitter.addListener(CALL_EVENTS.START_AUDIO, (d) => started.push(d));
  act(() => handlers['screen-share-request']({ requestId: 'r2', from: 'u3', fromName: 'Mim' }));
  press(tree, 'Accept');
  sub.remove();
  expect(mockEmit).toHaveBeenCalledWith('screen-share-response', { to: 'u3', requestId: 'r2', accepted: true });
  expect(started).toHaveLength(1);
  expect(started[0].to).toBe('u3');
  expect(takePendingShare('u3')).toBe(true);

  act(() => handlers['screen-share-request']({ requestId: 'r3', from: 'u4', fromName: 'X' }));
  act(() => handlers['screen-share-request-cancelled']({ requestId: 'r3', reason: 'timeout' }));
  expect(textOf(tree)).not.toContain('is asking you');
});

test('Accept during a call with the requester shares into that call', () => {
  setAndroid(true);
  const share = jest.fn();
  const unregister = registerScreenShareCall({ kind: 'video', peerId: 'u5', channelName: 'c5', share });
  act(() => handlers['screen-share-request']({ requestId: 'r5', from: 'u5', fromName: 'Y' }));
  press(tree, 'Accept');
  unregister();
  expect(share).toHaveBeenCalledTimes(1);
});

test('device that cannot share can still decline (reason unsupported); Accept explains', () => {
  setAndroid(false);
  act(() => handlers['screen-share-request']({ requestId: 'r6', from: 'u6', fromName: 'Z' }));
  expect(textOf(tree)).toContain("isn't available");
  press(tree, 'Accept');
  expect(Alert.alert).toHaveBeenCalled();
  expect(mockEmit).not.toHaveBeenCalledWith('screen-share-response', expect.objectContaining({ accepted: true }));
  press(tree, 'Decline');
  expect(mockEmit).toHaveBeenCalledWith('screen-share-response', { to: 'u6', requestId: 'r6', accepted: false, reason: 'unsupported' });
});

test('asking: one request at a time, wait + Cancel, accepted -> their call is auto-answered, declined -> alert', () => {
  setAndroid(false);
  act(() => { DeviceEventEmitter.emit(SCREEN_SHARE_EVENTS.REQUEST, { peerId: 'u7', peerName: 'Nila' }); });
  act(() => { DeviceEventEmitter.emit(SCREEN_SHARE_EVENTS.REQUEST, { peerId: 'u7', peerName: 'Nila' }); });
  expect(mockEmit.mock.calls.filter((c) => c[0] === 'screen-share-request')).toHaveLength(1);
  act(() => handlers['screen-share-request-status']({ to: 'u7', requestId: 'q1', status: 'sent' }));
  expect(textOf(tree)).toContain('Waiting for Nila to share their screen');
  press(tree, 'Cancel');
  expect(mockEmit).toHaveBeenCalledWith('screen-share-request-cancel', { to: 'u7', requestId: 'q1' });

  act(() => { DeviceEventEmitter.emit(SCREEN_SHARE_EVENTS.REQUEST, { peerId: 'u8', peerName: 'Tanu' }); });
  act(() => handlers['screen-share-request-response']({ from: 'u8', status: 'accepted' }));
  expect(consumeExpectedScreenShareCall('u8')).toBe(true);
  // Said by someone I did not ask.
  act(() => handlers['screen-share-request-response']({ from: 'u5', status: 'accepted' }));
  expect(consumeExpectedScreenShareCall('u5')).toBe(false);

  act(() => { DeviceEventEmitter.emit(SCREEN_SHARE_EVENTS.REQUEST, { peerId: 'u9', peerName: 'Ria' }); });
  act(() => handlers['screen-share-request-response']({ from: 'u9', status: 'declined' }));
  expect(Alert.alert).toHaveBeenCalledWith('Request declined', "Ria didn't share their screen.");
});
