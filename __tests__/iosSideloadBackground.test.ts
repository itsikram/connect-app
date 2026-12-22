// The iPhone app installed with Sideloadly has no Apple push: calls ring on the
// iPhone's own call screen and messages get a notification from the app itself.
import { DeviceEventEmitter, Platform } from 'react-native';

const mockListeners: Record<string, (...args: any[]) => void> = {};
const mockShowCallKit = jest.fn(async (..._args: any[]) => true);
const mockEndCallKit = jest.fn(async (..._args: any[]) => {});
jest.mock('../src/lib/iosBackground', () => ({
  callKitAvailable: () => true,
  showCallKitIncomingCall: (...args: any[]) => mockShowCallKit(...args),
  endCallKitCall: (...args: any[]) => mockEndCallKit(...args),
  onCallKitAnswer: (listener: any) => { mockListeners.answer = listener; return { remove() {} }; },
  onCallKitEnd: (listener: any) => { mockListeners.end = listener; return { remove() {} }; },
  onCallKitMute: (listener: any) => { mockListeners.mute = listener; return { remove() {} }; },
}));
const mockAction = jest.fn(async (..._args: any[]) => {});
jest.mock('../src/lib/callNotificationActions', () => ({
  handleIncomingCallNotificationAction: (...args: any[]) => mockAction(...args),
}));
jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);
const mockSchedule = jest.fn(async (..._args: any[]) => 'id');
jest.mock('expo-notifications', () => ({ scheduleNotificationAsync: (...args: any[]) => mockSchedule(...args) }));
const mockSound = jest.fn(async (..._args: any[]) => 'default');
jest.mock('../src/lib/connectSounds', () => ({ getMessageSoundFileFor: (...args: any[]) => mockSound(...args) }));

import AsyncStorage from '@react-native-async-storage/async-storage';
import { CALL_EVENTS, emitLocalCallEnded } from '../src/lib/callEvents';
import { closeIosCallScreenRinging, isIosCallScreenRinging, showIosCallScreen } from '../src/lib/iosCallScreen';
import { presentIosMessageNotification } from '../src/lib/iosMessageNotifications';

const initialOS = Platform.OS;
beforeAll(() => { Platform.OS = 'ios'; });
afterAll(() => { Platform.OS = initialOS; });
beforeEach(() => jest.clearAllMocks());
const flush = () => new Promise((resolve) => setTimeout(resolve, 0));
const call = (channelName: string, isAudio = true) => ({
  callerId: 'rahim', callerName: 'Rahim', callerProfilePic: 'r.jpg', channelName, isAudio, ringtoneId: '2',
});

describe('the iPhone call screen', () => {
  it('rings with the caller and answers as the notification Accept does', async () => {
    expect(await showIosCallScreen(call('c1'))).toBe(true);
    expect(mockShowCallKit).toHaveBeenCalledWith('c1', 'Rahim', false);
    expect(isIosCallScreenRinging('c1')).toBe(true);

    mockListeners.answer('c1');
    await flush();
    expect(mockAction).toHaveBeenCalledWith(
      {
        type: 'incoming_call', callerId: 'rahim', callerName: 'Rahim', callerProfilePic: 'r.jpg',
        channelName: 'c1', isAudio: 'true', ringtoneId: '2',
      },
      'accept_call',
    );
    expect(isIosCallScreenRinging('c1')).toBe(false);

    // Over in the app: the iPhone's call screen closes too.
    emitLocalCallEnded('c1');
    expect(mockEndCallKit).toHaveBeenCalledWith('c1', 'remote');
  });

  it('a video call shows as video', async () => {
    await showIosCallScreen(call('v1', false));
    expect(mockShowCallKit).toHaveBeenCalledWith('v1', 'Rahim', true);
    await closeIosCallScreenRinging('v1');
  });

  it('declines as the notification Decline does', async () => {
    await showIosCallScreen(call('c2'));
    mockListeners.end('c2', false);
    await flush();
    expect(mockAction).toHaveBeenCalledWith(expect.objectContaining({ channelName: 'c2' }), 'reject_call');
  });

  it('hanging up or muting there does the same in the app', async () => {
    const hangUp = jest.fn();
    const mute = jest.fn();
    const subs = [
      DeviceEventEmitter.addListener(CALL_EVENTS.HANG_UP, hangUp),
      DeviceEventEmitter.addListener(CALL_EVENTS.SET_MUTED, mute),
    ];
    await showIosCallScreen(call('c3'));
    mockListeners.answer('c3');
    mockListeners.mute('c3', true);
    expect(mute).toHaveBeenCalledWith({ channelName: 'c3', muted: true });
    mockListeners.end('c3', true);
    await flush();
    expect(hangUp).toHaveBeenCalledWith({ channelName: 'c3' });
    expect(mockAction).not.toHaveBeenCalledWith(expect.anything(), 'reject_call');
    subs.forEach((sub) => sub.remove());
  });

  it('stops ringing there when the call stops ringing in the app', async () => {
    await showIosCallScreen(call('c4'));
    await closeIosCallScreenRinging('c4');
    expect(mockEndCallKit).toHaveBeenCalledWith('c4', 'remote');
    expect(isIosCallScreenRinging('c4')).toBe(false);
    // Only once, and nothing for a call that is not ringing there.
    mockEndCallKit.mockClear();
    await closeIosCallScreenRinging('c4');
    expect(mockEndCallKit).not.toHaveBeenCalled();
  });

  it('says so when iOS refuses the call screen, so the app rings itself', async () => {
    mockShowCallKit.mockResolvedValueOnce(false);
    expect(await showIosCallScreen(call('c5'))).toBe(false);
    expect(isIosCallScreenRinging('c5')).toBe(false);
  });
});

