import React from 'react';
import { configureStore } from '@reduxjs/toolkit';
import renderer, { act } from 'react-test-renderer';
import chatReducer, {
  clearConversation,
  fetchChatList,
  removeConversation,
} from '../src/reducers/chatReducer';
import profileReducer from '../src/reducers/profileReducer';
import ChatRowMenu from '../src/components/ChatRowMenu';
import {
  CHAT_ROW_ACTIONS,
  chatRowActionsFor,
  chatRowError,
  listHasId,
  messagesStorageKey,
  runChatRowAction,
  withBlocked,
} from '../src/lib/chatRowActions';

const mockApi = {
  getChatList: jest.fn(),
  deleteConversation: jest.fn(),
  blockUser: jest.fn(),
  unblockUser: jest.fn(),
};
jest.mock('../src/lib/api', () => ({
  chatAPI: {
    getChatList: (...args: any[]) => mockApi.getChatList(...args),
    deleteConversation: (...args: any[]) => mockApi.deleteConversation(...args),
  },
  connectAPI: {
    blockUser: (...args: any[]) => mockApi.blockUser(...args),
    unblockUser: (...args: any[]) => mockApi.unblockUser(...args),
  },
}));
const mockStorage = { removeItem: jest.fn(async (_key: string) => {}) };
jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: { removeItem: (key: string) => mockStorage.removeItem(key) },
}));
jest.mock('../src/components/UserPP', () => () => null);
jest.mock('../src/components/SystemBarsModal', () => ({
  __esModule: true,
  default: ({ children }: any) => children,
}));
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
jest.mock('../src/contexts/ThemeContext', () => ({
  useTheme: () => ({
    isDarkMode: false,
    colors: {
      primary: '#0bb',
      onPrimary: '#fff',
      text: { primary: '#111', secondary: '#555', tertiary: '#888' },
      surface: { primary: '#fff', secondary: '#eee' },
      border: { muted: '#ddd' },
    },
  }),
}));
jest.mock('../src/components/glass/GlassSheet', () => ({
  __esModule: true,
  default: ({ children }: any) => children,
}));
jest.mock('react-native-vector-icons/MaterialIcons', () => 'Icon', { virtual: true });

const message = (id: string, from: string, to: string, isSeen = false): any => ({
  _id: id,
  room: [from, to].sort().join('_'),
  senderId: from,
  receiverId: to,
  message: 'hello',
  attachment: false,
  reacts: [],
  isSeen,
  timestamp: '2026-12-22T10:00:00.000Z',
  __v: 0,
});
const row = (id: string, messages: any[] = []): any => ({
  person: { _id: id, fullName: id, profilePic: '' },
  messages,
});
const newStore = () =>
  configureStore({ reducer: { chat: chatReducer, profile: profileReducer } });
const load = async (store: any, rows: any[]) => {
  mockApi.getChatList.mockResolvedValueOnce({ data: rows });
  await store.dispatch(fetchChatList('ben') as any);
};
const shown = (store: any) =>
  store.getState().chat.chats.map((chat: any) => `${chat.person._id}:${chat.messages.length}`);

beforeEach(() => {
  Object.values(mockApi).forEach(fn => fn.mockReset());
  mockStorage.removeItem.mockClear();
});

test('a row offers clear only when it has messages, and unblock instead of block', () => {
  expect(chatRowActionsFor({ hasMessages: true, blocked: false })).toEqual(['clear', 'delete', 'block']);
  expect(chatRowActionsFor({ hasMessages: false, blocked: false })).toEqual(['delete', 'block']);
  expect(chatRowActionsFor({ hasMessages: true, blocked: true })).toEqual(['clear', 'delete', 'unblock']);
  // Everything that takes something away asks first; unblock does not.
  expect(Object.keys(CHAT_ROW_ACTIONS).filter(kind => (CHAT_ROW_ACTIONS as any)[kind].confirm)).toEqual([
    'clear',
    'delete',
    'block',
  ]);
});

test('blocked list helpers', () => {
  const list = [{ _id: 'ana' }, 'cleo'];
  expect(listHasId(list, 'ana')).toBe(true);
  expect(listHasId(list, { _id: 'cleo' })).toBe(true);
  expect(listHasId(list, 'dara')).toBe(false);
  expect(listHasId(undefined, 'ana')).toBe(false);
  expect(withBlocked(list, 'ana', true)).toBe(list);
  expect(withBlocked(list, 'dara', true)).toEqual([{ _id: 'ana' }, 'cleo', 'dara']);
  expect(withBlocked(list, 'ana', false)).toEqual(['cleo']);
  expect(withBlocked(undefined, 'ana', false)).toEqual([]);
});

