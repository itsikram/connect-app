// "Reply" on a message notification (iPhone part): what is typed there is sent
// as a message to the person the notification came from, once.
import { Platform } from 'react-native';

const mockPost = jest.fn(async (..._args: any[]) => ({ status: 200 }));
const mockSendFor = jest.fn(async (..._args: any[]) => {});
const mockSetCategory = jest.fn(async (..._args: any[]) => {});
const mockSchedule = jest.fn(async (..._args: any[]) => 'id');
let mockOtherAccount = false;

jest.mock('expo-notifications', () => ({
  setNotificationCategoryAsync: (...args: any[]) => mockSetCategory(...args),
  scheduleNotificationAsync: (...args: any[]) => mockSchedule(...args),
}));
jest.mock('../src/lib/api', () => ({ __esModule: true, default: { post: (...args: any[]) => mockPost(...args) } }));
jest.mock('../src/lib/accountVault', () => ({ isForOtherAccount: () => mockOtherAccount }));
jest.mock('../src/lib/accountSessions', () => ({ sendMessageFor: (...args: any[]) => mockSendFor(...args) }));
jest.mock('../src/lib/connectSounds', () => ({ getMessageSoundFileFor: async () => 'default' }));
jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: { getItem: async () => null },
}));

import {
  MESSAGE_CATEGORY,
  REPLY_ACTION,
  configureMessageReplyCategory,
  sendMessageReply,
} from '../src/lib/messageReply';
import { presentIosMessageNotification } from '../src/lib/iosMessageNotifications';

const setPhone = (os: 'ios' | 'android') =>
  Object.defineProperty(Platform, 'OS', { configurable: true, get: () => os });

let serial = 0;
const reply = (text: string, data: Record<string, any> = { type: 'chat', senderId: 'friend1', senderName: 'Rahim' }) =>
  ({
    actionIdentifier: REPLY_ACTION,
    userText: text,
    notification: { request: { identifier: `msg_${(serial += 1)}`, content: { data } } },
  }) as any;

beforeEach(() => {
  jest.clearAllMocks();
  mockOtherAccount = false;
  mockPost.mockImplementation(async () => ({ status: 200 }));
  setPhone('ios');
});

describe('the Reply button', () => {
  it('is set up on iPhone, with a field to type in', async () => {
    await configureMessageReplyCategory();
    expect(mockSetCategory).toHaveBeenCalledTimes(1);
    const [category, actions] = mockSetCategory.mock.calls[0];
    expect(category).toBe(MESSAGE_CATEGORY);
    expect(actions).toHaveLength(1);
    expect(actions[0].identifier).toBe(REPLY_ACTION);
    expect(actions[0].textInput).toBeTruthy();
    // Sent in the background: the app does not come to the front.
    expect(actions[0].options.opensAppToForeground).toBe(false);
    expect(actions[0].options.isAuthenticationRequired).toBe(true);
  });

  it('is left to the native side on Android', async () => {
    setPhone('android');
    await configureMessageReplyCategory();
    expect(mockSetCategory).not.toHaveBeenCalled();
  });

  it('is on a message notification, but not on a secure one', async () => {
    await presentIosMessageNotification({
      myId: 'me',
      message: { _id: 'm1', senderId: 'friend1', message: 'Hi', messageType: 'text' },
      senderName: 'Rahim',
    });
    await presentIosMessageNotification({
      myId: 'me',
      message: { _id: 'm2', senderId: 'friend1', message: 'x', messageType: 'secure' },
      senderName: 'Rahim',
    });
    const [plain, secure] = mockSchedule.mock.calls.map(call => call[0].content);
    expect(plain.categoryIdentifier).toBe(MESSAGE_CATEGORY);
    expect(secure.categoryIdentifier).toBeUndefined();
  });
});

describe('a reply typed on a notification', () => {
  it('is sent to the person the notification came from', async () => {
    expect(await sendMessageReply(reply('  On my way  '))).toBe(true);
    expect(mockPost).toHaveBeenCalledTimes(1);
    const [path, body] = mockPost.mock.calls[0];
    expect(path).toBe('/message/send');
    expect(body).toMatchObject({ receiverId: 'friend1', message: 'On my way', messageType: 'text' });
    expect(body.tempId).toMatch(/^notification-/);
    expect(mockSchedule).not.toHaveBeenCalled();
  });

  it('is sent once when the phone hands it over twice', async () => {
    const response = reply('Yes');
    await sendMessageReply(response);
    // Again, as "the last response" when the app was started for it.
    expect(await sendMessageReply(response)).toBe(true);
    expect(mockPost).toHaveBeenCalledTimes(1);
  });

  it('leaves an ordinary tap alone', async () => {
    const tap = { ...reply('x'), actionIdentifier: 'expo.modules.notifications.actions.DEFAULT' };
    expect(await sendMessageReply(tap)).toBe(false);
    expect(await sendMessageReply(null)).toBe(false);
    expect(mockPost).not.toHaveBeenCalled();
  });

  it('sends nothing when nothing was typed', async () => {
    expect(await sendMessageReply(reply('   '))).toBe(true);
    expect(mockPost).not.toHaveBeenCalled();
  });

  it('goes out as the account the notification was for', async () => {
    mockOtherAccount = true;
    const data = { type: 'chat', senderId: 'friend2', senderName: 'Karim', accountId: 'other' };
    await sendMessageReply(reply('Hello', data));
    expect(mockPost).not.toHaveBeenCalled();
    expect(mockSendFor).toHaveBeenCalledTimes(1);
    expect(mockSendFor.mock.calls[0][0]).toBe(data);
    expect(mockSendFor.mock.calls[0][1]).toMatchObject({ receiverId: 'friend2', message: 'Hello' });
  });

  it('says so when it could not be sent, and a tap on that opens the chat', async () => {
    mockPost.mockImplementation(async () => {
      throw new Error('offline');
    });
    await sendMessageReply(reply('Call me'));
    expect(mockSchedule).toHaveBeenCalledTimes(1);
    const { content } = mockSchedule.mock.calls[0][0];
    expect(content.title).toBe('Reply to Rahim not sent');
    expect(content.body).toBe('Call me');
    expect(content.data).toMatchObject({ type: 'chat', senderId: 'friend1' });
    // The notice itself has no Reply button.
    expect(content.categoryIdentifier).toBeUndefined();
  });
});
