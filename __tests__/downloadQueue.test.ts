// One download at a time, whatever it was started from, and the Android
// service that keeps them going off the screen. No download puts a
// notification on the phone.
const mockApi = { get: jest.fn(), post: jest.fn() };
const mockSaves: Array<{ url: string; options: any; finish: () => void; fail: (e: Error) => void }> = [];
const mockService = { start: jest.fn(), stop: jest.fn() };
const mockNotifications = {
  scheduleNotificationAsync: jest.fn(async () => ''),
  presentNotificationAsync: jest.fn(async () => ''),
  setNotificationChannelAsync: jest.fn(async () => null),
  requestPermissionsAsync: jest.fn(async () => ({ granted: true })),
};

jest.mock('../src/lib/api', () => ({
  __esModule: true,
  default: { get: (...a: any[]) => mockApi.get(...a), post: (...a: any[]) => mockApi.post(...a) },
}));
jest.mock('../src/lib/downloads', () => ({
  DOWNLOADS_DIR: 'file:///doc/downloads/',
  ensureDownloadsDir: async () => {},
  sanitizeFileName: (name: string) => name,
  toFileUri: (path: string) => path,
  downloadVideoAndSave: (url: string, _name: string, options: any) =>
    new Promise((resolve, reject) => {
      mockSaves.push({ url, options, finish: () => resolve('file:///x.mp4'), fail: reject });
    }),
}));
jest.mock('../src/lib/mediaThumbnails', () => ({ saveThumbnail: async () => {} }));
jest.mock('expo-file-system/legacy', () => ({ getInfoAsync: async () => ({ exists: false }) }));
jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: { getItem: async () => null, setItem: async () => {} },
}));
jest.mock('expo-notifications', () => ({
  scheduleNotificationAsync: (...a: any[]) => (mockNotifications.scheduleNotificationAsync as any)(...a),
  presentNotificationAsync: (...a: any[]) => (mockNotifications.presentNotificationAsync as any)(...a),
  setNotificationChannelAsync: (...a: any[]) => (mockNotifications.setNotificationChannelAsync as any)(...a),
  requestPermissionsAsync: (...a: any[]) => (mockNotifications.requestPermissionsAsync as any)(...a),
  AndroidImportance: { LOW: 2 },
}));
jest.mock('../src/lib/config', () => ({ __esModule: true, default: { SOCKET_BASE_URL: 'http://srv' } }));

import { AppState, NativeModules, Platform } from 'react-native';
import { backgroundWorkHeadlessTask as downloadsHeadlessTask } from '../src/lib/backgroundWork';
import { whenDownloadsIdle } from '../src/lib/downloadQueue';
import { cancelWatchVideoDownload, saveWatchVideoFromUrl } from '../src/lib/saveWatchVideo';
import { createStallGuard } from '../src/lib/ytDownload';
import {
  cancelBackgroundDownload,
  getBackgroundDownloadJobs,
  startBackgroundFacebookDownload,
  startBackgroundYoutubeDownload,
  waitForBackgroundDownload,
} from '../src/lib/ytDownloadManager';
import { getWatchDownload } from '../src/utils/watchDownloadProgress';

// What the queue asked to hear from AppState, taken before the mocks are cleared.
const appStateListeners: Array<(state: string) => void> = ((AppState.addEventListener as jest.Mock).mock?.calls || [])
  .filter(([name]: [string]) => name === 'change')
  .map(([, listener]: [string, (state: string) => void]) => listener);
const appState = (state: string) => appStateListeners.forEach(listener => listener(state));

const settle = async () => {
  for (let i = 0; i < 20; i += 1) await Promise.resolve();
  await new Promise(resolve => setTimeout(resolve, 0));
  for (let i = 0; i < 20; i += 1) await Promise.resolve();
};
const youtube = (videoId: string, extra = {}) =>
  startBackgroundYoutubeDownload({ url: `https://www.youtube.com/watch?v=${videoId}`, title: videoId, ...extra });
const statusOf = (id: string) => getBackgroundDownloadJobs().find(job => job.id === id)?.status;

