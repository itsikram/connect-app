// iPhone builds with Apple push: a call arrives as an Apple call push, also
// after the app was closed, and shows on the iPhone's call screen before
// JavaScript runs. These tests cover what JavaScript then does with it
// (iosCallScreen.ts) and how the phone's address for those pushes reaches the
// server (iosVoipPush.ts). The native side is stubbed.
import { DeviceEventEmitter, Platform } from 'react-native';

const mockListeners: Record<string, (...args: any[]) => void> = {};
const mockEndCallKit = jest.fn(async (..._args: any[]) => {});
const mockNative = {
  enabled: true,
  token: 'ab'.repeat(32) as string | null,
  pushed: [] as any[],
};
jest.mock('../src/lib/iosBackground', () => ({
  callKitAvailable: () => true,
  showCallKitIncomingCall: async () => true,
  endCallKitCall: (...args: any[]) => mockEndCallKit(...args),
  onCallKitAnswer: (listener: any) => { mockListeners.answer = listener; return { remove() {} }; },
  onCallKitEnd: (listener: any) => { mockListeners.end = listener; return { remove() {} }; },
  onCallKitMute: (listener: any) => { mockListeners.mute = listener; return { remove() {} }; },
  voipPushEnabled: () => mockNative.enabled,
  readVoipPushToken: async () => (mockNative.enabled ? mockNative.token : null),
  onVoipPushToken: (listener: any) => { mockListeners.token = listener; return { remove() {} }; },
  takePushedCalls: async () => mockNative.pushed.splice(0),
  onPushedCall: (listener: any) => { mockListeners.pushed = listener; return { remove() {} }; },
  onPushedCallTimeout: (listener: any) => { mockListeners.timeout = listener; return { remove() {} }; },
}));
const mockAction = jest.fn(async (..._args: any[]) => {});
jest.mock('../src/lib/callNotificationActions', () => ({
  handleIncomingCallNotificationAction: (...args: any[]) => mockAction(...args),
}));
const mockStartAlert = jest.fn(async (..._args: any[]) => {});
const mockStopHandled = jest.fn(async (..._args: any[]) => {});
jest.mock('../src/lib/incomingCallAlerts', () => ({
  startIncomingCallAlert: (...args: any[]) => mockStartAlert(...args),
  stopRingingForHandledCall: (...args: any[]) => mockStopHandled(...args),
}));
jest.mock('../src/lib/accountVault', () => ({
  loadAccounts: async () => {},
  isForOtherAccount: (data: any) => data?.accountId === 'other',
}));
const mockNotifyRinging = jest.fn(async (..._args: any[]) => {});
jest.mock('../src/lib/callStatus', () => ({ notifyCallerRinging: (...args: any[]) => mockNotifyRinging(...args) }));
const mockPost = jest.fn(async (..._args: any[]): Promise<any> => ({ data: { state: 'ringing' } }));
jest.mock('../src/lib/api', () => ({ __esModule: true, default: { post: (...args: any[]) => mockPost(...args) } }));
const mockHandled = jest.fn((_channel?: string) => false);
jest.mock('../src/lib/callSession', () => ({ wasCallHandled: (channel?: string) => mockHandled(channel) }));
jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);

import AsyncStorage from '@react-native-async-storage/async-storage';
import { CALL_EVENTS } from '../src/lib/callEvents';
import { isIosCallScreenRinging, startIosCallPushes } from '../src/lib/iosCallScreen';
import {
  VOIP_TOKEN_STORAGE_KEY,
  getVoipDeviceToken,
  isVoipDeviceToken,
  registerVoipToken,
  unregisterVoipToken,
  voipDeviceToken,
} from '../src/lib/iosVoipPush';

