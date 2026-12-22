/**
 * People nearby in the app: the one-time question, reporting the position
 * while the app is open, and the "near you" card.
 */
import React from 'react';
import renderer, { act } from 'react-test-renderer';
import { AppState, DeviceEventEmitter, Text } from 'react-native';

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);
jest.mock('react-native-safe-area-context', () => require('react-native-safe-area-context/jest/mock').default);
jest.mock('react-native-vector-icons/MaterialIcons', () => 'Icon', { virtual: true });
jest.mock('@expo/vector-icons', () => ({ MaterialIcons: 'Icon' }), { virtual: true });

const handlers: Record<string, (data: any) => void> = {};
jest.mock('../src/contexts/SocketContext', () => ({
  useSocket: () => ({
    emit: jest.fn(),
    on: (event: string, cb: any) => { handlers[event] = cb; },
    off: (event: string) => { delete handlers[event]; },
  }),
}));
jest.mock('../src/contexts/ThemeContext', () => {
  const { themes } = jest.requireActual('../src/theme/colors');
  return { useTheme: () => ({ colors: themes.dark, isDarkMode: true }) };
});
const mockToast = { showSuccess: jest.fn(), showError: jest.fn(), showInfo: jest.fn() };
jest.mock('../src/contexts/ToastContext', () => ({ useToast: () => mockToast }));

let mockSettings: Record<string, any> = {};
const mockUpdateSettings = jest.fn(async (patch: Record<string, any>) => {
  mockSettings = { ...mockSettings, ...patch };
  return true;
});
jest.mock('../src/contexts/SettingsContext', () => ({
  useSettings: () => ({ settings: mockSettings, updateSettings: (...args: any[]) => (mockUpdateSettings as any)(...args) }),
}));

const mockPost = jest.fn();
const mockGet = jest.fn();
const mockSendRequest = jest.fn();
jest.mock('../src/lib/api', () => ({
  __esModule: true,
  default: { post: (...args: any[]) => mockPost(...args), get: (...args: any[]) => mockGet(...args) },
  connectAPI: { sendConnectRequest: (...args: any[]) => mockSendRequest(...args) },
}));

let mockPermission = 'granted';
const mockRequestPermission = jest.fn(async () => ({ status: mockPermission }));
const mockCurrentPosition = jest.fn(async () => ({ coords: { latitude: 23.8103, longitude: 90.4125, accuracy: 12 } }));
jest.mock('expo-location', () => ({
  Accuracy: { High: 4 },
  getForegroundPermissionsAsync: async () => ({ status: mockPermission }),
  requestForegroundPermissionsAsync: () => mockRequestPermission(),
  getCurrentPositionAsync: () => mockCurrentPosition(),
  getLastKnownPositionAsync: async () => null,
}));

let mockCallBusy = false;
jest.mock('../src/lib/callSession', () => ({ isCallBusy: () => mockCallBusy }));
const mockNavigate = jest.fn();
jest.mock('../src/lib/navigationService', () => ({ navigate: (...args: any[]) => mockNavigate(...args) }));
jest.mock('../src/components/ProfileImage', () => 'ProfileImage');
jest.mock('../src/components/glass/GlassSurface', () => {
  const { View } = require('react-native');
  return { __esModule: true, default: ({ children, ...rest }: any) => require('react').createElement(View, rest, children) };
});
jest.mock('../src/components/glass/GlassButton', () => {
  const { Pressable, Text: T } = require('react-native');
  const R = require('react');
  return {
    __esModule: true,
    default: ({ title, onPress, disabled, loading }: any) =>
      R.createElement(Pressable, { onPress, disabled: disabled || loading, accessibilityLabel: title }, R.createElement(T, null, title)),
  };
});
jest.mock('../src/components/glass/motion', () => ({ useReduceMotion: () => true }));
jest.mock('../src/components/RelationshipPickerModal', () => {
  const { Pressable, Text: T } = require('react-native');
  const R = require('react');
  return {
    __esModule: true,
    default: ({ visible, onSubmit }: any) =>
      visible
        ? R.createElement(Pressable, { onPress: () => onSubmit(['Friend']), accessibilityLabel: 'Pick friend' }, R.createElement(T, null, 'Pick friend'))
        : null,
  };
});

import AsyncStorage from '@react-native-async-storage/async-storage';
import NearbyPeopleHost from '../src/components/nearby/NearbyPeopleHost';
import { setAppLockShown } from '../src/lib/appLockState';
import { INTRO_DELAY_MS, REPORT_EVERY_MS } from '../src/lib/nearbyPeople';

const RAFI = { _id: 'p2', fullName: 'Rafi Ahmed', username: 'rafi', profilePic: '', bio: 'Tea first', isVerified: false, mutualConnects: 2 };

// The first render loads a lot; on a busy PC that alone can pass 5 seconds.
jest.setTimeout(60000);