beforeEach(() => {
  jest.clearAllMocks();
  mockSaves.length = 0;
  Object.defineProperty(Platform, 'OS', { value: 'android', configurable: true });
  (NativeModules as any).ConnectDownloads = mockService;
  mockApi.post.mockResolvedValue({ data: {} });
  // The server is done at once and answers with the video's address.
  mockApi.get.mockImplementation(async (url: string) => ({
    data: { status: 'completed', file_url: `http://files/${/v%3D(\w+)/.exec(url)?.[1]}.mp4`, title: 'T' },
  }));
});

it('downloads from every feature one by one, in the order they were added', async () => {
  const first = youtube('aaa');
  const second = youtube('bbb');
  const watch = saveWatchVideoFromUrl({ _id: 'w1', videoUrl: 'http://files/watch.mp4', caption: 'Song' });
  await settle(); // it first looks whether the file is on the phone already
  const facebook = startBackgroundFacebookDownload({
    pageUrl: 'https://m.facebook.com/reel/1/', videoUrl: 'https://video.fdac.fna.fbcdn.net/v/a.mp4?oe=1',
    videoId: '1', caption: '', title: 'fb', saveToDevice: true, postAsWatch: false,
  });
  await settle();

  expect(first.status).toBe('running');
  expect(second.status).toBe('waiting');
  expect(mockSaves.map(save => save.url)).toEqual(['http://files/aaa.mp4']);
  // The server is not asked for the next one either.
  expect(mockApi.get).toHaveBeenCalledTimes(1);
  expect(getWatchDownload('w1')?.status).toBe('waiting');
  expect(getBackgroundDownloadJobs().map(job => job.id)).toEqual([first.id, second.id, facebook.id]);

  mockSaves[0].finish();
  await settle();
  expect(statusOf(first.id)).toBe('completed');
  expect(statusOf(second.id)).toBe('running');
  expect(mockSaves).toHaveLength(2);

  // One that fails does not hold up the rest.
  jest.spyOn(console, 'error').mockImplementationOnce(() => {});
  mockSaves[1].fail(new Error('no space'));
  await settle();
  expect(statusOf(second.id)).toBe('failed');
  expect(getWatchDownload('w1')?.status).toBe('downloading');
  expect(statusOf(facebook.id)).toBe('waiting');

  mockSaves[2].finish();
  await expect(watch).resolves.toMatchObject({ ok: true, reason: 'downloaded' });
  await settle();
  expect(statusOf(facebook.id)).toBe('running');
  expect(mockService.stop).not.toHaveBeenCalled();
  mockSaves[3].finish();
  await whenDownloadsIdle();
  expect(mockService.stop).toHaveBeenCalledTimes(1);
});

it('cancels a waiting download without touching the running one', async () => {
  const first = youtube('ccc');
  const second = youtube('ddd');
  const watch = saveWatchVideoFromUrl({ _id: 'w2', videoUrl: 'http://files/w2.mp4' });
  await settle();
  cancelBackgroundDownload(second.id);
  cancelWatchVideoDownload('w2');
  await expect(watch).resolves.toMatchObject({ ok: false, reason: 'cancelled' });
  expect(statusOf(second.id)).toBeUndefined();
  expect(getWatchDownload('w2')).toBeNull();
  expect(statusOf(first.id)).toBe('running');
  mockSaves[0].finish();
  await whenDownloadsIdle();
  expect(mockSaves).toHaveLength(1);
});

it('a cancelled running download makes room for the next', async () => {
  const first = youtube('eee');
  const second = youtube('fff');
  await settle();
  cancelBackgroundDownload(first.id);
  expect(mockSaves[0].options.isCancelled()).toBe(true);
  mockSaves[0].fail(new Error('Download cancelled'));
  await settle();
  expect(statusOf(first.id)).toBeUndefined();
  expect(statusOf(second.id)).toBe('running');
  mockSaves[1].finish();
  await whenDownloadsIdle();
});

it('refuses the same video twice, also while it waits', async () => {
  youtube('ggg');
  youtube('hhh');
  expect(() => youtube('hhh')).toThrow(/already/);
  await settle();
  mockSaves[0].finish();
  await settle();
  mockSaves[1].finish();
  await whenDownloadsIdle();
});

