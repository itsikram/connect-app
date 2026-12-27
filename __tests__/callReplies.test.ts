// Every answer and decline says which phone it came from (its push address), so
// the server can make my other phones stop ringing and leave this one out.
const mockSent: { event: string; data: any }[] = [];
const mockHandlers: Record<string, () => void> = {};
jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: { getItem: async (key: string) => (key === 'fcmToken' ? 'this-phone' : null) },
}));
jest.mock('../src/socket/socket', () => {
  const socket = {
    connected: true,
    emit: (event: string, data: any) => { mockSent.push({ event, data }); },
    on: (event: string, fn: () => void) => { mockHandlers[event] = fn; },
    off: () => {},
  };
  return { initializeSocket: async () => socket, getSocket: () => socket, disconnectSocket: () => {} };
});

import socketService from '../src/services/socketService';

test('answers and declines carry this phone\'s push address, other events do not', async () => {
  await socketService.connect('me');
  await new Promise((resolve) => setTimeout(resolve, 0));
  mockSent.length = 0;
  const call = { to: 'peer', channelName: 'c1' };
  ['answer-call', 'audio-call-reject', 'video-call-reject', 'audio-call-end'].forEach((event) => socketService.emit(event, call));
  expect(mockSent).toEqual([
    { event: 'answer-call', data: { ...call, pushToken: 'this-phone' } },
    { event: 'audio-call-reject', data: { ...call, pushToken: 'this-phone' } },
    { event: 'video-call-reject', data: { ...call, pushToken: 'this-phone' } },
    { event: 'audio-call-end', data: call },
  ]);
  expect(call).toEqual({ to: 'peer', channelName: 'c1' });
});
