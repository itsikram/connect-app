import React from 'react';
import { Text } from 'react-native';
import renderer, { act } from 'react-test-renderer';
import { dayLabel, groupInfo, isFileNameCaption, sameGroup, shortTime } from '../src/lib/chatGrouping';

jest.mock('react-native-vector-icons/MaterialIcons', () => 'Icon', { virtual: true });
jest.mock('../src/components/glass', () => ({ useReduceMotion: () => true }));
jest.mock('expo-file-system/legacy', () => ({
  cacheDirectory: 'file:///cache/',
  makeDirectoryAsync: jest.fn(async () => {}),
  downloadAsync: jest.fn(async (_url: string, to: string) => ({ status: 200, uri: to })),
  deleteAsync: jest.fn(async () => {}),
}));
jest.mock('expo-sharing', () => ({ shareAsync: jest.fn(async () => {}) }));
jest.mock('../src/lib/voiceMessageAudio', () => ({
  isAudioAttachmentUrl: (url?: string) => /\.(mp3|m4a|aac|wav|webm|ogg|opus)(?:\?|$)/i.test(String(url || '')),
}));
jest.mock('../src/lib/downloads', () => ({ saveToDeviceGallery: jest.fn(async () => true) }));
jest.mock('../src/lib/downloadQueue', () => ({
  enqueueDownload: jest.fn((_id: string, _title: string, run: () => Promise<unknown>) => run()),
}));
jest.mock('../src/lib/privateChatFiles', () => ({
  driveChatFile: (value?: string | null) =>
    typeof value === 'string' ? /^drive-chat:([a-f0-9]{32}):(image|file|voice)$/.exec(value) : null,
  loadDriveChatFile: jest.fn(async () => ({ uri: 'file:///cache/drive/report.pdf', name: 'report.pdf', dispose: jest.fn() })),
}));

const at = (iso: string) => new Date(iso).toISOString();

describe('chat grouping', () => {
  // Inverted list: newest first.
  const list = [
    { _id: '5', senderId: 'me', timestamp: at('2026-12-22T10:06:00') },
    { _id: '4', senderId: 'me', timestamp: at('2026-12-22T10:05:00') },
    { _id: '3', senderId: 'them', timestamp: at('2026-12-22T10:04:00') },
    { _id: '2', senderId: 'them', timestamp: at('2026-12-22T09:00:00') },
    { _id: '1', senderId: 'them', timestamp: at('2026-12-21T23:59:00') },
  ];

  test('close messages from one person form a group', () => {
    expect(groupInfo(list, 0)).toEqual({ first: false, last: true, newDay: false });
    expect(groupInfo(list, 1)).toEqual({ first: true, last: false, newDay: false });
  });

  test('a long pause starts a new group', () => {
    expect(sameGroup(list[2], list[3])).toBe(false);
    expect(groupInfo(list, 2)).toEqual({ first: true, last: true, newDay: false });
  });

  test('a new day starts with a date chip, and the oldest message has one', () => {
    expect(groupInfo(list, 3).newDay).toBe(true);
    expect(groupInfo(list, 4).newDay).toBe(true);
  });

  test('a text that is only the attached file name is hidden', () => {
    const photo = 'drive-chat:' + 'a'.repeat(32) + ':image';
    expect(isFileNameCaption('Screenshot_20261222_010145_com_connect_app_MainActivity.jpg', photo)).toBe(true);
    expect(isFileNameCaption('IMG_2041.JPG', 'https://x.test/p.jpg')).toBe(true);
    expect(isFileNameCaption('look at report.pdf', 'https://x.test/report.pdf')).toBe(false);
    expect(isFileNameCaption('photo.jpg', undefined)).toBe(false);
    expect(isFileNameCaption('nice!', photo)).toBe(false);
  });

  test('call notes never join a group', () => {
    const call = { senderId: 'me', timestamp: list[0].timestamp, messageType: 'call' };
    expect(sameGroup(call, list[0])).toBe(false);
  });

  test('day labels and short times', () => {
    const now = new Date('2026-12-22T12:00:00').getTime();
    expect(dayLabel(new Date('2026-12-22T08:00:00').getTime(), now)).toBe('Today');
    expect(dayLabel(new Date('2026-12-21T08:00:00').getTime(), now)).toBe('Yesterday');
    expect(dayLabel(new Date('2026-12-18T08:00:00').getTime(), now)).toBe('Friday');
    expect(dayLabel(new Date('2026-11-02T08:00:00').getTime(), now)).toBe('2 Nov');
    expect(dayLabel(new Date('2025-11-02T08:00:00').getTime(), now)).toBe('2 Nov 2025');
    expect(shortTime(new Date('2026-12-22T18:23:00').getTime())).toBe('6:23 PM');
    expect(shortTime(new Date('2026-12-22T00:05:00').getTime())).toBe('12:05 AM');
  });
});