const initialOS = Platform.OS;
beforeAll(() => { Platform.OS = 'ios'; });
afterAll(() => { Platform.OS = initialOS; });
beforeEach(() => {
  jest.clearAllMocks();
  mockPost.mockImplementation(async () => ({ data: { state: 'ringing' } }));
  mockHandled.mockImplementation(() => false);
});
const flush = async () => {
  for (let i = 0; i < 6; i += 1) await new Promise((resolve) => setTimeout(resolve, 0));
};
const pushed = (id: string, state: string, more: Record<string, string> = {}) => ({
  id, state, type: 'incoming_call', channelName: id, callerId: 'rahim', callerName: 'Rahim',
  callerProfilePic: 'r.jpg', isAudio: 'true', ringtoneId: '2', accountId: 'me', ...more,
});
const data = (id: string, more: Record<string, string> = {}) => ({
  type: 'incoming_call', callerId: 'rahim', callerName: 'Rahim', callerProfilePic: 'r.jpg',
  channelName: id, isAudio: 'true', ringtoneId: '2', accountId: 'me', ...more,
});

describe('calls that arrived as an Apple call push', () => {
  it('takes over what happened before the app code was running', async () => {
    const shown = jest.fn();
    const sub = DeviceEventEmitter.addListener(CALL_EVENTS.INCOMING_FROM_PUSH, shown);
    mockNative.pushed = [pushed('p-answered', 'answered'), pushed('p-declined', 'declined'), pushed('p-ringing', 'ringing')];

    startIosCallPushes();
    await flush();

    // Answered and declined on the iPhone's call screen before JavaScript had loaded.
    expect(mockAction).toHaveBeenCalledWith(data('p-answered'), 'accept_call');
    expect(mockAction).toHaveBeenCalledWith(data('p-declined'), 'reject_call');
    expect(mockAction).toHaveBeenCalledTimes(2);

    // Still ringing: the app treats it as a call that arrived here.
    expect(isIosCallScreenRinging('p-ringing')).toBe(true);
    expect(mockStartAlert).toHaveBeenCalledTimes(1);
    expect(mockStartAlert).toHaveBeenCalledWith({
      callerId: 'rahim', callerName: 'Rahim', callerProfilePic: 'r.jpg', channelName: 'p-ringing', isAudio: true, ringtoneId: '2',
    });
    expect(shown).toHaveBeenCalledWith(expect.objectContaining({ from: 'rahim', channelName: 'p-ringing', isAudio: true }));
    expect(mockNotifyRinging).toHaveBeenCalledWith('rahim');
    expect(mockPost).toHaveBeenCalledWith('/notification/call/state', { channelName: 'p-ringing', callerId: 'rahim' });
    expect(mockEndCallKit).not.toHaveBeenCalled();

    // Answering it now goes the same way as the notification's Accept.
    mockListeners.answer('p-ringing');
    await flush();
    expect(mockAction).toHaveBeenLastCalledWith(data('p-ringing'), 'accept_call');
    expect(isIosCallScreenRinging('p-ringing')).toBe(false);
    sub.remove();
  });

  it('never passes the same answer on twice', async () => {
    // The answer came as an event before the call's state was read.
    mockListeners.answer('p-race');
    mockListeners.pushed(pushed('p-race', 'answered'));
    mockListeners.pushed(pushed('p-race', 'answered'));
    mockListeners.pushed(pushed('p-answered', 'answered'));
    await flush();
    expect(mockAction).toHaveBeenCalledTimes(1);
    expect(mockAction).toHaveBeenCalledWith(data('p-race'), 'accept_call');
  });

  it('stops ringing when the caller hung up before the phone was connected', async () => {
    mockPost.mockImplementation(async () => ({ data: { state: 'finished' } }));
    mockListeners.pushed(pushed('p-over', 'ringing'));
    await flush();
    expect(mockEndCallKit).toHaveBeenCalledWith('p-over', 'remote');
    expect(mockStopHandled).toHaveBeenCalledWith('p-over');
    expect(isIosCallScreenRinging('p-over')).toBe(false);
  });

  it('keeps ringing when an older server cannot say how the call stands', async () => {
    mockPost.mockImplementation(async () => { throw new Error('404'); });
    mockListeners.pushed(pushed('p-old-server', 'ringing'));
    await flush();
    expect(isIosCallScreenRinging('p-old-server')).toBe(true);
    expect(mockEndCallKit).not.toHaveBeenCalled();

    // Rang out with no word from the server: the app stops ringing too.
    mockListeners.timeout('p-old-server');
    await flush();
    expect(isIosCallScreenRinging('p-old-server')).toBe(false);
    expect(mockStopHandled).toHaveBeenCalledWith('p-old-server');
  });

  it('closes the call screen for a push that comes after the call was handled in the app', async () => {
    mockHandled.mockImplementation(() => true);
    mockListeners.pushed(pushed('p-late', 'ringing'));
    await flush();
    expect(mockEndCallKit).toHaveBeenCalledWith('p-late', 'remote');
    expect(mockStartAlert).not.toHaveBeenCalled();
    expect(isIosCallScreenRinging('p-late')).toBe(false);
  });

  it("leaves another account's call to the iPhone's call screen, and declines it as that account", async () => {
    mockListeners.pushed(pushed('p-other', 'ringing', { accountId: 'other' }));
    await flush();
    expect(mockStartAlert).not.toHaveBeenCalled();
    expect(isIosCallScreenRinging('p-other')).toBe(true);

    mockListeners.end('p-other', false);
    await flush();
    expect(mockAction).toHaveBeenCalledWith(data('p-other', { accountId: 'other' }), 'reject_call');
  });

  it('does not leave the iPhone ringing for a push it cannot use', async () => {
    mockListeners.pushed({ id: 'push-123', state: 'ringing' });
    await flush();
    expect(mockEndCallKit).toHaveBeenCalledWith('push-123', 'failed');
    expect(mockStartAlert).not.toHaveBeenCalled();
  });
});

