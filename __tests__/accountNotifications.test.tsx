// Tapped notifications when several accounts are signed in on this phone
// (hooks/useNotifications.ts).
import React from 'react';
import renderer, { act } from 'react-test-renderer';

const mockTap = { listener: null as null | ((r: any) => void), last: null as any };
jest.mock('expo-notifications', () => ({
  addNotificationResponseReceivedListener: (fn: any) => {
    mockTap.listener = fn;
    return { remove: () => {} };
  },
  addNotificationReceivedListener: () => ({ remove: () => {} }),
  getLastNotificationResponseAsync: async () => mockTap.last,
}));
jest.mock('../src/lib/pushExpo', () => ({
  initializeNotifications: async () => {},
  getNotificationToken: async () => null,
  saveNotificationToken: async () => {},
  configureNotificationsChannel: async () => {},
}));
jest.mock('../src/lib/incomingCallAlerts', () => ({
  configureIncomingCallChannels: async () => {},
  parseIncomingCallNotificationData: (d: any) => d,
  stopRingingForHandledCall: async () => {},
}));
jest.mock('../src/lib/callSession', () => ({ wasCallHandled: () => false }));
jest.mock('../src/lib/callStatus', () => ({ notifyCallerRinging: jest.fn() }));
jest.mock('../src/lib/callNotificationActions', () => ({
  handleIncomingCallNotificationAction: async () => {},
  expoActionId: () => '',
  notifeeActionId: () => '',
}));
jest.mock('../src/lib/pendingIncomingCall', () => ({
  consumePendingIncomingCall: async () => null,
  dispatchPendingIncomingCall: jest.fn(),
}));
jest.mock('../src/lib/expoGo', () => ({ isAndroidExpoGo: () => false, isExpoGo: () => true }));
jest.mock('../src/lib/accountVault', () => ({ isForOtherAccount: (d: any) => d?.accountId === 'p-bob' }));
const mockOpen = { request: jest.fn(), pending: null as any };
jest.mock('../src/lib/accountOpen', () => ({
  requestAccountOpen: (...a: any[]) => mockOpen.request(...a),
  takePendingOpen: async () => mockOpen.pending,
}));

import { useNotifications } from '../src/hooks/useNotifications';

const navigate = jest.fn();
const Probe = () => {
  useNotifications({ navigate });
  return null;
};
const start = async () => {
  let tree: renderer.ReactTestRenderer;
  await act(async () => { tree = renderer.create(<Probe />); });
  await act(async () => { await new Promise((r) => setTimeout(r, 50)); });
  return () => act(async () => tree.unmount());
};
let n = 0;
const tapped = (data: any) => {
  n += 1;
  return { actionIdentifier: 'default', notification: { date: Date.now(), request: { identifier: `n${n}`, content: { data } } } };
};
const chat = { type: 'chat', senderId: 'p-zed', senderName: 'Zed' };

beforeEach(() => {
  jest.clearAllMocks();
  jest.spyOn(console, 'log').mockImplementation(() => {});
  Object.assign(mockTap, { listener: null, last: null });
  mockOpen.pending = null;
});

it('opens a chat of the account in use straight away', async () => {
  const stop = await start();
  await act(async () => mockTap.listener!(tapped({ ...chat, accountId: 'p-ann' })));
  expect(navigate).toHaveBeenCalledWith('Message', expect.objectContaining({ screen: 'SingleMessage' }));
  expect(mockOpen.request).not.toHaveBeenCalled();
  await stop();
});

it('opens the account a chat belongs to first, once per tap', async () => {
  const stop = await start();
  const tap = tapped({ ...chat, accountId: 'p-bob' });
  await act(async () => { mockTap.listener!(tap); mockTap.listener!(tap); });
  expect(mockOpen.request.mock.calls).toEqual([[{ accountId: 'p-bob', data: { ...chat, accountId: 'p-bob' } }]]);
  expect(navigate).not.toHaveBeenCalled();
  await stop();
});

it('goes on to the chat after the switch', async () => {
  mockOpen.pending = { ...chat, accountId: 'p-ann' };
  const stop = await start();
  expect(navigate).toHaveBeenCalledWith('Message', expect.objectContaining({ screen: 'SingleMessage' }));
  await stop();
});
