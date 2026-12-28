// Auto join in the app, and the hand-over to Android's background service:
// - an invite from someone joined with before opens by itself, minimized,
//   without a question and without asking for the microphone;
// - never during a call, a recording, on a silent phone or behind the lock;
// - the app leaving the screen hands the session to the service and coming
//   back takes it over again: only one of the two is ever in the session.
import React from 'react';
import { Alert, AppState } from 'react-native';
import renderer, { act } from 'react-test-renderer';

const mockEmit = jest.fn();
const mockHandlers: Record<string, (payload: any) => void> = {};
const mockInjected: string[] = [];
let mockPageMessage: ((data: any) => void) | null = null;
const mockNative = {
  state: null as any,
  block: '',
  standby: jest.fn(),
  takeOver: jest.fn(async () => true),
  handBack: jest.fn(),
  dismiss: jest.fn(),
};
let mockLocked = false;

jest.mock('react-native-vector-icons/MaterialIcons', () => 'Icon', { virtual: true });
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
jest.mock('react-native-webview', () => {
  const ReactActual = require('react');
  return {
    WebView: ReactActual.forwardRef((props: any, ref: any) => {
      ReactActual.useImperativeHandle(ref, () => ({
        injectJavaScript: (js: string) => mockInjected.push(js),
        reload: jest.fn(),
      }));
      mockPageMessage = (data: any) => props.onMessage({ nativeEvent: { data: JSON.stringify(data) } });
      return null;
    }),
  };
});
jest.mock('../src/contexts/SocketContext', () => ({
  useSocket: () => ({
    emit: mockEmit,
    on: (event: string, fn: any) => {
      mockHandlers[event] = fn;
    },
    off: jest.fn(),
    isConnected: true,
  }),
}));
jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);
const mockNotice = { show: jest.fn(async () => {}), hide: jest.fn() };
jest.mock('../src/lib/lan/notices', () => ({
  presentWalkieInviteNotice: (invite: any) => (mockNotice.show as any)(invite),
  dismissWalkieInviteNotice: (from: string) => mockNotice.hide(from),
}));
jest.mock('../src/contexts/ThemeContext', () => ({ useTheme: () => ({ isDarkMode: true }) }));
jest.mock('../src/lib/appLockState', () => ({ useAppLockShown: () => mockLocked }));
jest.mock('../src/lib/walkieHtml', () => ({ WALKIE_HTML: '<html></html>' }));
jest.mock('../src/lib/callMicrophonePermission', () => ({
  ensureCallMicrophonePermission: jest.fn(async () => true),
  showCallMicrophonePermissionAlert: jest.fn(),
}));
jest.mock('../src/lib/lockScreenCall', () => ({ setLockScreenCallActive: jest.fn() }));
jest.mock('../src/lib/ongoingCall', () => ({ stopOngoingCallService: jest.fn() }));
jest.mock('../src/lib/walkieNative', () => ({
  hasWalkieService: () => true,
  walkieStandby: (...args: any[]) => mockNative.standby(...args),
  walkieTakeOver: (...args: any[]) => (mockNative.takeOver as any)(...args),
  walkieHandBack: () => mockNative.handBack(),
  getNativeWalkieState: async () => mockNative.state,
  onNativeWalkieState: () => () => {},
  onNativeWalkieLeave: () => () => {},
  walkieAutoJoinBlock: async () => mockNative.block,
  consumeWalkieOpen: async () => null,
  onWalkieOpen: () => () => {},
  dismissWalkieInvite: (...args: any[]) => mockNative.dismiss(...args),
  isBatteryUnrestricted: async () => true,
  openBatterySettings: jest.fn(),
}));

import WalkieTalkie from '../src/components/WalkieTalkie';
import { setLanLine } from '../src/lib/lan/line';
import { isWalkieActive } from '../src/lib/walkieSession';
import { setActiveCallKind } from '../src/lib/callSession';
import { ensureCallMicrophonePermission } from '../src/lib/callMicrophonePermission';

jest.setTimeout(60000);

let tree: renderer.ReactTestRenderer;
let alert: jest.SpyInstance;
let appStateListener: ((state: string) => void) | null = null;
let appStateSpy: jest.SpyInstance;