let tree: renderer.ReactTestRenderer;
let hereReply: any;

const textOf = () =>
  tree.root.findAllByType(Text).map((t) => {
    const c = t.props.children;
    return Array.isArray(c) ? c.join('') : String(c);
  }).join(' | ');
const press = (label: string) => {
  const button = tree.root.findAll((node) => node.props.accessibilityLabel === label && typeof node.props.onPress === 'function')[0];
  if (!button) throw new Error(`no button ${label}`);
  return act(async () => { await button.props.onPress(); });
};
const flush = () => act(async () => { for (let i = 0; i < 8; i += 1) await Promise.resolve(); });
const open = async (nearbyPeople: any) => {
  mockSettings = { nearbyPeople };
  act(() => { tree = renderer.create(<NearbyPeopleHost myId="me" />); });
  await flush();
};
const rerender = async () => {
  act(() => tree.update(<NearbyPeopleHost myId="me" />));
  await flush();
};
const posts = (url: string) => mockPost.mock.calls.filter((call) => call[0] === url);

beforeEach(async () => {
  jest.useFakeTimers();
  await AsyncStorage.clear();
  Object.keys(handlers).forEach((key) => delete handlers[key]);
  (AppState as any).currentState = 'active';
  mockPermission = 'granted';
  mockCallBusy = false;
  hereReply = { mode: 'on', person: null };
  mockNavigate.mockClear();
  mockRequestPermission.mockClear();
  mockCurrentPosition.mockClear();
  mockUpdateSettings.mockClear();
  Object.values(mockToast).forEach((fn) => fn.mockClear());
  mockGet.mockReset();
  mockGet.mockImplementation(async () => ({ data: { mode: 'ask' } }));
  mockPost.mockReset();
  mockPost.mockImplementation(async (url: string) => (url === '/nearby/here' ? { data: hereReply } : { data: { ok: true } }));
  mockSendRequest.mockReset();
  mockSendRequest.mockImplementation(async () => ({ data: {} }));
  act(() => setAppLockShown(false));
});
afterEach(() => {
  act(() => tree?.unmount());
  jest.useRealTimers();
});

test('off: reads no location, listens to nothing, shows nothing', async () => {
  await open('off');
  act(() => { jest.advanceTimersByTime(INTRO_DELAY_MS + REPORT_EVERY_MS); });
  await flush();
  expect(mockCurrentPosition).not.toHaveBeenCalled();
  expect(handlers['nearby:person']).toBeUndefined();
  expect(mockPost).not.toHaveBeenCalled();
  expect(tree.toJSON()).toBeNull();
});

test('on: reports where the phone is and shows the person the server answers with', async () => {
  hereReply = { mode: 'on', person: RAFI };
  await open('on');
  // lat / lon / acc, never latitude / longitude (those would be stored).
  expect(posts('/nearby/here')).toEqual([['/nearby/here', { lat: 23.8103, lon: 90.4125, acc: 12 }]]);
  expect(textOf()).toContain('Rafi Ahmed');
  expect(textOf()).toContain('2 connects in common');
  expect(textOf()).toContain('near you');
  expect(posts('/nearby/seen')).toEqual([['/nearby/seen', { profileId: 'p2' }]]);
});

test('on: reports again every few minutes', async () => {
  await open('on');
  expect(posts('/nearby/here')).toHaveLength(1);
  act(() => { jest.advanceTimersByTime(REPORT_EVERY_MS); });
  await flush();
  expect(posts('/nearby/here')).toHaveLength(2);
});

test('on, but location is not allowed: reads nothing and asks nothing', async () => {
  mockPermission = 'undetermined';
  await open('on');
  expect(mockCurrentPosition).not.toHaveBeenCalled();
  expect(mockRequestPermission).not.toHaveBeenCalled();
  expect(posts('/nearby/here')).toHaveLength(0);
});

test('in the background nothing is reported', async () => {
  (AppState as any).currentState = 'background';
  await open('on');
  expect(mockCurrentPosition).not.toHaveBeenCalled();
});

test('a person announced over the socket pops up once', async () => {
  await open('on');
  act(() => handlers['nearby:person']({ person: RAFI }));
  expect(textOf()).toContain('Rafi Ahmed');
  await press('Close');
  expect(tree.toJSON()).toBeNull();
  act(() => handlers['nearby:person']({ person: RAFI }));
  expect(tree.toJSON()).toBeNull();
  expect(posts('/nearby/seen')).toHaveLength(1);
});

test('while Connect is locked nothing pops up, and it is not counted as shown', async () => {
  await open('on');
  act(() => setAppLockShown(true));
  act(() => handlers['nearby:person']({ person: RAFI }));
  expect(tree.toJSON()).toBeNull();
  expect(posts('/nearby/seen')).toHaveLength(0);
  act(() => setAppLockShown(false));
  act(() => handlers['nearby:person']({ person: RAFI }));
  expect(textOf()).toContain('Rafi Ahmed');
});

