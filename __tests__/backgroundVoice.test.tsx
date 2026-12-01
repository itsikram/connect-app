// Spoken messages and live voice when the app leaves the screen (Android):
// - a speak_message socket event plays only while the app is on screen (the
//   push copy is played natively otherwise, so it is never heard twice);
// - a live voice session runs under the foreground service that keeps the
//   microphone and the app alive in the background, and stops it at the end.
import React from 'react';
import renderer, { act } from 'react-test-renderer';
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
jest.mock('../src/lib/callRingtone', () => ({ configureLiveVoiceAudio: jest.fn(async () => {}) }));
jest.mock('../src/lib/api', () => ({
  __esModule: true,
  default: { post: jest.fn(async () => ({ data: { appId: 'app', token: 'token' } })) },
}));
jest.mock('../src/contexts/SocketContext', () => ({
  useSocket: () => ({ on: jest.fn(), off: jest.fn(), emit: jest.fn() }),
}));
jest.mock('react-redux', () => ({ useSelector: (select: any) => select({ chat: { chats: [] } }) }));
jest.mock('../src/components/AgoraWebEngine', () => {
  const ReactActual = require('react');
  return ReactActual.forwardRef((_props: any, ref: any) => {
    ReactActual.useImperativeHandle(ref, () => ({ join: jest.fn(), leave: jest.fn(), enableAudio: jest.fn() }));
    return null;
  });
});
jest.mock('../src/components/LiveVoiceModal', () => () => null);
jest.mock('../src/lib/liveVoiceAutoMic', () => ({
  isLiveVoiceAutoMicEnabled: jest.fn(async () => false),
  setLiveVoiceAutoMicEnabled: jest.fn(async () => {}),
}));

import * as Speech from 'expo-speech';
import { ensureSpeakMessageListener, playSocketSpeakPayload } from '../src/lib/speakMessagePlayback';
import { startOngoingCallService } from '../src/lib/ongoingCall';
import { getActiveCallKind, setActiveCallKind } from '../src/lib/callSession';
import { emitStartLiveVoice, emitStopLiveVoice } from '../src/lib/liveVoiceEvents';
import LiveVoice from '../src/components/LiveVoice';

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

describe('live voice foreground service', () => {
  test('the helper starts it, labelled live voice, only during live voice', () => {
    startOngoingCallService({ isVideo: false, liveVoice: true, peerName: 'Rafi' });
    expect(native.startOngoingCall).not.toHaveBeenCalled();
    setActiveCallKind('liveVoice');
    startOngoingCallService({ isVideo: false, liveVoice: true, peerName: 'Rafi' });
    expect(native.startOngoingCall).toHaveBeenCalledWith({ isVideo: false, peerName: 'Rafi', liveVoice: true });
    setActiveCallKind(null);
    expect(native.stopOngoingCall).toHaveBeenCalled();
  });

  test('a live voice session starts it and stopping the session stops it', async () => {
    let tree!: renderer.ReactTestRenderer;
    await act(async () => {
      tree = renderer.create(<LiveVoice myId="aaaaaaaaaaaaaaaaaaaaaaaa" />);
    });
    await act(async () => {
      emitStartLiveVoice({ to: 'bbbbbbbbbbbbbbbbbbbbbbbb', channelName: 'a_b', connectName: 'Rafi' });
    });
    expect(getActiveCallKind()).toBe('liveVoice');
    expect(native.startOngoingCall).toHaveBeenCalledWith(
      expect.objectContaining({ liveVoice: true, isVideo: false, peerName: 'Rafi' }),
    );
    await act(async () => {
      emitStopLiveVoice();
    });
    expect(getActiveCallKind()).toBe(null);
    expect(native.stopOngoingCall).toHaveBeenCalled();
    await act(async () => {
      tree.unmount();
    });
  });
});

afterAll(() => {
  DeviceEventEmitter.removeAllListeners();
});