it('music player: the server fetches it for Watch, nothing is saved on the phone', async () => {
  mockApi.get.mockResolvedValue({
    data: { status: 'completed', file_url: 'http://files/m.mp4', title: 'Song', watch_id: 'w9' },
  });
  const job = youtube('iii', { postAsWatch: true, saveToDevice: false });
  await expect(waitForBackgroundDownload(job.id)).resolves.toMatchObject({
    status: 'completed', fileUrl: 'http://files/m.mp4', watchId: 'w9', watchPosted: true,
  });
  await whenDownloadsIdle();
  expect(mockSaves).toHaveLength(0);
});

it('the service runs while there is work, and its task ends with it', async () => {
  youtube('jjj');
  expect(mockService.start).toHaveBeenCalledTimes(1);
  let ended = false;
  const task = downloadsHeadlessTask().then(() => { ended = true; });
  await settle();
  mockSaves[0].options.onProgress(40);
  expect(ended).toBe(false);
  mockSaves[0].finish();
  await task;
  expect(mockService.stop).toHaveBeenCalled();
});

it('puts no notification on the phone: not for progress, the end, a failure or a cancel', async () => {
  const done = youtube('nnn1');
  const failing = youtube('nnn2');
  const cancelled = youtube('nnn3');
  const watch = saveWatchVideoFromUrl({ _id: 'wn', videoUrl: 'http://files/wn.mp4', caption: 'Clip' });
  await settle();
  mockSaves[0].options.onProgress(50);
  mockSaves[0].finish();
  await settle();
  jest.spyOn(console, 'error').mockImplementationOnce(() => {});
  mockSaves[1].fail(new Error('no space'));
  await settle();
  cancelBackgroundDownload(cancelled.id);
  mockSaves[2].fail(new Error('Download cancelled'));
  await settle();
  mockSaves[3].options.onProgress(70);
  mockSaves[3].finish();
  await watch;
  await whenDownloadsIdle();

  expect(statusOf(done.id)).toBe('completed');
  expect(statusOf(failing.id)).toBe('failed');
  Object.values(mockNotifications).forEach(call => expect(call).not.toHaveBeenCalled());
  // The service is only told to run and to stop.
  expect(Object.keys(mockService)).toEqual(['start', 'stop']);
  expect(mockService.start.mock.calls.every(args => args.length === 0)).toBe(true);
});

it('back on the screen with work left, the service is started again', async () => {
  expect(appStateListeners.length).toBeGreaterThan(0);
  youtube('ooo');
  await settle();
  mockService.start.mockClear();
  appState('background');
  expect(mockService.start).not.toHaveBeenCalled();
  appState('active');
  expect(mockService.start).toHaveBeenCalledTimes(1);
  mockSaves[0].finish();
  await whenDownloadsIdle();
  mockService.start.mockClear();
  appState('active');
  expect(mockService.start).not.toHaveBeenCalled();
});

it('gives up on a job the server has lost', () => {
  const check = createStallGuard();
  const same = { status: 'running', stage: 'downloading', pct: 10 };
  for (let i = 0; i < 1800; i += 1) check(same);
  expect(() => check(same)).toThrow(/stopped working/);
  const moving = createStallGuard();
  for (let i = 0; i < 4000; i += 1) moving({ ...same, pct: Math.floor(i / 100) });
});

it('tries again once when the download server has a passing failure', async () => {
  const normal = mockApi.get.getMockImplementation() as any;
  const isStart = (url: string) => /v%3D/.test(url);
  mockApi.get.mockImplementation(async (url: string) =>
    isStart(url)
      ? { data: { status: 'accepted', progress_id: 'p' } }
      : { data: { status: 'failed', error: 'Background job failed. See server logs.' } });
  const job = youtube('retry1');
  await new Promise(resolve => setTimeout(resolve, 1500));
  expect(statusOf(job.id)).toBe('running');
  mockApi.get.mockImplementation(normal);
  await new Promise(resolve => setTimeout(resolve, 3000));
  expect(mockSaves).toHaveLength(1);
  mockSaves[0].finish();
  expect((await waitForBackgroundDownload(job.id))?.status).toBe('completed');
}, 20000);
