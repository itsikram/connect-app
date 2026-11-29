// App lock overlay (src/components/AppLock.tsx), with the device prompt,
// storage, auth and call state faked.
import React from 'react';
import renderer, { act } from 'react-test-renderer';
import { AppState, DeviceEventEmitter } from 'react-native';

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
jest.mock('react-native-vector-icons/MaterialIcons', () => 'Icon', { virtual: true });
jest.mock('../src/contexts/AuthContext', () => {
  const ReactLib = require('react');
  return { AuthContext: ReactLib.createContext({}) };
});
jest.mock('../src/lib/callSession', () => ({ isCallBusy: () => false }));
const mockUnlock = jest.fn();
jest.mock('../src/lib/deviceUnlock', () => ({
  requireDeviceUnlock: (...a: any[]) => mockUnlock(...a),
}));

let appStateHandler: (s: string) => void = () => {};
beforeEach(() => {
  mockUnlock.mockReset();
  Object.defineProperty(AppState, 'currentState', { value: 'active', configurable: true });
  jest.spyOn(AppState, 'addEventListener').mockImplementation((_t: any, h: any) => {
    appStateHandler = h;
    return { remove: jest.fn() } as any;
  });
});
afterEach(() => jest.restoreAllMocks());

const mount = async (stored: string | null, user: any = { id: 'u1' }) => {
  await require('../src/lib/appLockSettings').setAppLockEnabled(stored === '1');
  const { AuthContext } = require('../src/contexts/AuthContext');
  const AppLock = require('../src/components/AppLock').default;
  let tree: renderer.ReactTestRenderer;
  await act(async () => {
    tree = renderer.create(
      <AuthContext.Provider value={{ user, isInitializing: false }}>
        <AppLock />
      </AuthContext.Provider>,
    );
  });
  return tree!;
};

const lockShown = (tree: renderer.ReactTestRenderer) =>
  tree.root.findAll(n => n.props?.accessibilityLabel === 'Unlock Connect').length > 0;

it('stays out of the way when app lock is off', async () => {
  const tree = await mount(null);
  expect(lockShown(tree)).toBe(false);
  expect(mockUnlock).not.toHaveBeenCalled();
});

it('locks on open and unlocks after the device check', async () => {
  let resolve: () => void = () => {};
  mockUnlock.mockImplementation(() => new Promise<void>(r => (resolve = r)));
  const tree = await mount('1');
  expect(lockShown(tree)).toBe(true);
  expect(mockUnlock).toHaveBeenCalledWith('Unlock Connect');
  await act(async () => resolve());
  expect(lockShown(tree)).toBe(false);
});

it('stays locked when the prompt is cancelled', async () => {
  mockUnlock.mockRejectedValue({ code: 'cancelled' });
  const tree = await mount('1');
  expect(lockShown(tree)).toBe(true);
});

it('locks again only after the grace period in the background', async () => {
  mockUnlock.mockResolvedValue(true);
  const now = jest.spyOn(Date, 'now');
  now.mockReturnValue(1_000_000);
  const tree = await mount('1');
  expect(lockShown(tree)).toBe(false);

  // A quick trip out (photo picker) doesn't lock.
  mockUnlock.mockImplementation(() => new Promise(() => {}));
  await act(async () => appStateHandler('background'));
  now.mockReturnValue(1_005_000);
  await act(async () => appStateHandler('active'));
  expect(lockShown(tree)).toBe(false);

  await act(async () => appStateHandler('background'));
  now.mockReturnValue(1_100_000);
  await act(async () => appStateHandler('active'));
  expect(lockShown(tree)).toBe(true);
});

it('steps aside during a call', async () => {
  mockUnlock.mockImplementation(() => new Promise(() => {}));
  const tree = await mount('1');
  expect(lockShown(tree)).toBe(true);
  await act(async () => DeviceEventEmitter.emit('communication-session-active', true));
  expect(lockShown(tree)).toBe(false);
  await act(async () => DeviceEventEmitter.emit('communication-session-active', false));
  expect(lockShown(tree)).toBe(true);
});
