// Per-connection ringtone / message sound: normalizing, the device-wide copy
// used by incoming-call alerts, and the chat settings shape.
const store: Record<string, string> = {};
jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: {
    getItem: jest.fn(async (key: string) => (key in store ? store[key] : null)),
    setItem: jest.fn(async (key: string, value: string) => {
      store[key] = value;
    }),
  },
}));
jest.mock('../src/lib/avCompat', () => ({
  Audio: { setAudioModeAsync: jest.fn(), Sound: { createAsync: jest.fn() } },
  InterruptionModeAndroid: {},
  InterruptionModeIOS: {},
}));

import {
  getConnectRingtoneId,
  getMessageChannelIdFor,
  normalizeConnectNotificationSound,
  normalizeConnectRingtone,
  persistConnectSounds,
  persistConnectSoundsMap,
  resolveIncomingRingtoneId,
} from '../src/lib/connectSounds';
import { normalizeConnectChatSettings } from '../src/utils/chatThemes';

describe('per-connection sounds', () => {
  test('normalizers', () => {
    expect(normalizeConnectRingtone('4')).toBe(4);
    expect(normalizeConnectRingtone(6)).toBeNull();
    expect(normalizeConnectRingtone(null)).toBeNull();
    expect(normalizeConnectNotificationSound('Bell')).toBe('bell');
    expect(normalizeConnectNotificationSound('default')).toBeNull();
    expect(normalizeConnectNotificationSound('loud')).toBeNull();
  });

  test('chat settings keep the sound fields (older entries get null)', () => {
    expect(normalizeConnectChatSettings({ themeId: 'classic' })).toMatchObject({
      ringtone: null,
      notificationSound: null,
    });
    expect(normalizeConnectChatSettings({ ringtone: 3, notificationSound: 'none' })).toMatchObject({
      ringtone: 3,
      notificationSound: 'none',
    });
  });

  test('incoming call: push ringtone, else the caller’s, else my default', async () => {
    await persistConnectSoundsMap({
      c1: { themeId: 'love', ringtone: 4, notificationSound: 'chime' },
      c2: { notificationSound: 'none' },
      c3: { themeId: 'classic' },
    });
    const myDefault = async () => '2';
    expect(await resolveIncomingRingtoneId('5', 'c1', myDefault)).toBe('5');
    expect(await resolveIncomingRingtoneId(undefined, 'c1', myDefault)).toBe('4');
    expect(await resolveIncomingRingtoneId(undefined, 'c2', myDefault)).toBe('2');
    expect(await resolveIncomingRingtoneId(undefined, undefined, myDefault)).toBe('2');
    // Only entries with a sound are stored.
    expect(Object.keys(JSON.parse(store['@connect_sounds_map']))).toEqual(['c1', 'c2']);
  });

  test('message channels per sender', async () => {
    expect(await getMessageChannelIdFor('c1')).toBe('messages_snd_chime_v1');
    expect(await getMessageChannelIdFor('c2')).toBe('messages_silent_v1');
    expect(await getMessageChannelIdFor('c3')).toBeNull();
  });

  test('a single change applies right away and can be cleared', async () => {
    await persistConnectSounds('c3', { ringtone: 1, notificationSound: 'pop' });
    expect(await getConnectRingtoneId('c3')).toBe('1');
    expect(await getMessageChannelIdFor('c3')).toBe('messages_snd_pop_v1');
    await persistConnectSounds('c3', { ringtone: null, notificationSound: null });
    expect(await getConnectRingtoneId('c3')).toBeNull();
    expect(await getMessageChannelIdFor('c3')).toBeNull();
  });
});
