import { configureStore } from '@reduxjs/toolkit';
import chatReducer, { addNewMessage, fetchChatList } from '../src/reducers/chatReducer';

const mockApi = { getChatList: jest.fn() };
jest.mock('../src/lib/api', () => ({
  chatAPI: { getChatList: (...args: any[]) => mockApi.getChatList(...args) },
}));

const person = (id: string): any => ({ _id: id, fullName: id, profilePic: '' });
const message = (id: string, to: string, from = 'ben'): any => ({
  _id: id,
  room: [from, to].sort().join('_'),
  senderId: from,
  receiverId: to,
  message: 'hello',
  attachment: false,
  reacts: [],
  isSeen: false,
  timestamp: '2026-12-22T10:00:00.000Z',
  __v: 0,
});
const row = (id: string, messages: any[] = []): any => ({ person: person(id), messages });
const newStore = () => configureStore({ reducer: { chat: chatReducer } });
const shown = (store: any) => store.getState().chat.chats.map((chat: any) => chat.person._id);
const sendTo = (store: any, id: string, messageId: string, withPerson = true) =>
  store.dispatch(
    addNewMessage({
      chatId: id,
      message: message(messageId, id),
      currentUserId: 'ben',
      ...(withPerson ? { person: person(id) } : {}),
    }),
  );

beforeEach(() => {
  mockApi.getChatList.mockReset();
});

test('the first message to someone puts them on top of the list at once', async () => {
  const store = newStore();
  mockApi.getChatList.mockResolvedValue({ data: [row('cleo')] });
  await store.dispatch(fetchChatList('ben') as any);
  sendTo(store, 'dan', 'm1');
  expect(shown(store)).toEqual(['dan', 'cleo']);
  expect(store.getState().chat.chats[0].messages.map((item: any) => item._id)).toEqual(['m1']);
  expect(store.getState().chat.unreadMessageCount).toBe(0);
  // The same message again (socket echo and its copy) changes nothing.
  sendTo(store, 'dan', 'm1');
  expect(store.getState().chat.chats[0].messages).toHaveLength(1);
});

test('a message for an unknown chat without its person is left out', () => {
  const store = newStore();
  sendTo(store, 'dan', 'm1', false);
  expect(shown(store)).toEqual([]);
});

test('a load that began before the message cannot take the person away again', async () => {
  const store = newStore();
  const answers: ((value: any) => void)[] = [];
  mockApi.getChatList.mockImplementation(() => new Promise(done => answers.push(done)));
  const before = store.dispatch(fetchChatList('ben') as any);
  sendTo(store, 'dan', 'm1');
  expect(store.getState().chat.loading).toBe(false);
  answers[0]({ data: [row('cleo')] });
  await before;
  expect(shown(store)).toEqual(['dan']);
  // The next load has them from the server, with everyone else.
  const after = store.dispatch(fetchChatList('ben') as any);
  answers[1]({ data: [row('dan', [message('m1', 'dan')]), row('cleo')] });
  await after;
  expect(shown(store)).toEqual(['dan', 'cleo']);
});

test('a message in a chat the list already has leaves a running load alone', async () => {
  const store = newStore();
  mockApi.getChatList.mockResolvedValue({ data: [row('cleo'), row('dan')] });
  await store.dispatch(fetchChatList('ben') as any);
  const answers: ((value: any) => void)[] = [];
  mockApi.getChatList.mockImplementation(() => new Promise(done => answers.push(done)));
  const running = store.dispatch(fetchChatList('ben') as any);
  sendTo(store, 'dan', 'm2');
  expect(shown(store)).toEqual(['dan', 'cleo']);
  answers[0]({ data: [row('dan', [message('m2', 'dan')]), row('cleo'), row('eve')] });
  await running;
  expect(shown(store)).toEqual(['dan', 'cleo', 'eve']);
});