test('a card on screen is hidden by the lock and comes back after the unlock', async () => {
  await open('on');
  act(() => handlers['nearby:person']({ person: RAFI }));
  act(() => setAppLockShown(true));
  expect(tree.toJSON()).toBeNull();
  act(() => setAppLockShown(false));
  expect(textOf()).toContain('Rafi Ahmed');
});

test('during a call nothing pops up, and a call starting closes the card', async () => {
  await open('on');
  mockCallBusy = true;
  act(() => handlers['nearby:person']({ person: RAFI }));
  expect(tree.toJSON()).toBeNull();
  mockCallBusy = false;
  act(() => handlers['nearby:person']({ person: RAFI }));
  expect(textOf()).toContain('Rafi Ahmed');
  act(() => { DeviceEventEmitter.emit('communication-session-active', true); });
  expect(tree.toJSON()).toBeNull();
});

test('View profile opens the profile and closes the card', async () => {
  await open('on');
  act(() => handlers['nearby:person']({ person: RAFI }));
  await press('View profile');
  expect(mockNavigate).toHaveBeenCalledWith('Home', { screen: 'ConnectProfile', initial: false, params: { connectId: 'p2' } });
  expect(tree.toJSON()).toBeNull();
});

test('Connect asks for the relationship and sends the request', async () => {
  await open('on');
  act(() => handlers['nearby:person']({ person: RAFI }));
  await press('Connect');
  await press('Pick friend');
  expect(mockSendRequest).toHaveBeenCalledWith('p2', ['Friend']);
  expect(mockToast.showSuccess).toHaveBeenCalledWith('Connect request sent to Rafi Ahmed');
  expect(tree.toJSON()).toBeNull();
});

test('never chosen: sends nothing, then asks once the person has settled in', async () => {
  await open('ask');
  expect(mockCurrentPosition).not.toHaveBeenCalled();
  expect(mockPost).not.toHaveBeenCalled();
  expect(tree.toJSON()).toBeNull();
  act(() => { jest.advanceTimersByTime(INTRO_DELAY_MS); });
  await flush();
  expect(textOf()).toContain('Meet people near you');
  expect(mockRequestPermission).not.toHaveBeenCalled();
});

test('Turn on asks the phone for the location, saves the choice and starts reporting', async () => {
  await open('ask');
  act(() => { jest.advanceTimersByTime(INTRO_DELAY_MS); });
  await flush();
  await press('Turn on');
  expect(mockRequestPermission).toHaveBeenCalledTimes(1);
  expect(mockUpdateSettings).toHaveBeenCalledWith({ nearbyPeople: true }, { undoOnFailure: true });
  await rerender();
  expect(textOf()).not.toContain('Meet people near you');
  expect(posts('/nearby/here')).toHaveLength(1);
});

test('No thanks saves the choice and nothing is ever sent', async () => {
  await open('ask');
  act(() => { jest.advanceTimersByTime(INTRO_DELAY_MS); });
  await flush();
  await press('No thanks');
  expect(mockUpdateSettings).toHaveBeenCalledWith({ nearbyPeople: false }, { undoOnFailure: true });
  await rerender();
  expect(mockRequestPermission).not.toHaveBeenCalled();
  expect(mockCurrentPosition).not.toHaveBeenCalled();
  expect(posts('/nearby/here')).toHaveLength(0);
});

test('closing the question without an answer does not save, and it is not asked again right away', async () => {
  await open('ask');
  act(() => { jest.advanceTimersByTime(INTRO_DELAY_MS); });
  await flush();
  await press('Close');
  await flush();
  expect(mockUpdateSettings).not.toHaveBeenCalled();
  act(() => tree.unmount());
  await open('ask');
  act(() => { jest.advanceTimersByTime(INTRO_DELAY_MS); });
  await flush();
  expect(tree.toJSON()).toBeNull();
});

test('the question is not shown when the choice was made on another device meanwhile', async () => {
  mockGet.mockImplementation(async () => ({ data: { mode: 'off' } }));
  await open('ask');
  act(() => { jest.advanceTimersByTime(INTRO_DELAY_MS); });
  await flush();
  expect(tree.toJSON()).toBeNull();
});

test('a server without the feature (nothing in the settings): the app does nothing', async () => {
  await open(undefined);
  act(() => { jest.advanceTimersByTime(INTRO_DELAY_MS + REPORT_EVERY_MS); });
  await flush();
  expect(mockCurrentPosition).not.toHaveBeenCalled();
  expect(mockGet).not.toHaveBeenCalled();
  expect(mockPost).not.toHaveBeenCalled();
  expect(tree.toJSON()).toBeNull();
});