test('the stored messages key is the one the chat screen uses', () => {
  expect(messagesStorageKey('ben', 'ana')).toBe('@chat_messages_ana_ben');
  expect(messagesStorageKey('ana', 'ben')).toBe('@chat_messages_ana_ben');
});

test('clear: the messages go on the server, in the list and on the phone; the person stays', async () => {
  const store = newStore();
  await load(store, [row('cleo', [message('m1', 'cleo', 'ben')]), row('dara', [message('m2', 'dara', 'ben')])]);
  store.dispatch({ type: 'chat/updateUnreadMessageCount', payload: 'ben' });
  expect(store.getState().chat.unreadMessageCount).toBe(2);
  mockApi.deleteConversation.mockResolvedValue({ data: { hidden: false } });

  await runChatRowAction({ kind: 'clear', personId: 'cleo', myId: 'ben', dispatch: store.dispatch });

  expect(mockApi.deleteConversation).toHaveBeenCalledWith('ben', 'cleo', false);
  expect(shown(store)).toEqual(['cleo:0', 'dara:1']);
  expect(store.getState().chat.unreadMessageCount).toBe(1);
  expect(mockStorage.removeItem).toHaveBeenCalledWith('@chat_messages_ben_cleo');
});

test('delete: the server is asked to hide the person and the row leaves the list', async () => {
  const store = newStore();
  await load(store, [row('cleo', [message('m1', 'cleo', 'ben')]), row('dara')]);
  mockApi.deleteConversation.mockResolvedValue({ data: { hidden: true } });

  await runChatRowAction({ kind: 'delete', personId: 'cleo', myId: 'ben', dispatch: store.dispatch });

  expect(mockApi.deleteConversation).toHaveBeenCalledWith('ben', 'cleo', true);
  expect(shown(store)).toEqual(['dara:0']);
  expect(mockStorage.removeItem).toHaveBeenCalledWith('@chat_messages_ben_cleo');
});

test('delete on a server that cannot hide: the row stays, emptied', async () => {
  const store = newStore();
  await load(store, [row('cleo', [message('m1', 'cleo', 'ben')]), row('dara', [message('m2', 'dara', 'ben')])]);
  mockApi.deleteConversation.mockResolvedValueOnce({ data: { hidden: false } });
  await runChatRowAction({ kind: 'delete', personId: 'cleo', myId: 'ben', dispatch: store.dispatch });
  // An older server says nothing about it at all.
  mockApi.deleteConversation.mockResolvedValueOnce({ data: { deletedCount: 1 } });
  await runChatRowAction({ kind: 'delete', personId: 'dara', myId: 'ben', dispatch: store.dispatch });
  expect(shown(store)).toEqual(['cleo:0', 'dara:0']);
});

test('a refused delete changes nothing here', async () => {
  const store = newStore();
  await load(store, [row('cleo', [message('m1', 'cleo', 'ben')])]);
  const refused = { response: { data: { message: 'Internal server error' } } };
  mockApi.deleteConversation.mockRejectedValue(refused);
  await expect(
    runChatRowAction({ kind: 'delete', personId: 'cleo', myId: 'ben', dispatch: store.dispatch }),
  ).rejects.toBe(refused);
  expect(shown(store)).toEqual(['cleo:1']);
  expect(mockStorage.removeItem).not.toHaveBeenCalled();
  expect(chatRowError(refused, 'delete')).toBe('Internal server error');
  expect(chatRowError(new Error('x'), 'delete')).toBe('Unable to delete this chat.');
});

test('a list load that began before the delete cannot bring the row back', async () => {
  const store = newStore();
  await load(store, [row('cleo', [message('m1', 'cleo', 'ben')]), row('dara')]);
  let answer: (value: any) => void = () => {};
  mockApi.getChatList.mockImplementationOnce(() => new Promise(done => (answer = done)));
  const slow = store.dispatch(fetchChatList('ben') as any);
  store.dispatch(removeConversation({ connectId: 'cleo', currentUserId: 'ben' }));
  answer({ data: [row('cleo', [message('m1', 'cleo', 'ben')]), row('dara')] });
  await slow;
  expect(shown(store)).toEqual(['dara:0']);
  expect(store.getState().chat.loading).toBe(false);

  // The same for a cleared conversation.
  await load(store, [row('dara', [message('m2', 'dara', 'ben')])]);
  mockApi.getChatList.mockImplementationOnce(() => new Promise(done => (answer = done)));
  const slower = store.dispatch(fetchChatList('ben') as any);
  store.dispatch(clearConversation({ connectId: 'dara', currentUserId: 'ben' }));
  answer({ data: [row('dara', [message('m2', 'dara', 'ben')])] });
  await slower;
  expect(shown(store)).toEqual(['dara:0']);
});

