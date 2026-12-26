// The ringtone of an incoming call in the app: which one, played by whom, and
// that it stops.
import { AppState, NativeModules, Platform } from 'react-native';

const mockStore: Record<string, string> = {};
jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: {
    getItem: async (key: string) => (key in mockStore ? mockStore[key] : null),
    setItem: async (key: string, value: string) => { mockStore[key] = value; },
    getAllKeys: async () => Object.keys(mockStore),
    multiGet: async (keys: string[]) => keys.map((key) => [key, mockStore[key] ?? null]),
    multiSet: async (pairs: [string, string][]) => { pairs.forEach(([key, value]) => { mockStore[key] = value; }); },
    multiRemove: async (keys: string[]) => { keys.forEach((key) => { delete mockStore[key]; }); },
  },
}));
const mockSounds: any[] = [];
jest.mock('../src/lib/avCompat', () => ({
  Audio: {
    setAudioModeAsync: async () => {},
    Sound: {
      createAsync: async (source: any) => {
        const sound = {
          source, playing: true,
          getStatusAsync: async () => ({ isLoaded: true, isPlaying: sound.playing }),
          stopAsync: async () => { sound.playing = false; },
          unloadAsync: async () => { sound.playing = false; },
        };
        mockSounds.push(sound);
        return { sound };
      },
    },
  },
  InterruptionModeAndroid: {}, InterruptionModeIOS: {},
}));
jest.mock('expo-notifications', () => ({
  AndroidAudioUsage: {}, AndroidAudioContentType: {},
  dismissNotificationAsync: async () => {}, getPresentedNotificationsAsync: async () => [],
}));
jest.mock('../src/lib/iosCallScreen', () => ({
  closeIosCallScreenRinging: async () => {}, isIosCallScreenRinging: () => false, showIosCallScreen: async () => false,
}));
jest.mock('../src/lib/expoGo', () => ({ getIncomingCallOsSound: () => 'default' }));
jest.mock('../src/utils/cacheManager', () => ({ isAppCacheKey: () => false }));
jest.mock('../src/lib/callNotificationService', () => ({ callNotificationService: null }));

import { isIncomingRingtonePlaying, playIncomingRingtone, stopIncomingRingtone } from '../src/lib/callRingtone';
import { parseIncomingCallNotificationData, startIncomingCallAlert, stopIncomingCallAlert } from '../src/lib/incomingCallAlerts';
import { getStoredRingtoneId, normalizeRingtoneId, persistRingtonePreference } from '../src/lib/ringtoneAssets';
import { getConnectRingtoneId, persistConnectSoundsMap } from '../src/lib/connectSounds';
import { claimAccountData } from '../src/lib/accountData';

const native = { ring: null as string | null, starts: [] as string[], fail: false };
const module = {
  startCallRingtone: async (id: string) => {
    if (native.fail) throw new Error('no player');
    native.ring = id;
    native.starts.push(id);
  },
  stopCallRingtone: async () => { native.ring = null; },
  cancelNativeIncomingCall: async () => true,
};
const setPlatform = (os: string) => Object.defineProperty(Platform, 'OS', { configurable: true, get: () => os });
Object.defineProperty(AppState, 'currentState', { configurable: true, get: () => 'active' });
const call = (extra = {}) => ({ callerId: 'peer', channelName: `c${Math.random()}`, isAudio: true, ...extra });

beforeEach(async () => {
  Object.keys(mockStore).forEach((key) => delete mockStore[key]);
  mockSounds.length = 0;
  Object.assign(native, { ring: null, starts: [], fail: false });
  NativeModules.CallNotificationModule = module;
  setPlatform('android');
  await persistConnectSoundsMap({});
});
afterEach(async () => {
  await stopIncomingCallAlert();
  setPlatform('ios');
});

describe('Android', () => {
  test('rings with the phone\'s own ring volume, not the media volume', async () => {
    await playIncomingRingtone('3');
    expect(native.ring).toBe('3');
    expect(mockSounds).toEqual([]);
    expect(isIncomingRingtonePlaying()).toBe(true);
    await stopIncomingRingtone();
    expect(native.ring).toBe(null);
    expect(isIncomingRingtonePlaying()).toBe(false);
  });

  test('asked twice it goes on without starting again', async () => {
    await playIncomingRingtone('3');
    await playIncomingRingtone('3');
    expect(native.starts).toEqual(['3']);
  });

  test('stopped while it starts: silent', async () => {
    const starting = playIncomingRingtone('2');
    await stopIncomingRingtone();
    await starting;
    expect(native.ring).toBe(null);
    expect(isIncomingRingtonePlaying()).toBe(false);
  });

  test('without the native player (or when it fails) the app\'s own player rings', async () => {
    native.fail = true;
    jest.spyOn(console, 'warn').mockImplementationOnce(() => {});
    await playIncomingRingtone('2');
    expect(mockSounds.filter((s) => s.playing)).toHaveLength(1);
    await stopIncomingRingtone();
    delete NativeModules.CallNotificationModule;
    await playIncomingRingtone('2');
    expect(mockSounds.filter((s) => s.playing)).toHaveLength(1);
    await stopIncomingRingtone();
    expect(mockSounds.filter((s) => s.playing)).toHaveLength(0);
  });
});

test('iPhone: the app\'s own player rings and stops', async () => {
  setPlatform('ios');
  await playIncomingRingtone('4');
  expect(native.starts).toEqual([]);
  expect(mockSounds.filter((s) => s.playing)).toHaveLength(1);
  await stopIncomingRingtone();
  expect(mockSounds.filter((s) => s.playing)).toHaveLength(0);
});

describe('which ringtone', () => {
  const ringFor = async (payload: any) => {
    await startIncomingCallAlert(payload);
    await new Promise((resolve) => setTimeout(resolve, 20));
    return native.ring;
  };

  test('the one the server chose, else this caller\'s, else my default', async () => {
    await persistRingtonePreference(2);
    await persistConnectSoundsMap({ peer: { ringtone: 5 } });
    expect(await ringFor(call({ ringtoneId: '4' }))).toBe('4');
    await stopIncomingCallAlert();
    expect(await ringFor(call())).toBe('5');
    await stopIncomingCallAlert();
    expect(await ringFor(call({ callerId: 'someone else' }))).toBe('2');
  });

  test('a push that names none does not become ringtone 1', () => {
    const push = { type: 'incoming_call', callerId: 'peer', channelName: 'c', isAudio: 'true' };
    expect(parseIncomingCallNotificationData(push)?.ringtoneId).toBeUndefined();
    expect(parseIncomingCallNotificationData({ ...push, ringtoneId: '' })?.ringtoneId).toBeUndefined();
    expect(parseIncomingCallNotificationData({ ...push, ringtoneId: '4' })?.ringtoneId).toBe('4');
  });

  test('only ringtones that exist', () => {
    expect([1, '5', 2.5, 0, 6, null, 'x', undefined].map(normalizeRingtoneId)).toEqual(['1', '5', '1', '1', '1', '1', '1', '1']);
  });

  test('each account on the phone keeps its own ringtones', async () => {
    await claimAccountData('ann');
    await persistRingtonePreference(3);
    await persistConnectSoundsMap({ peer: { ringtone: 5 } });
    await claimAccountData('bob');
    expect(await getStoredRingtoneId()).toBe('1');
    expect(await getConnectRingtoneId('peer')).toBe(null);
    await claimAccountData('ann');
    expect(await getStoredRingtoneId()).toBe('3');
    expect(await getConnectRingtoneId('peer')).toBe('5');
  });
});
