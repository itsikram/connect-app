// App lock overlay (src/components/AppLock.tsx) on the real lib/deviceSecurity,
// with the native prompt, storage, auth and call state faked.
import React from 'react';
import renderer, { act } from 'react-test-renderer';
import { AppState, BackHandler, DeviceEventEmitter, Modal, NativeModules, Platform } from 'react-native';

let mockStored: string | null = null;
jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: {
    getItem: jest.fn(async () => mockStored),
    setItem: jest.fn(async (_k: string, v: string) => {
      mockStored = v;
    }),
    removeItem: jest.fn(async () => {
      mockStored = null;
    }),
  },
}));
jest.mock('expo-secure-store', () => ({}));
jest.mock('react-native-vector-icons/MaterialIcons', () => 'Icon', { virtual: true });
jest.mock('../src/contexts/AuthContext', () => {
  const ReactLib = require('react');
  return { AuthContext: ReactLib.createContext({}) };
});
let mockBusy = false;
jest.mock('../src/lib/callSession', () => ({ isCallBusy: () => mockBusy }));
let mockSmallCalls: any[] = [];
const mockRestoreCall = jest.fn();
jest.mock('../src/contexts/CallMinimizeContext', () => ({
  useCallMinimize: () => ({ minimizedCalls: mockSmallCalls, restoreCall: mockRestoreCall }),
}));

const mockLock = { level: 3, prompts: [] as any[], settle: null as null | ((r: any) => void), hold: false, answer: { success: true } as any };
jest.mock('expo-local-authentication', () => ({
  AuthenticationType: { FINGERPRINT: 1, FACIAL_RECOGNITION: 2, IRIS: 3 },
  SecurityLevel: { NONE: 0, SECRET: 1, BIOMETRIC_WEAK: 2, BIOMETRIC_STRONG: 3 },
  hasHardwareAsync: async () => mockLock.level > 1,
  isEnrolledAsync: async () => mockLock.level > 1,
  getEnrolledLevelAsync: async () => mockLock.level,
  supportedAuthenticationTypesAsync: async () => [1],
  authenticateAsync: jest.fn((options: any) => {
    mockLock.prompts.push(options);
    if (!mockLock.hold) return Promise.resolve(mockLock.answer);
    return new Promise((r) => { mockLock.settle = r; });
  }),
  cancelAuthenticate: jest.fn(async () => {
    mockLock.settle?.({ success: false, error: 'user_cancel' });
  }),
}));

// lib/deviceSecurity and the lock both listen.
const appStateHandlers = new Set<(s: string) => void>();
jest.spyOn(AppState, 'addEventListener').mockImplementation((_t: any, h: any) => {
  appStateHandlers.add(h);
  return { remove: () => appStateHandlers.delete(h) } as any;
});
const go = (state: string) => act(async () => { appStateHandlers.forEach((h) => h(state)); });

import * as LocalAuthentication from 'expo-local-authentication';
import AppLock from '../src/components/AppLock';
import { AuthContext } from '../src/contexts/AuthContext';
import { forgetRecentUnlock } from '../src/lib/deviceSecurity';
import { setAppLockEnabled } from '../src/lib/appLockSettings';
import { isAppLockClear, subscribeAppLockState, useAppLockShown } from '../src/lib/appLockState';

jest.setTimeout(30000);
const OS = Platform.OS;
let clock = 1_000_000;
let tree: renderer.ReactTestRenderer;
let shownElsewhere: boolean;

beforeEach(() => {
  Object.assign(mockLock, { level: 3, prompts: [], settle: null, hold: false, answer: { success: true } });
  mockBusy = false;
  mockSmallCalls = [];
  clock = 1_000_000;
  jest.spyOn(Date, 'now').mockImplementation(() => clock);
  Object.defineProperty(AppState, 'currentState', { value: 'active', configurable: true });
  (LocalAuthentication.cancelAuthenticate as jest.Mock).mockClear();
});
afterEach(async () => {
  mockLock.settle?.({ success: false, error: 'user_cancel' });
  await act(async () => tree.unmount());
  forgetRecentUnlock();
  (Platform as any).OS = OS;
});

const Probe = () => {
  shownElsewhere = useAppLockShown();
  return null;
};
const ui = (user: any) => (
  <AuthContext.Provider value={{ user, isInitializing: false } as any}>
    <AppLock />
    <Probe />
  </AuthContext.Provider>
);
const mount = async (on: boolean, user: any = { id: 'u1' }) => {
  await setAppLockEnabled(on);
  await act(async () => { tree = renderer.create(ui(user)); });
};
const lockShown = () =>
  tree.root.findAll((n) => n.props?.accessibilityLabel === 'Unlock Connect').length > 0;