test('block and unblock call the server and keep my blocked list in step', async () => {
  const store = newStore();
  mockApi.blockUser.mockResolvedValue({ status: 200, data: {} });
  mockApi.unblockUser.mockResolvedValue({ status: 200, data: {} });

  await runChatRowAction({ kind: 'block', personId: 'dara', myId: 'ben', blockedUsers: [], dispatch: store.dispatch });
  expect(mockApi.blockUser).toHaveBeenCalledWith('dara');
  expect((store.getState().profile as any).blockedUsers).toEqual(['dara']);

  await runChatRowAction({
    kind: 'unblock',
    personId: 'dara',
    myId: 'ben',
    blockedUsers: (store.getState().profile as any).blockedUsers,
    dispatch: store.dispatch,
  });
  expect(mockApi.unblockUser).toHaveBeenCalledWith('dara');
  expect((store.getState().profile as any).blockedUsers).toEqual([]);

  mockApi.blockUser.mockRejectedValue(new Error('offline'));
  await expect(
    runChatRowAction({ kind: 'block', personId: 'dara', myId: 'ben', blockedUsers: [], dispatch: store.dispatch }),
  ).rejects.toThrow('offline');
  expect((store.getState().profile as any).blockedUsers).toEqual([]);
});

describe('the menu', () => {
  const cleo = { _id: 'cleo', fullName: 'Cleo Test' };
  const open = (props: any = {}) => {
    const onAction = jest.fn();
    const onClose = jest.fn();
    let tree: any;
    act(() => {
      tree = renderer.create(
        <ChatRowMenu
          target={{ person: cleo, hasMessages: true }}
          blocked={false}
          busy={null}
          onAction={onAction}
          onClose={onClose}
          {...props}
        />,
      );
    });
    const item = (label: string) =>
      tree.root.findAll((node: any) => node.props.accessibilityRole === 'menuitem' && node.props.accessibilityLabel === label && typeof node.props.onPress === 'function')[0];
    const button = (label: string) =>
      tree.root.findAll((node: any) => node.props.accessibilityRole === 'button' && node.props.accessibilityLabel === label && typeof node.props.onPress === 'function')[0];
    const text = () => JSON.stringify(tree.toJSON());
    return { tree, onAction, onClose, item, button, text };
  };

  test('shows nothing without a row', () => {
    let tree: any;
    act(() => {
      tree = renderer.create(
        <ChatRowMenu target={null} blocked={false} busy={null} onAction={() => {}} onClose={() => {}} />,
      );
    });
    expect(tree.toJSON()).toBeNull();
  });

  test('delete asks first; Cancel goes back; the red button runs it', () => {
    const menu = open();
    expect(menu.item('Clear conversation')).toBeTruthy();
    expect(menu.item('Block')).toBeTruthy();
    act(() => menu.item('Delete chat').props.onPress());
    expect(menu.onAction).not.toHaveBeenCalled();
    expect(menu.text()).toContain('Delete chat with Cleo Test?');
    act(() => menu.button('Cancel').props.onPress());
    expect(menu.text()).not.toContain('Delete chat with Cleo Test?');
    act(() => menu.item('Delete chat').props.onPress());
    act(() => menu.button('Delete').props.onPress());
    expect(menu.onAction).toHaveBeenCalledWith('delete');
  });

  test('a blocked person gets Unblock, which runs at once', () => {
    const menu = open({ blocked: true, target: { person: cleo, hasMessages: false } });
    expect(menu.item('Block')).toBeUndefined();
    expect(menu.item('Clear conversation')).toBeUndefined();
    act(() => menu.item('Unblock').props.onPress());
    expect(menu.onAction).toHaveBeenCalledWith('unblock');
  });

  test('while an action runs nothing else can be chosen or closed', () => {
    const menu = open({ busy: 'unblock', blocked: true });
    const unblock = menu.tree.root.findAll(
      (node: any) => node.props.accessibilityRole === 'menuitem' && node.props.accessibilityLabel === 'Unblock',
    )[0];
    expect(unblock.props.accessibilityState).toEqual({ disabled: true });
    act(() => menu.button('Close').props.onPress());
    expect(menu.onClose).not.toHaveBeenCalled();
  });

  test('a chat without messages is not told that messages are deleted', () => {
    const menu = open({ target: { person: cleo, hasMessages: false } });
    act(() => menu.item('Delete chat').props.onPress());
    expect(menu.text()).toContain('Cleo Test leaves your message list until one of you writes again.');
    expect(menu.text()).not.toContain('Every message is deleted');
  });

  test('a failure is shown in the menu', () => {
    const menu = open({ error: 'Unable to delete this chat.' });
    expect(menu.text()).toContain('Unable to delete this chat.');
  });
});