const flush = async (ms = 0) => {
  await act(async () => {
    jest.advanceTimersByTime(ms);
    await Promise.resolve();
    await Promise.resolve();
  });
};
const invite = async (extra: object = {}) => {
  await act(async () => {
    mockHandlers['walkie:invite']({ channel: 'c', from: 'friend', fromName: 'Rafi Khan', ...extra });
    await Promise.resolve();
    await Promise.resolve();
  });
  await flush();
  // The page reports it has loaded: queued commands go to it.
  if (mockPageMessage && isWalkieActive()) await act(async () => mockPageMessage?.({ kind: 'ready' }));
};
const pill = () => tree.root.findAll((n) => n.props.accessibilityLabel === 'Open walkie-talkie with Rafi Khan' && typeof n.props.onPress === 'function');
const sheetClose = () => tree.root.findAll((n) => n.props.accessibilityLabel === 'Leave walkie-talkie' && typeof n.props.onPress === 'function');
const started = () => mockInjected.filter((js) => js.includes('.start('));
const setAppState = async (state: string) => {
  (AppState as any).currentState = state;
  await act(async () => {
    appStateListener?.(state);
    await Promise.resolve();
  });
};

beforeEach(async () => {
  jest.useFakeTimers();
  mockEmit.mockClear();
  mockInjected.length = 0;
  Object.assign(mockNative, { state: null, block: '' });
  [mockNative.standby, mockNative.takeOver, mockNative.handBack, mockNative.dismiss].forEach((f) => f.mockClear());
  (ensureCallMicrophonePermission as jest.Mock).mockClear();
  mockLocked = false;
  (AppState as any).currentState = 'active';
  appStateSpy = jest.spyOn(AppState, 'addEventListener').mockImplementation(((_: string, fn: any) => {
    appStateListener = fn;
    return { remove: jest.fn() };
  }) as any);
  alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  await act(async () => {
    tree = renderer.create(<WalkieTalkie myId="me" />);
  });
  await flush();
});

afterEach(async () => {
  await act(async () => {
    setActiveCallKind(null);
    tree.unmount();
  });
  alert.mockRestore();
  appStateSpy.mockRestore();
  jest.useRealTimers();
});

test('someone joined with before: opens by itself as a pill, no question, no microphone', async () => {
  await invite({ autoJoin: true });
  expect(alert).not.toHaveBeenCalled();
  expect(isWalkieActive()).toBe(true);
  expect(pill().length).toBeGreaterThan(0);
  expect(sheetClose().length).toBe(0); // not a full screen
  expect(started()[0]).toContain('"auto":true');
  expect(ensureCallMicrophonePermission).not.toHaveBeenCalled();
});

test('first time people are still asked', async () => {
  await invite({ autoJoin: false });
  expect(alert).toHaveBeenCalledTimes(1);
  expect(isWalkieActive()).toBe(false);
  await act(async () => tree.unmount());
  await act(async () => {
    tree = renderer.create(<WalkieTalkie myId="me" />);
  });
  await invite({}); // an older server says nothing about it
  expect(alert).toHaveBeenCalledTimes(2);
});

test('a silent phone, or a message being read out, asks instead of joining', async () => {
  mockNative.block = 'quiet';
  await invite({ autoJoin: true });
  expect(isWalkieActive()).toBe(false);
  expect(alert).toHaveBeenCalledTimes(1);
});

test('during a call the friend is told, and nothing opens', async () => {
  await act(async () => {
    setActiveCallKind('audio');
  });
  await invite({ autoJoin: true });
  expect(isWalkieActive()).toBe(false);
  expect(alert).not.toHaveBeenCalled();
  expect(mockEmit).toHaveBeenCalledWith('walkie:decline', { to: 'friend' });
});

test('nothing opens over the app lock', async () => {
  mockLocked = true;
  await act(async () => {
    tree.update(<WalkieTalkie myId="me" />);
  });
  await invite({ autoJoin: true });
  expect(isWalkieActive()).toBe(false);
  expect(alert).not.toHaveBeenCalled();
});

test('in the background the invite is left to the service', async () => {
  await setAppState('background');
  await invite({ autoJoin: true });
  expect(started().length).toBe(0);
  expect(alert).not.toHaveBeenCalled();
});

test('asked over this Wi-Fi without internet, off the screen: a notification, and the question on coming back', async () => {
  await setAppState('background');
  await invite({ channel: 'nearby' }); // no push comes for this one
  expect(mockNotice.show).toHaveBeenCalledWith(expect.objectContaining({ from: 'friend', fromName: 'Rafi Khan' }));
  expect(alert).not.toHaveBeenCalled();
  await setAppState('active');
  await flush();
  expect(mockNotice.hide).toHaveBeenCalledWith('friend');
  expect(alert).toHaveBeenCalledTimes(1);
  // They gave up before I looked: no question.
  await setAppState('background');
  await invite({ channel: 'nearby' });
  await act(async () => mockHandlers['walkie:invite-cancel']({ from: 'friend' }));
  await setAppState('active');
  await flush();
  expect(alert).toHaveBeenCalledTimes(1);
});

