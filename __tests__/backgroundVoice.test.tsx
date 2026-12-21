// Spoken messages and calls when the app leaves the screen (Android):
// - a speak_message socket event plays only while the app is on screen (the
//   push copy is played natively otherwise, so it is never heard twice);
// - a call runs under the foreground service that keeps the microphone and
//   the app alive in the background, and stops it at the end.
import React from 'react';
import { act } from 'react-test-renderer';
import { AppState, DeviceEventEmitter, NativeModules, Platform } from 'react-native';

const mockSocketHandlers: Record<string, (payload: any) => void> = {};

jest.mock('expo-speech', () => ({
  speak: jest.fn(),
  stop: jest.fn(async () => {}),
  getAvailableVoicesAsync: jest.fn(async () => []),
}));
jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: { getItem: jest.fn(async () => null), setItem: jest.fn(async () => {}) },
}));
jest.mock('../src/lib/avCompat', () => ({
  Audio: {
    setIsEnabledAsync: jest.fn(async () => {}),
    setAudioModeAsync: jest.fn(async () => {}),
    requestPermissionsAsync: jest.fn(async () => ({ granted: true })),
  },
  InterruptionModeAndroid: { DuckOthers: 'duckOthers' },
  InterruptionModeIOS: { DuckOthers: 'duckOthers' },
}));
jest.mock('../src/lib/voiceMessageAudio', () => ({
  createPlayableVoiceSound: jest.fn(),
  isAudioAttachmentUrl: () => false,
}));
jest.mock('../src/lib/privateChatFiles', () => ({ driveChatFile: () => null, loadDriveChatFile: jest.fn() }));
jest.mock('../src/services/socketService', () => ({
  __esModule: true,
  default: { on: (event: string, handler: any) => { mockSocketHandlers[event] = handler; } },
}));

import * as Speech from 'expo-speech';
import { ensureSpeakMessageListener, playSocketSpeakPayload } from '../src/lib/speakMessagePlayback';
import { startOngoingCallService } from '../src/lib/ongoingCall';
import { setActiveCallKind } from '../src/lib/callSession';

const native = {
  startOngoingCall: jest.fn(async () => true),
  stopOngoingCall: jest.fn(async () => true),
  setLockScreenCallActive: jest.fn(async () => true),
};
let appState = 'active';

beforeAll(() => {
  Platform.OS = 'android';
  NativeModules.CallNotificationModule = native;
  Object.defineProperty(AppState, 'currentState', { get: () => appState, configurable: true });
});

beforeEach(() => {
  jest.clearAllMocks();
  (Speech.getAvailableVoicesAsync as jest.Mock).mockResolvedValue([]);
  (Speech.stop as jest.Mock).mockResolvedValue(undefined);
  appState = 'active';
  setActiveCallKind(null);
});

describe('speak_message from the socket', () => {
  test('is read aloud while the app is on screen', async () => {
    await playSocketSpeakPayload({ message: 'hello there', messageType: 'text' });
    expect((Speech.speak as jest.Mock)).toHaveBeenCalledWith('hello there', expect.objectContaining({ language: 'en-US' }));
  });

  test('is left to the native push player while the app is in the background', async () => {
    appState = 'background';
    await playSocketSpeakPayload({ message: 'second message', messageType: 'text' });
    expect((Speech.speak as jest.Mock)).not.toHaveBeenCalled();
  });

  test('the app-wide listener uses the same rule', async () => {
    ensureSpeakMessageListener();
    appState = 'background';
    mockSocketHandlers.speak_message({ message: 'from socket in background' });
    await act(async () => {});
    expect((Speech.speak as jest.Mock)).not.toHaveBeenCalled();
    appState = 'active';
    mockSocketHandlers.speak_message({ message: 'from socket on screen' });
    await act(async () => {});
    expect((Speech.speak as jest.Mock)).toHaveBeenCalledWith('from socket on screen', expect.anything());
  });
});

describe('call foreground service', () => {
  test('the helper starts it only during a call, and the end of the call stops it', () => {
    startOngoingCallService({ isVideo: false, peerName: 'Rafi' });
    expect(native.startOngoingCall).not.toHaveBeenCalled();
    setActiveCallKind('audio');
    startOngoingCallService({ isVideo: false, peerName: 'Rafi' });
    expect(native.startOngoingCall).toHaveBeenCalledWith({ isVideo: false, peerName: 'Rafi' });
    setActiveCallKind(null);
    expect(native.stopOngoingCall).toHaveBeenCalled();
  });
});

afterAll(() => {
  DeviceEventEmitter.removeAllListeners();
});