const awayFor = async (ms: number) => {
  await go('background');
  clock += ms;
  await go('active');
};

it('stays out of the way when app lock is off', async () => {
  await mount(false);
  await awayFor(100_000);
  expect(lockShown()).toBe(false);
  expect(mockLock.prompts).toHaveLength(0);
});

it('locks on open and unlocks after the device check', async () => {
  mockLock.hold = true;
  await mount(true);
  expect(lockShown()).toBe(true);
  expect(shownElsewhere).toBe(true);
  expect(mockLock.prompts[0].promptMessage).toBe('Unlock Connect');
  await act(async () => mockLock.settle!({ success: true }));
  expect(lockShown()).toBe(false);
  expect(shownElsewhere).toBe(false);
});

describe('after switching accounts, which starts the app again', () => {
  const mountSwitched = async (switchNotice: any) => {
    await setAppLockEnabled(true);
    await act(async () => {
      tree = renderer.create(
        <AuthContext.Provider value={{ user: { id: 'u2' }, isInitializing: false, switchNotice } as any}>
          <AppLock />
        </AuthContext.Provider>,
      );
    });
  };

  it('does not ask again when it was done inside the open app, but still locks later', async () => {
    await mountSwitched({ name: 'Bob', unlocked: true });
    expect(lockShown()).toBe(false);
    expect(mockLock.prompts).toHaveLength(0);
    mockLock.hold = true;
    await awayFor(24 * 60 * 60 * 1000);
    expect(lockShown()).toBe(true);
  });

  it('asks when a notification or call opened the account', async () => {
    mockLock.hold = true;
    await mountSwitched({ name: 'Bob', unlocked: false });
    expect(lockShown()).toBe(true);
  });
});

it('stays locked when the prompt is cancelled, and the button asks again', async () => {
  mockLock.answer = { success: false, error: 'user_cancel' };
  await mount(true);
  expect(lockShown()).toBe(true);
  mockLock.answer = { success: true };
  const button = tree.root.findAll((n) => n.props?.accessibilityLabel === 'Unlock Connect')[0];
  await act(async () => { await button.props.onPress(); });
  expect(mockLock.prompts).toHaveLength(2);
  expect(lockShown()).toBe(false);
});

it('locks again only after the grace period in the background', async () => {
  await mount(true);
  expect(lockShown()).toBe(false);
  mockLock.hold = true;
  await awayFor(5_000); // a photo picker
  expect(lockShown()).toBe(false);
  await awayFor(95_000);
  expect(lockShown()).toBe(true);
});

it('never shuts out someone whose phone no longer has a screen lock', async () => {
  mockLock.level = 0;
  await mount(true);
  expect(lockShown()).toBe(false);
  expect(mockLock.prompts).toHaveLength(0);
});

it('does not lock the screen you are on when you turn it on after a break', async () => {
  await mount(false);
  await awayFor(100_000);
  await act(async () => { await setAppLockEnabled(true); });
  expect(lockShown()).toBe(false);
  mockLock.hold = true;
  await awayFor(100_000);
  expect(lockShown()).toBe(true);
});

it('does not lock right after signing in, even after a break on the login screen', async () => {
  await mount(true, null);
  await awayFor(100_000);
  await act(async () => tree.update(ui({ id: 'u1' })));
  expect(lockShown()).toBe(false);
  expect(mockLock.prompts).toHaveLength(0);
});

it('does not lock again after a slow entry on the PIN screen', async () => {
  mockLock.hold = true;
  await mount(true);
  // Older Android: the PIN screen puts Connect in the background.
  await go('background');
  clock += 45_000;
  await act(async () => mockLock.settle!({ success: true }));
  await go('active');
  expect(lockShown()).toBe(false);
  expect(mockLock.prompts).toHaveLength(1);
});

it('waits for a PIN answer that arrives just after the app is back', async () => {
  mockLock.hold = true;
  await mount(true);
  await go('background');
  clock += 45_000;
  await go('active');
  await act(async () => mockLock.settle!({ success: true }));
  expect(lockShown()).toBe(false);
});

it('steps aside during a call and comes back after it', async () => {
  mockLock.hold = true;
  await mount(true);
  expect(lockShown()).toBe(true);
  await act(async () => { DeviceEventEmitter.emit('communication-session-active', true); });
  expect(lockShown()).toBe(false);
  expect(shownElsewhere).toBe(false);
  await act(async () => { DeviceEventEmitter.emit('communication-session-active', false); });
  expect(lockShown()).toBe(true);
});

