// The secure message popup (src/components/SecureMessage.tsx): it stays open
// for as long as the message takes to read (lib/secureReadTime.ts).
import React from 'react';
import renderer, { act } from 'react-test-renderer';
import { AppState, Dimensions, Image, StyleSheet } from 'react-native';

jest.mock('expo-clipboard', () => ({ setStringAsync: jest.fn(async () => true) }));
jest.mock('expo-keep-awake', () => ({ useKeepAwake: jest.fn() }));
jest.mock('react-native-vector-icons/MaterialIcons', () => 'Icon', { virtual: true });
jest.mock('react-native-svg', () => ({ __esModule: true, default: 'Svg', Circle: 'Circle' }));
jest.mock('../src/components/SystemBarsModal', () => 'Modal');
jest.mock('../src/components/ProfileImage', () => 'ProfileImage');
jest.mock('../src/contexts/ThemeContext', () => ({
  useTheme: () => ({
    isDarkMode: true,
    colors: {
      primary: '#12C8EA',
      onPrimary: '#001014',
      surface: { primary: '#192225' },
      text: { primary: '#E0EAEE', secondary: '#A8B9C0' },
    },
  }),
}));
jest.mock('../src/lib/api', () => ({ __esModule: true, default: { post: jest.fn() } }));
const mockUnlock = { ok: true } as any;
jest.mock('../src/lib/deviceSecurity', () => ({
  authenticateWithDevice: jest.fn(async () => mockUnlock),
  explainDeviceAuthFailure: jest.fn(),
}));

const appStateHandlers = new Set<(s: string) => void>();
jest.spyOn(AppState, 'addEventListener').mockImplementation((_t: any, h: any) => {
  appStateHandlers.add(h);
  return { remove: () => appStateHandlers.delete(h) } as any;
});

import * as Clipboard from 'expo-clipboard';
import { useKeepAwake } from 'expo-keep-awake';
import api from '../src/lib/api';
import { bubbleCardMaxWidth } from '../src/lib/chatBubbleWidth';
import { SecureMessageBubble, SecureMessageViewer } from '../src/components/SecureMessage';

const words = (count: number) => Array(count).fill('word').join(' ');
const after = (seconds: number) => act(() => { jest.advanceTimersByTime(seconds * 1000); });
const textOf = (tree: renderer.ReactTestRenderer) => JSON.stringify(tree.toJSON());
const press = (tree: renderer.ReactTestRenderer, label: string) =>
  act(async () => {
    tree.root
      .findAll(n => typeof n.props.onPress === 'function' && n.findAll(c => c.props.children === label).length > 0)
      .pop()!
      .props.onPress();
  });

let tree: renderer.ReactTestRenderer;
const open = (content: { text: string; attachment: string }) => {
  const onClose = jest.fn();
  act(() => {
    tree = renderer.create(<SecureMessageViewer content={content} senderName="Rafi" onClose={onClose} />);
  });
  return onClose;
};

beforeEach(() => jest.useFakeTimers());
afterEach(() => {
  act(() => tree?.unmount());
  jest.useRealTimers();
  jest.clearAllMocks();
});

it('stays open as long as the message takes to read', () => {
  const short = open({ text: 'ok', attachment: '' });
  after(4.5);
  expect(short).not.toHaveBeenCalled();
  after(0.6);
  expect(short).toHaveBeenCalledTimes(1);
  act(() => tree.unmount());

  // 300 words: 2:03, where the old rule stopped at one minute.
  const long = open({ text: words(300), attachment: '' });
  expect(textOf(tree)).toContain('2:03');
  after(120);
  expect(long).not.toHaveBeenCalled();
  after(4);
  expect(long).toHaveBeenCalledTimes(1);
  expect(useKeepAwake).toHaveBeenCalled();
});