test('talking over this Wi-Fi without internet: the page keeps the session off the screen', async () => {
  // The service would look for the server, which is not there.
  const listeners = new Set<() => void>();
  let near = true;
  setLanLine({
    viaLan: () => near,
    subscribe: (fn) => (listeners.add(fn), () => void listeners.delete(fn)),
    isLocalCall: () => false,
    sendSignal: () => {},
    onSignal: () => () => {},
  });
  await invite({ autoJoin: true });
  await setAppState('background');
  await flush();
  expect(mockNative.takeOver).not.toHaveBeenCalled();
  expect(isWalkieActive()).toBe(true);
  await setAppState('active');
  // The internet is back: the session goes on through the server.
  mockInjected.length = 0;
  near = false;
  await act(async () => listeners.forEach((fn) => fn()));
  expect(mockInjected.some((js) => js.includes('.rejoin('))).toBe(true);
  setLanLine(null);
});

test('a session that closed by itself tells the server it was not a choice', async () => {
  await invite({ autoJoin: true });
  await act(async () => {
    mockPageMessage?.({ kind: 'state', state: { status: 'idle', ended: 'alone', peers: [], talking: null } });
  });
  expect(isWalkieActive()).toBe(false);
  expect(mockEmit).toHaveBeenCalledWith('walkie:leave', { idle: true });
  expect(mockNative.handBack).toHaveBeenCalled();
});

test('opening the pill makes it the person own session and asks for the microphone then', async () => {
  await invite({ autoJoin: true });
  await act(async () => {
    pill()[0].props.onPress();
  });
  expect(sheetClose().length).toBeGreaterThan(0);
  expect(mockInjected.some((js) => js.includes('.adopt('))).toBe(true);
  expect(ensureCallMicrophonePermission).toHaveBeenCalledTimes(1);
});

test('leaving the screen hands the session to the service; one of the two only', async () => {
  await invite({ autoJoin: true });
  expect(mockNative.standby).toHaveBeenCalledWith({ accountId: 'me', peerId: 'friend', peerName: 'Rafi Khan', peerPic: '' });
  await setAppState('background');
  // Joined by itself: the page leaves first, then the service joins. No timer
  // may be needed: Android pauses them in the background.
  await flush();
  expect(mockInjected.some((js) => js.includes('.leave(true)'))).toBe(true);
  expect(mockEmit).toHaveBeenCalledWith('walkie:leave', { idle: true });
  expect(mockNative.takeOver).toHaveBeenCalledWith(expect.objectContaining({ accountId: 'me', peerId: 'friend' }), true);
  expect(isWalkieActive()).toBe(false);
  expect(mockNative.handBack).not.toHaveBeenCalled(); // the service keeps running
  expect(mockEmit).not.toHaveBeenCalledWith('walkie:leave', {});
});

test('the person own session: the service starts and the page leaves, without any timer', async () => {
  await invite({ autoJoin: true });
  await act(async () => {
    pill()[0].props.onPress(); // opened by the person: their own session
  });
  mockEmit.mockClear();
  await setAppState('background');
  await flush();
  expect(mockNative.takeOver).toHaveBeenCalledWith(expect.objectContaining({ accountId: 'me', peerId: 'friend' }), false);
  expect(mockEmit).toHaveBeenCalledWith('walkie:leave', { idle: true });
  expect(mockEmit).not.toHaveBeenCalledWith('walkie:leave', {});
  expect(mockNative.handBack).not.toHaveBeenCalled(); // the service keeps the session
  expect(pill().length).toBe(0);
});

test('coming back takes the session from the service, minimized', async () => {
  mockNative.state = { accountId: 'me', peerId: 'friend', peerName: 'Rafi Khan', peerPic: '', standby: false, auto: true, talking: '' };
  await setAppState('active');
  await flush();
  expect(mockNative.handBack).toHaveBeenCalledTimes(1);
  expect(started().length).toBe(0); // the service leaves first
  await flush(600);
  await flush();
  await act(async () => mockPageMessage?.({ kind: 'ready' }));
  expect(started().length).toBe(1);
  expect(started()[0]).toContain('"auto":true');
  expect(pill().length).toBeGreaterThan(0);
});

test("another account's session in the service is left alone", async () => {
  mockNative.state = { accountId: 'someone-else', peerId: 'friend', peerName: 'Rafi Khan', peerPic: '', standby: false, auto: true, talking: '' };
  await setAppState('active');
  await flush(700);
  expect(mockNative.handBack).not.toHaveBeenCalled();
  expect(started().length).toBe(0);
});