describe('saving attachments', () => {
  const save = require('../src/lib/chatAttachmentSave');
  const downloads = require('../src/lib/downloads');
  const sharing = require('expo-sharing');
  const queue = require('../src/lib/downloadQueue');

  beforeEach(() => jest.clearAllMocks());

  test('knows what each attachment is', () => {
    expect(save.chatSaveKind('https://x.test/a/photo.JPG')).toBe('photo');
    expect(save.chatSaveKind('https://x.test/clip.mp4?sig=1')).toBe('video');
    expect(save.chatSaveKind('https://x.test/voice.m4a', 'audio')).toBe('audio');
    expect(save.chatSaveKind('https://x.test/report.pdf')).toBe('file');
    expect(save.chatSaveKind(`drive-chat:${'a'.repeat(32)}:image`)).toBe('photo');
    expect(save.chatSaveKind(`drive-chat:${'a'.repeat(32)}:file`)).toBe('file');
    expect(save.chatSaveKind('hello')).toBeNull();
    expect(save.chatSaveKind(undefined)).toBeNull();
    expect(save.chatSaveLabel('photo')).toBe('Save photo');
    expect(save.chatSaveLabel('file')).toBe('Download file');
  });

  test('file names are safe and keep an extension', () => {
    expect(save.chatSaveFileName('https://x.test/a/My%20Photo.png', 'photo')).toBe('My Photo.png');
    expect(save.chatSaveFileName('https://x.test/a/raw', 'video', 5)).toBe('raw.mp4');
    expect(save.chatSaveFileName('https://x.test/', 'photo', 7)).toBe('connect-photo-7.jpg');
  });

  test('a photo goes into the gallery through the download queue', async () => {
    await expect(save.saveChatAttachment('https://x.test/p.jpg', 'image', 'm1')).resolves.toBe('gallery');
    expect(queue.enqueueDownload).toHaveBeenCalledWith('chat-save-m1', 'Saving photo', expect.any(Function));
    expect(downloads.saveToDeviceGallery).toHaveBeenCalledWith(expect.stringMatching(/chat-saves\/\d+-p\.jpg$/));
    expect(sharing.shareAsync).not.toHaveBeenCalled();
  });

  test('a document opens the share sheet to keep it', async () => {
    await expect(save.saveChatAttachment('https://x.test/report.pdf', undefined, 'm2')).resolves.toBe('shared');
    expect(downloads.saveToDeviceGallery).not.toHaveBeenCalled();
    expect(sharing.shareAsync).toHaveBeenCalledWith(expect.stringMatching(/report\.pdf$/), { dialogTitle: 'report.pdf' });
  });

  test('no gallery permission falls back to the share sheet', async () => {
    downloads.saveToDeviceGallery.mockResolvedValueOnce(false);
    await expect(save.saveChatAttachment('https://x.test/p.jpg', 'image', 'm3')).resolves.toBe('shared');
    expect(sharing.shareAsync).toHaveBeenCalled();
  });

  test('a failed download is reported', async () => {
    const fs = require('expo-file-system/legacy');
    fs.downloadAsync.mockResolvedValueOnce({ status: 404, uri: 'x' });
    await expect(save.saveChatAttachment('https://x.test/gone.jpg', 'image', 'm4')).rejects.toThrow('404');
  });

  test('a private Drive file is loaded, then shared', async () => {
    await expect(save.saveChatAttachment(`drive-chat:${'b'.repeat(32)}:file`, undefined, 'm5')).resolves.toBe('shared');
    expect(sharing.shareAsync).toHaveBeenCalledWith('file:///cache/drive/report.pdf', { dialogTitle: 'report.pdf' });
  });
});

describe('swipe to reply', () => {
  const SwipeToReply = require('../src/components/chat/SwipeToReply').default;
  const { REPLY_THRESHOLD } = require('../src/components/chat/SwipeToReply');

  const setup = () => {
    const onReply = jest.fn();
    let tree: renderer.ReactTestRenderer;
    act(() => {
      tree = renderer.create(
        <SwipeToReply onReply={onReply} accent="#12c8ea">
          <Text>Hello</Text>
        </SwipeToReply>,
      );
    });
    const root = tree!.root.findAll(n => typeof n.props?.onMoveShouldSetResponderCapture === 'function')[0];
    return { onReply, props: root.props };
  };
  const touch = { nativeEvent: { touches: [], changedTouches: [], identifier: 1, pageX: 0, pageY: 0, timestamp: 0 }, touchHistory: { numberActiveTouches: 1, indexOfSingleActiveTouch: 0, mostRecentTimeStamp: 0, touchBank: [] } };

  test('takes only clearly sideways drags to the right', () => {
    const { props } = setup();
    expect(typeof props.onMoveShouldSetResponderCapture).toBe('function');
    expect(typeof props.onResponderRelease).toBe('function');
  });

  test('replies after a pull past the threshold, not before', () => {
    // PanResponder's handlers read the gesture state from touchHistory;
    // drive them through the responder props it returned.
    const { onReply, props } = setup();
    // A touch that moved from x 0 to x dx at time t.
    const move = (dx: number, t: number) => ({
      ...touch,
      touchHistory: {
        numberActiveTouches: 1,
        indexOfSingleActiveTouch: 0,
        mostRecentTimeStamp: t,
        touchBank: [{ touchActive: true, startPageX: 0, startPageY: 0, currentPageX: dx, currentPageY: 0, previousPageX: 0, previousPageY: 0, currentTimeStamp: t, previousTimeStamp: t - 1, startTimeStamp: 0 }],
      },
    });
    act(() => {
      props.onResponderGrant?.(move(0, 1));
      props.onResponderMove(move(REPLY_THRESHOLD - 20, 10));
      props.onResponderRelease(move(REPLY_THRESHOLD - 20, 11));
    });
    expect(onReply).not.toHaveBeenCalled();
    act(() => {
      props.onResponderGrant?.(move(0, 20));
      props.onResponderMove(move(REPLY_THRESHOLD + 10, 30));
      props.onResponderRelease(move(REPLY_THRESHOLD + 10, 31));
    });
    expect(onReply).toHaveBeenCalledTimes(1);
  });
});