it('starts the time when the photo has loaded, and offers to retry', async () => {
  const onClose = open({ text: '', attachment: 'https://x.test/p.jpg' });
  after(25);
  expect(textOf(tree)).toContain('Time starts when the photo loads');
  act(() => tree.root.findByType(Image).props.onError());
  await press(tree, 'Try again');
  act(() => tree.root.findByType(Image).props.onLoad());
  after(17);
  expect(onClose).not.toHaveBeenCalled();
  after(2);
  expect(onClose).toHaveBeenCalledTimes(1);
});

it('gives up on a photo that never loads instead of staying open', () => {
  const onClose = open({ text: '', attachment: 'https://x.test/p.jpg' });
  after(31);
  expect(textOf(tree)).toContain('Try again');
  after(19);
  expect(onClose).toHaveBeenCalledTimes(1);
});

it('closes when the app is left', () => {
  const onClose = open({ text: words(50), attachment: '' });
  act(() => appStateHandlers.forEach(h => h('background')));
  expect(onClose).toHaveBeenCalled();
});

it('opens from the chat bubble once and reports it as opened on Done', async () => {
  (api.post as jest.Mock).mockResolvedValue({ data: { content: { text: 'meet at 7', attachment: '' } } });
  const onStateChange = jest.fn();
  act(() => {
    tree = renderer.create(
      <SecureMessageBubble
        msg={{ _id: 'm1', messageType: 'secure', secure: { state: 'sealed' } }}
        isMine={false}
        senderName="Rafi"
        textColor="#fff"
        metaColor="#aaa"
        accentColor="#12C8EA"
        onStateChange={onStateChange}
      />,
    );
  });
  await press(tree, 'View');
  expect(textOf(tree)).toContain('meet at 7');
  expect(onStateChange).not.toHaveBeenCalled();
  await press(tree, 'Done');
  expect(textOf(tree)).not.toContain('meet at 7');
  expect(onStateChange).toHaveBeenCalledWith('m1', 'opened', expect.any(String));
  expect(api.post).toHaveBeenLastCalledWith('/message/secure/finish', { messageId: 'm1' });
});

const pressIcon = (label: string) =>
  act(async () => {
    tree.root
      .findAll(n => n.props.accessibilityLabel === label && typeof n.props.onPress === 'function')
      .pop()!
      .props.onPress();
  });
const openFromBubble = async (props: any) => {
  const post = api.post as jest.Mock;
  post.mockResolvedValueOnce({ data: { content: { text: 'meet at 7', attachment: '' } } });
  act(() => {
    tree = renderer.create(
      <SecureMessageBubble
        msg={{ _id: 'm1', messageType: 'secure', secure: { state: 'sealed' } }}
        isMine={false}
        textColor="#fff"
        metaColor="#aaa"
        accentColor="#12C8EA"
        {...props}
      />,
    );
  });
  await press(tree, 'View');
  post.mockClear();
  return post;
};

it('stops the time while a finger is held on it, also while scrolling', () => {
  const onClose = open({ text: 'ok', attachment: '' });
  const backdrop = () => tree.root.findAll(n => n.props.onTouchCancel)[0].props;
  const scroll = () => tree.root.findAll(n => n.props.onScrollBeginDrag)[0].props;
  after(2);
  act(() => backdrop().onTouchStart());
  expect(textOf(tree)).toContain('"Paused"');
  after(60);
  expect(onClose).not.toHaveBeenCalled();
  // The list takes the finger over when it starts to scroll.
  act(() => backdrop().onTouchCancel());
  act(() => scroll().onScrollBeginDrag());
  after(60);
  expect(onClose).not.toHaveBeenCalled();
  act(() => scroll().onScrollEndDrag());
  expect(textOf(tree)).toContain('Press and hold to pause');
  after(2.4);
  expect(onClose).not.toHaveBeenCalled();
  after(1);
  expect(onClose).toHaveBeenCalledTimes(1);
});

it('copies the text', async () => {
  open({ text: 'code 4711', attachment: '' });
  await pressIcon('Copy text');
  expect(Clipboard.setStringAsync).toHaveBeenCalledWith('code 4711');
  expect(textOf(tree)).toContain('"Copied"');
  after(3.1);
  expect(textOf(tree)).not.toContain('"Copied"');
});

