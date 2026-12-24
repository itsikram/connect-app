// Downloads, uploads and Connect Share keep the app working off the screen
// (src/lib/backgroundWork.ts), and every upload asks for it (src/lib/api.ts).
jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true, default: { getItem: jest.fn(async () => null), multiRemove: jest.fn() },
}));
jest.mock('../src/lib/config', () => ({ __esModule: true, default: { API_BASE_URL: 'https://x/api', API_TIMEOUT: 1 }, API_ENDPOINTS: { AUTH: {} } }));
jest.mock('../src/lib/serverUrl', () => ({
  canFailover: () => false, failoverFrom: () => false, getServerList: () => [], resolveApiBaseUrl: async () => 'https://x/api',
}));

import { NativeModules, Platform } from 'react-native';
import api from '../src/lib/api';
import {
  backgroundWorkHeadlessTask,
  holdBackground,
  isBackgroundHeld,
  whenBackgroundIdle,
} from '../src/lib/backgroundWork';

const service = { start: jest.fn(), stop: jest.fn(), setKinds: jest.fn() };

type Pending = { request: any; answer: () => void; fail: () => void };
const pending: Pending[] = [];
/** A request that stays open until the test answers it. */
const adapter = (request: any) =>
  new Promise<any>((resolve, reject) => {
    pending.push({
      request,
      answer: () => resolve({ data: {}, status: 200, statusText: '', headers: {}, config: request }),
      fail: () => reject(Object.assign(new Error('Network Error'), { config: request, isAxiosError: true })),
    });
  });
/** Lets the request interceptor (it waits for the server address and the token) run. */
const flush = async () => {
  for (let i = 0; i < 30; i += 1) await Promise.resolve();
};

beforeEach(() => {
  jest.useFakeTimers();
  jest.clearAllMocks();
  pending.length = 0;
  Object.defineProperty(Platform, 'OS', { value: 'android', configurable: true });
  (NativeModules as any).ConnectDownloads = service;
});

afterEach(() => {
  jest.runOnlyPendingTimers();
  jest.useRealTimers();
  expect(isBackgroundHeld()).toBe(false);
});

it('runs the service while anything is held, and stops it with the last one', () => {
  const download = holdBackground('download');
  const upload = holdBackground('upload');
  expect(service.start).toHaveBeenCalledTimes(2);
  download();
  download(); // a second call does nothing
  expect(service.stop).not.toHaveBeenCalled();
  expect(isBackgroundHeld('download')).toBe(false);
  expect(isBackgroundHeld('upload')).toBe(true);
  upload();
  expect(service.stop).toHaveBeenCalledTimes(1);
});

it('tells the service what the work is, only when that changes', () => {
  const download = holdBackground('download');
  expect(service.setKinds).toHaveBeenLastCalledWith(true, false, false);
  const second = holdBackground('download');
  expect(service.setKinds).toHaveBeenCalledTimes(1);
  const share = holdBackground('share');
  expect(service.setKinds).toHaveBeenLastCalledWith(true, false, true);
  download();
  second();
  expect(service.setKinds).toHaveBeenLastCalledWith(false, false, true);
  share();
});

it('holds on a little longer when asked, and lets go by itself at the latest', () => {
  const release = holdBackground('upload', { lingerMs: 5000 });
  release();
  expect(isBackgroundHeld('upload')).toBe(true);
  jest.advanceTimersByTime(4999);
  expect(service.stop).not.toHaveBeenCalled();
  jest.advanceTimersByTime(1);
  expect(service.stop).toHaveBeenCalledTimes(1);

  holdBackground('upload', { maxMs: 60000 });
  jest.advanceTimersByTime(60000);
  expect(isBackgroundHeld()).toBe(false);
});

it('the task of the service lasts as long as the work', async () => {
  const release = holdBackground('share');
  let ended = false;
  const task = backgroundWorkHeadlessTask().then(() => { ended = true; });
  await flush();
  expect(ended).toBe(false);
  release();
  await task;
  await whenBackgroundIdle();
  expect(ended).toBe(true);
});

it('an upload keeps the app working until it is up, and a moment longer', async () => {
  const upload = api.post('/upload/', new FormData(), { adapter });
  await flush();
  expect(pending).toHaveLength(1);
  expect(isBackgroundHeld('upload')).toBe(true);
  expect(service.setKinds).toHaveBeenLastCalledWith(false, true, false);
  expect(service.start).toHaveBeenCalled();

  pending[0].answer();
  await upload;
  // The post that follows its photos starts in this time.
  expect(isBackgroundHeld('upload')).toBe(true);
  expect(service.stop).not.toHaveBeenCalled();

  const post = api.post('/post/create', { caption: 'x' }, { adapter });
  await flush();
  jest.advanceTimersByTime(8000);
  // The upload's extra time is over, the post is still on its way.
  expect(isBackgroundHeld('upload')).toBe(true);
  pending[1].answer();
  await post;
  expect(isBackgroundHeld()).toBe(false);
  expect(service.stop).toHaveBeenCalledTimes(1);
});

it('a failed upload lets go too', async () => {
  const upload = api.post('/upload/', new FormData(), { adapter });
  await flush();
  pending[0].fail();
  await expect(upload).rejects.toBeTruthy();
  expect(isBackgroundHeld('upload')).toBe(true);
  jest.advanceTimersByTime(8000);
  expect(isBackgroundHeld()).toBe(false);
});

it('ordinary requests do not keep the app working off the screen', async () => {
  const read = api.get('/feed', { adapter });
  const write = api.post('/like', { id: 1 }, { adapter });
  await flush();
  expect(pending).toHaveLength(2);
  expect(isBackgroundHeld()).toBe(false);
  expect(service.start).not.toHaveBeenCalled();
  pending.forEach(request => request.answer());
  await Promise.all([read, write]);
});

it('routine requests do not keep each other going after an upload', async () => {
  const upload = api.post('/upload/', new FormData(), { adapter });
  await flush();
  pending[0].answer();
  await upload;
  // A request every few seconds, each answered at once.
  for (let i = 1; i <= 3; i += 1) {
    jest.advanceTimersByTime(3000);
    const ping = api.post('/presence', {}, { adapter });
    await flush();
    pending[i]?.answer();
    await ping;
  }
  expect(isBackgroundHeld()).toBe(false);
  expect(service.stop).toHaveBeenCalledTimes(1);
});

it('iPhone: asks iOS for time while there is work', () => {
  Object.defineProperty(Platform, 'OS', { value: 'ios', configurable: true });
  const release = holdBackground('upload');
  expect(service.start).not.toHaveBeenCalled();
  release();
  expect(isBackgroundHeld()).toBe(false);
});