describe('message notifications from the app itself', () => {
  const message = (extra: object = {}) => ({ _id: 'm1', senderId: 'rahim', receiverId: 'me', message: 'Hello there', ...extra });
  afterEach(() => AsyncStorage.clear());

  it('shows who wrote and what, and opens the chat when tapped', async () => {
    await presentIosMessageNotification({ myId: 'me', message: message(), senderName: 'Rahim Uddin', senderPP: 'r.jpg' });
    expect(mockSchedule).toHaveBeenCalledWith({
      identifier: 'msg_m1',
      content: expect.objectContaining({
        title: 'Rahim Uddin',
        body: 'Hello there',
        sound: 'default',
        data: expect.objectContaining({ type: 'chat', senderId: 'rahim', senderName: 'Rahim Uddin', senderPic: 'r.jpg' }),
      }),
      trigger: null,
    });
  });

  it('hides a secure message and its sender', async () => {
    await presentIosMessageNotification({
      myId: 'me', message: message({ messageType: 'secure', message: 'secret' }), senderName: 'Rahim Uddin', senderPP: 'r.jpg',
    });
    const { content } = mockSchedule.mock.calls[0][0] as any;
    expect(content.title).toBe('Rah…');
    expect(content.body).toBe('🔒 Secure message');
    expect(JSON.stringify(content)).not.toContain('secret');
    expect(content.data.senderPic).toBe('');
  });

  it('nothing for my own messages, or with message alerts off', async () => {
    await presentIosMessageNotification({ myId: 'rahim', message: message(), senderName: 'Me' });
    await AsyncStorage.setItem('@app_settings_me', JSON.stringify({ newMessageReceived: false }));
    await presentIosMessageNotification({ myId: 'me', message: message(), senderName: 'Rahim' });
    expect(mockSchedule).not.toHaveBeenCalled();
  });

  it('uses the sound picked for that person, and none for Silent', async () => {
    mockSound.mockResolvedValueOnce('msg_bell.wav').mockResolvedValueOnce('none');
    await presentIosMessageNotification({ myId: 'me', message: message(), senderName: 'Rahim' });
    await presentIosMessageNotification({ myId: 'me', message: message({ _id: 'm2' }), senderName: 'Rahim' });
    expect((mockSchedule.mock.calls[0][0] as any).content.sound).toBe('msg_bell.wav');
    expect((mockSchedule.mock.calls[1][0] as any).content.sound).toBeUndefined();
  });

  it('says what an attachment is when there is no text', async () => {
    await presentIosMessageNotification({
      myId: 'me', message: message({ message: '', attachment: 'https://x/y/photo.jpg' }), senderName: 'Rahim',
    });
    expect((mockSchedule.mock.calls[0][0] as any).content.body).toBe('Photo');
  });
});
