// The walkie-talkie beside calls, and closing it:
// - a call always wins: an open walkie-talkie closes at once, none opens
//   during a call, and an invite during a call is turned down for the friend;
// - closing and opening again straight away keeps the new session.
import React from 'react';
import { Alert, DeviceEventEmitter } from 'react-native';
import renderer, { act } from 'react-test-renderer';

const mockEmit = jest.fn();
const mockHandlers: Record<string, (payload: any) => void> = {};
const mockInjected: string[] = [];

jest.mock('react-native-vector-icons/MaterialIcons', () => 'Icon', { virtual: true });
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
jest.mock('react-native-webview', () => {
  const ReactActual = require('react');
  return {
    WebView: ReactActual.forwardRef((_props: any, ref: any) => {
      ReactActual.useImperativeHandle(ref, () => ({
        injectJavaScript: (js: string) => mockInjected.push(js),
        reload: jest.fn(),
      }));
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
jest.mock('../src/contexts/ThemeContext', () => ({ useTheme: () => ({ isDarkMode: true }) }));
jest.mock('../src/lib/walkieHtml', () => ({ WALKIE_HTML: '<html></html>' }));
jest.mock('../src/lib/callMicrophonePermission', () => ({
  ensureCallMicrophonePermission: jest.fn(async () => true),
  showCallMicrophonePermissionAlert: jest.fn(),
}));
jest.mock('../src/lib/lockScreenCall', () => ({ setLockScreenCallActive: jest.fn() }));
jest.mock('../src/lib/ongoingCall', () => ({ stopOngoingCallService: jest.fn() }));

import WalkieTalkie from '../src/components/WalkieTalkie';
import { WALKIE_OPEN_EVENT } from '../src/lib/walkie';
import { isWalkieActive } from '../src/lib/walkieSession';
import { setActiveCallKind } from '../src/lib/callSession';

const open = async (peerId: string) => {
  await act(async () => {
    DeviceEventEmitter.emit(WALKIE_OPEN_EVENT, { peerId, peerName: 'Rafi', peerPic: '' });
  });
};
const leaves = () => mockEmit.mock.calls.filter(([event]) => event === 'walkie:leave').length;
const closeButton = (tree: renderer.ReactTestRenderer) =>
  tree.root.findAll((n) => n.props.accessibilityLabel === 'Leave walkie-talkie' && typeof n.props.onPress === 'function')[0];

jest.setTimeout(60000); // the first test also loads the modules

let tree: renderer.ReactTestRenderer;
let alert: jest.SpyInstance;

beforeEach(async () => {
  jest.useFakeTimers();
  mockEmit.mockClear();
  mockInjected.length = 0;
  alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  await act(async () => {
    tree = renderer.create(<WalkieTalkie myId="me" />);
  });
});

afterEach(async () => {
  await act(async () => {
    setActiveCallKind(null);
    tree.unmount();
  });
  alert.mockRestore();
  jest.useRealTimers();
});

test('a call that starts closes the walkie-talkie at once', async () => {
  await open('friend');
  expect(isWalkieActive()).toBe(true);
  await act(async () => {
    setActiveCallKind('audio');
  });
  await act(async () => {
    jest.advanceTimersByTime(200);
  });
  expect(isWalkieActive()).toBe(false);
  expect(leaves()).toBe(1);
});

test('it does not open during a call, and says why', async () => {
  await act(async () => {
    setActiveCallKind('video');
  });
  await open('friend');
  expect(isWalkieActive()).toBe(false);
  expect(alert).toHaveBeenCalledWith('Walkie-talkie', 'Finish your call before using the walkie-talkie.');
});

test('an invite during a call is turned down for the friend, without a popup', async () => {
  await act(async () => {
    setActiveCallKind('audio');
  });
  await act(async () => {
    mockHandlers['walkie:invite']({ channel: 'c', from: 'friend', fromName: 'Rafi' });
  });
  expect(alert).not.toHaveBeenCalled();
  expect(mockEmit).toHaveBeenCalledWith('walkie:decline', { to: 'friend' });
});

test('an invite outside a call still asks', async () => {
  await act(async () => {
    mockHandlers['walkie:invite']({ channel: 'c', from: 'friend', fromName: 'Rafi' });
  });
  expect(alert).toHaveBeenCalledTimes(1);
  expect(mockEmit).not.toHaveBeenCalledWith('walkie:decline', expect.anything());
});

test('closing and opening again straight away keeps the new session', async () => {
  await open('friend');
  await act(async () => {
    closeButton(tree).props.onPress();
  });
  // Before the close has finished (150 ms), the user opens another person.
  await open('other');
  await act(async () => {
    jest.advanceTimersByTime(500);
  });
  expect(isWalkieActive()).toBe(true);
  expect(leaves()).toBe(1); // the old session only
});