describe("the iPhone's address for call pushes", () => {
  const hex = 'ab'.repeat(32);
  const register = jest.fn(async (_token: string) => {});
  const unregister = jest.fn(async (_token: string) => {});
  beforeEach(async () => {
    mockNative.enabled = true;
    mockNative.token = hex;
    await AsyncStorage.clear();
  });

  it('is marked for the server and carries the ordinary push address', () => {
    expect(voipDeviceToken(hex, ' ExponentPushToken[a] ')).toBe(`apnsvoip:${hex};ExponentPushToken[a]`);
    expect(voipDeviceToken(hex)).toBe(`apnsvoip:${hex}`);
    expect(isVoipDeviceToken(`apnsvoip:${hex}`)).toBe(true);
    expect(isVoipDeviceToken('ExponentPushToken[a]')).toBe(false);
  });

  it('is registered, and the earlier one removed when it changes', async () => {
    expect(await registerVoipToken(register, unregister, 'ExponentPushToken[a]')).toBe(`apnsvoip:${hex};ExponentPushToken[a]`);
    expect(register).toHaveBeenCalledWith(`apnsvoip:${hex};ExponentPushToken[a]`);
    expect(unregister).not.toHaveBeenCalled();
    expect(await AsyncStorage.getItem(VOIP_TOKEN_STORAGE_KEY)).toBe(`apnsvoip:${hex};ExponentPushToken[a]`);

    await registerVoipToken(register, unregister, 'ExponentPushToken[b]');
    expect(unregister).toHaveBeenCalledWith(`apnsvoip:${hex};ExponentPushToken[a]`);
    expect(register).toHaveBeenLastCalledWith(`apnsvoip:${hex};ExponentPushToken[b]`);

    // Signing out removes what was registered last.
    await unregisterVoipToken(unregister);
    expect(unregister).toHaveBeenLastCalledWith(`apnsvoip:${hex};ExponentPushToken[b]`);
  });

  it('waits for Apple when the address is not there yet', async () => {
    mockNative.token = null;
    const waiting = getVoipDeviceToken(null, 1000);
    await flush();
    mockListeners.token('');
    mockListeners.token('cd'.repeat(32));
    expect(await waiting).toBe(`apnsvoip:${'cd'.repeat(32)}`);
    expect(await getVoipDeviceToken(null, 20)).toBeNull();
  });

  it('does nothing in a build without Apple call pushes', async () => {
    mockNative.enabled = false;
    expect(await registerVoipToken(register, unregister, 'ExponentPushToken[a]')).toBeNull();
    expect(register).not.toHaveBeenCalled();
    expect(await AsyncStorage.getItem(VOIP_TOKEN_STORAGE_KEY)).toBeNull();
  });
});