it('keeps the message to see again later', async () => {
  const onStateChange = jest.fn();
  const post = await openFromBubble({ onStateChange });
  post.mockResolvedValue({ data: { expiresAt: '2027-01-01T00:00:00.000Z' } });
  await pressIcon('See again later');
  expect(textOf(tree)).not.toContain('meet at 7');
  expect(post.mock.calls).toEqual([['/message/secure/keep', { messageId: 'm1' }]]);
  expect(onStateChange.mock.calls).toEqual([['m1', 'sealed', null, '2027-01-01T00:00:00.000Z']]);
});

it('unlocks the message into an ordinary one', async () => {
  const onUnlocked = jest.fn();
  const post = await openFromBubble({ onUnlocked });
  const unlocked = { messageId: 'm1', message: 'meet at 7', messageType: 'text' };
  post.mockResolvedValue({ data: unlocked });
  await pressIcon('Unlock: turn it into a normal message');
  expect(post.mock.calls).toEqual([['/message/secure/unlock', { messageId: 'm1' }]]);
  expect(onUnlocked).toHaveBeenCalledWith(unlocked);
});

it('stays open with the reason when keeping fails', async () => {
  const post = await openFromBubble({});
  post.mockRejectedValue({ response: { data: { message: 'This secure message has already vanished' } } });
  await pressIcon('See again later');
  expect(textOf(tree)).toContain('This secure message has already vanished');
  expect(textOf(tree)).toContain('meet at 7');
});

it('does not wipe a message that is being kept while the app is left', async () => {
  const onStateChange = jest.fn();
  const post = await openFromBubble({ onStateChange });
  let refuse: (e: Error) => void = () => {};
  post.mockReturnValueOnce(new Promise((_ok, no) => { refuse = no; }));
  await pressIcon('See again later');
  act(() => appStateHandlers.forEach(h => h('background')));
  expect(textOf(tree)).not.toContain('meet at 7');
  expect(onStateChange).not.toHaveBeenCalled();
  // It fails after all: now the message vanishes like any other.
  post.mockResolvedValue({ data: {} });
  await act(async () => refuse(new Error('offline')));
  expect(onStateChange).toHaveBeenCalledWith('m1', 'opened', expect.any(String));
  expect(post).toHaveBeenLastCalledWith('/message/secure/finish', { messageId: 'm1' });
});

it('says when a message was kept', () => {
  const secure = { state: 'sealed', kept: true, expiresAt: new Date(Date.now() + 3600500).toISOString() };
  const bubble = (isMine: boolean) => (
    <SecureMessageBubble
      msg={{ _id: 'm3', messageType: 'secure', secure }}
      isMine={isMine}
      textColor="#fff"
      metaColor="#aaa"
      accentColor="#12C8EA"
    />
  );
  act(() => {
    tree = renderer.create(bubble(true));
  });
  expect(textOf(tree)).toContain('Opened · kept to see again');
  act(() => tree.update(bubble(false)));
  expect(textOf(tree)).toContain('Kept to see again · Expires in 1h');
});

it('keeps the card inside its bubble on every screen', () => {
  for (const screen of [280, 320, 360, 412, 800]) {
    // Left edge of a received bubble (10 + the 34 of the picture), then padding.
    expect(44 + 30 + bubbleCardMaxWidth(screen)).toBeLessThanOrEqual(screen - 10);
  }
  act(() => {
    tree = renderer.create(
      <SecureMessageBubble
        msg={{ _id: 'm2', messageType: 'secure', secure: { state: 'sealed' } }}
        isMine={false}
        textColor="#fff"
        metaColor="#aaa"
        accentColor="#12C8EA"
      />,
    );
  });
  const card = tree.root.findAll(
    n => n.props.accessibilityLabel === 'Unlock and open secure message' && n.props.style,
  )[0];
  expect(StyleSheet.flatten(card.props.style).maxWidth).toBe(
    bubbleCardMaxWidth(Dimensions.get('window').width),
  );
});
