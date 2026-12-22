import React from 'react';
import { configureStore } from '@reduxjs/toolkit';
import renderer, { act } from 'react-test-renderer';
import chatReducer, { applyRelationship, fetchChatList } from '../src/reducers/chatReducer';
import RequestActions from '../src/components/RequestActions';
import { applyRelationshipToContacts, contactTime, requestText } from '../src/lib/requestContacts';

const mockApi = {
  getChatList: jest.fn(),
  acceptConnectRequest: jest.fn(),
  deleteConnectRequest: jest.fn(),
};
jest.mock('../src/lib/api', () => ({
  chatAPI: { getChatList: (...args: any[]) => mockApi.getChatList(...args) },
  connectAPI: {
    acceptConnectRequest: (...args: any[]) => mockApi.acceptConnectRequest(...args),
    deleteConnectRequest: (...args: any[]) => mockApi.deleteConnectRequest(...args),
  },
}));
let mockStore: any;
jest.mock('react-redux', () => ({ useDispatch: () => mockStore.dispatch }));
jest.mock('../src/utils/connectCacheManager', () => ({
  __esModule: true,
  default: { removeProfile: jest.fn(async () => {}) },
}));

const row = (id: string, extra = {}): any => ({ person: { _id: id, fullName: id }, messages: [], ...extra });
const asks = (id: string, kind = 'received') => row(id, { request: { kind, at: '2026-12-21T12:00:00Z' } });
const names = (list: any[]) => list.map(chat => chat.person._id + (chat.request ? `:${chat.request.kind}` : ''));
const incoming = { actorId: 'ana', targetId: 'ben', status: 'incoming', contact: asks('ana') };
const newStore = () => configureStore({ reducer: { chat: chatReducer } });
const shown = (store: any) => names(store.getState().chat.chats);

beforeEach(() => {
  Object.values(mockApi).forEach(fn => fn.mockReset());
});

test('a request puts the other one on top at once, an answer changes the row', () => {
  const list = [row('cleo')];
  const asked = applyRelationshipToContacts(list, incoming as any, 'ben');
  expect(names(asked)).toEqual(['ana:received', 'cleo']);
  expect(requestText(asked[0])).toBe('Wants to connect');
  expect(names(applyRelationshipToContacts(asked, { ...incoming, status: 'connects' } as any, 'ben'))).toEqual(['ana', 'cleo']);
  expect(names(applyRelationshipToContacts(asked, { ...incoming, status: 'none' } as any, 'ben'))).toEqual(['cleo']);
  expect(applyRelationshipToContacts(list, { ...incoming, contact: undefined } as any, 'ben')).toBe(list);
  expect(contactTime(asked[0])).toBeGreaterThan(contactTime(asked[1]));
});

test('a load that began before the request cannot take the person away again', async () => {
  const store = newStore();
  const answers: ((value: any) => void)[] = [];
  mockApi.getChatList.mockImplementation(() => new Promise(done => answers.push(done)));
  const before = store.dispatch(fetchChatList('ben') as any);
  store.dispatch(applyRelationship({ event: incoming as any, myId: 'ben' }));
  const after = store.dispatch(fetchChatList('ben') as any);
  expect(shown(store)).toEqual(['ana:received']);
  answers[1]({ data: [asks('ana'), row('cleo')] });
  await after;
  answers[0]({ data: [row('cleo')] });
  await before;
  expect(shown(store)).toEqual(['ana:received', 'cleo']);
});

test('someone just accepted keeps their place when the list loads again', async () => {
  const store = newStore();
  mockApi.getChatList.mockResolvedValue({ data: [asks('ana'), row('cleo')] });
  await store.dispatch(fetchChatList('ben') as any);
  store.dispatch(applyRelationship({ event: { ...incoming, status: 'connects' } as any, myId: 'ben' }));
  mockApi.getChatList.mockResolvedValue({ data: [row('cleo'), row('ana')] });
  await store.dispatch(fetchChatList('ben') as any);
  const ana = store.getState().chat.chats.find((chat: any) => chat.person._id === 'ana');
  expect(ana?.request).toBeUndefined();
  expect(contactTime(ana)).toBeGreaterThan(0);
});

describe('Accept and Delete on the row', () => {
  const colors = { primary: '#0790b0', onPrimary: '#fff', surface: { secondary: '#222' }, text: { primary: '#fff', inverse: '#fff' } };
  const open = async () => {
    const store = newStore();
    store.dispatch(applyRelationship({ event: incoming as any, myId: 'ben' }));
    let tree: any;
    await act(async () => {
      mockStore = store;
      tree = renderer.create(<RequestActions personId="ana" name="Ana" myId="ben" colors={colors} />);
    });
    const press = (label: string) =>
      act(async () => {
        await tree.root.findAll((node: any) => node.props.accessibilityLabel === label && node.props.onPress)[0].props.onPress();
      });
    return { store, press };
  };

  test('Accept keeps the person as a contact', async () => {
    mockApi.acceptConnectRequest.mockResolvedValue({ data: {} });
    mockApi.getChatList.mockResolvedValue({ data: [row('ana')] });
    const { store, press } = await open();
    await press('Accept Ana');
    expect(mockApi.acceptConnectRequest).toHaveBeenCalledWith('ana', []);
    expect(shown(store)).toEqual(['ana']);
  });

  test('Delete takes the row away', async () => {
    mockApi.deleteConnectRequest.mockResolvedValue({ data: {} });
    mockApi.getChatList.mockResolvedValue({ data: [] });
    const { store, press } = await open();
    await press('Delete the request of Ana');
    expect(shown(store)).toEqual([]);
  });
});