it('keeps the last chat out of the list of recent apps while it is on (Android)', async () => {
  const hideInRecents = jest.fn();
  (Platform as any).OS = 'android';
  (NativeModules as any).DirectUnlock = { hideInRecents };
  try {
    await mount(true);
    expect(hideInRecents).toHaveBeenLastCalledWith(true);
    await act(async () => { await setAppLockEnabled(false); });
    expect(hideInRecents).toHaveBeenLastCalledWith(false);
  } finally {
    delete (NativeModules as any).DirectUnlock;
  }
});

it('covers the app behind a call that was made small, with a way back to it', async () => {
  mockLock.hold = true;
  mockBusy = true;
  await mount(true);
  expect(lockShown()).toBe(false);
  mockSmallCalls = [{ id: 'audio-1' }];
  await act(async () => { tree.update(ui({ id: 'u1' })); });
  expect(lockShown()).toBe(true);
  const back = tree.root.findAll((n) => n.props?.children === 'Back to the call')[0].parent!;
  let button: any = back;
  while (!button.props.onPress) button = button.parent;
  await act(async () => { button.props.onPress(); });
  expect(mockRestoreCall).toHaveBeenCalledWith('audio-1');
  mockSmallCalls = [];
  await act(async () => { tree.update(ui({ id: 'u1' })); });
  expect(lockShown()).toBe(false);
});

it('does not ask over a call that is already ringing', async () => {
  mockBusy = true;
  await mount(true);
  expect(lockShown()).toBe(false);
  expect(mockLock.prompts).toHaveLength(0);
});

describe('tells the rest of the app when the way is clear', () => {
  // Every moment something could open by itself (a widget tap, for one).
  let clear: boolean[];
  let stop: () => void;
  beforeEach(() => {
    clear = [];
    stop = subscribeAppLockState(() => clear.push(isAppLockClear()));
  });
  afterEach(() => stop());
  // The state outlives a test: put it back to that of an app that just started.
  const justStarted = async () => {
    await mount(false);
    await go('background');
    await act(async () => tree.unmount());
    clear = [];
  };

  it('at once without the lock, and not while the app is away', async () => {
    await mount(false);
    expect(isAppLockClear()).toBe(true);
    await go('background');
    expect(isAppLockClear()).toBe(false);
    await go('active');
    expect(isAppLockClear()).toBe(true);
  });

  it('only after the unlock, without a gap before the lock is up', async () => {
    await mount(true);
    await go('background');
    clock += 100_000;
    clear = [];
    mockLock.hold = true;
    await go('active');
    expect(lockShown()).toBe(true);
    expect(clear).not.toContain(true);
    await act(async () => mockLock.settle!({ success: true }));
    expect(isAppLockClear()).toBe(true);
  });

  it('not on a cold start that is about to lock', async () => {
    await justStarted();
    mockLock.hold = true;
    await mount(true);
    expect(clear).not.toContain(true);
    await act(async () => mockLock.settle!({ success: true }));
    expect(isAppLockClear()).toBe(true);
  });

  it('not while the lock waits for a call to end', async () => {
    await justStarted();
    mockBusy = true;
    mockLock.hold = true;
    await mount(true);
    expect(lockShown()).toBe(false);
    expect(isAppLockClear()).toBe(false);
    mockBusy = false;
    await act(async () => { DeviceEventEmitter.emit('communication-session-active', false); });
    expect(lockShown()).toBe(true);
    expect(isAppLockClear()).toBe(false);
  });
});

describe('on Android', () => {
  beforeEach(() => { (Platform as any).OS = 'android'; });

  it('covers open modals, and Back leaves the app', async () => {
    mockLock.hold = true;
    const exit = jest.spyOn(BackHandler, 'exitApp').mockImplementation(() => {});
    await mount(true);
    const modal = tree.root.findByType(Modal);
    expect(modal.props).toMatchObject({ visible: true, statusBarTranslucent: true, navigationBarTranslucent: true });
    modal.props.onRequestClose();
    expect(exit).toHaveBeenCalled();
    expect(lockShown()).toBe(true);
  });

  it('takes its prompt away when a call rings, and asks again after it', async () => {
    mockLock.hold = true;
    await mount(true);
    expect(mockLock.prompts).toHaveLength(1);
    await act(async () => { DeviceEventEmitter.emit('communication-session-active', true); });
    expect(LocalAuthentication.cancelAuthenticate).toHaveBeenCalledTimes(1);
    expect(lockShown()).toBe(false);
    await act(async () => { DeviceEventEmitter.emit('communication-session-active', false); });
    expect(lockShown()).toBe(true);
    expect(mockLock.prompts).toHaveLength(2);
  });
});
