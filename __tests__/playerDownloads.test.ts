// The rules behind playing YouTube songs offline: which entry of Up next
// becomes which file, and which cut-off downloads start again.
const mockStore = new Map<string, string>();
const mockStarted: any[] = [];
const mockDone: Record<string, (job: any) => void> = {};

jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: {
    getItem: async (key: string) => mockStore.get(key) ?? null,
    setItem: async (key: string, value: string) => { mockStore.set(key, value); },
    removeItem: async (key: string) => { mockStore.delete(key); },
  },
}));
jest.mock('expo-file-system/legacy', () => ({ documentDirectory: 'file:///now/Documents/' }));
jest.mock('../src/lib/api', () => ({ __esModule: true, default: {} }));
jest.mock('../src/lib/config', () => ({ __esModule: true, default: {} }));
jest.mock('../src/lib/mediaThumbnails', () => ({}));
jest.mock('../src/lib/downloadQueue', () => ({}));
jest.mock('../src/lib/saveWatchVideo', () => ({ saveWatchVideoFromUrl: jest.fn(async () => ({ ok: true })) }));
jest.mock('../src/lib/ytDownloadManager', () => ({
  startBackgroundYoutubeDownload: (options: any) => {
    mockStarted.push(options);
    return { id: `job${mockStarted.length}`, videoId: 'x', audioOnly: options.audioOnly };
  },
  getBackgroundDownloadJobs: () => [],
  waitForBackgroundDownload: (id: string) => new Promise(resolve => { mockDone[id] = resolve; }),
}));

import { currentDownloadUri } from '../src/lib/downloads';
import {
  downloadYoutubeEntry,
  pendingPlayerDownload,
  rememberPlayerDownload,
  resetPlayerDownloadsForTests,
  takeDownloadsToResume,
} from '../src/lib/playerDownloads';
import { stepToPlayable } from '../src/lib/playerSettings';
import {
  isYoutubeEntry,
  portableQueue,
  savedCopiesByUrl,
  savedCopyOfYoutube,
  settleYoutubeEntries,
  videoToQueueItem,
  youtubeEntry,
} from '../src/utils/videoPlayerLibrary';

const ID = 'abcdefghijk';
const file = (name: string, extra = {}): any => ({
  id: `saved-file:///now/Documents/downloads/${name}`,
  url: `file:///now/Documents/downloads/${name}`,
  title: name, type: 'saved', thumbnail: '', sourceId: name, online: false, ...extra,
});
const entry = (youtubeId: string, audioOnly = false) => youtubeEntry({ youtubeId, title: youtubeId, audioOnly })!;
const queueOf = (...items: any[]) => items.map((item, at) => ({ ...videoToQueueItem(item)!, queueId: `q${at}` }));
const settle = () => new Promise<void>(resolve => setImmediate(() => resolve()));

beforeEach(() => {
  mockStore.clear();
  mockStarted.length = 0;
  resetPlayerDownloadsForTests();
});

it('knows a YouTube page from a file on another site', () => {
  expect(isYoutubeEntry(`https://www.youtube.com/watch?v=${ID}`)).toBe(true);
  expect(isYoutubeEntry(`https://youtu.be/${ID}`)).toBe(true);
  expect(isYoutubeEntry('https://cdn.test/song.mp4?v=2')).toBe(false);
  expect(isYoutubeEntry('file:///now/Documents/downloads/a.mp4')).toBe(false);
});

it('takes the sound file for a sound request and the film for a video request', () => {
  const saved = [file('a.mp3', { youtubeId: ID }), file('a.mp4', { youtubeId: ID })];
  expect(savedCopyOfYoutube(entry(ID).url, saved)?.url).toMatch(/a\.mp4$/);
  expect(savedCopyOfYoutube(entry(ID, true).url, saved)?.url).toMatch(/a\.mp3$/);
  expect(savedCopyOfYoutube(entry(ID).url, [saved[0]])).toBeNull();
});

it('keeps the playing song when its file was in Up next already', () => {
  const saved = [file('a.mp4', { youtubeId: ID }), file('b.mp4')];
  const queue = queueOf(saved[0], saved[1], entry(ID));
  // Playing the entry that just arrived: that one stays, the double goes.
  expect(settleYoutubeEntries(queue, saved, 2)).toMatchObject({ index: 0, queue: [{ queueId: 'q2' }, { queueId: 'q1' }] });
  // Playing another: it keeps its place.
  expect(settleYoutubeEntries(queue, saved, 1)).toMatchObject({ index: 1, queue: [{ queueId: 'q0' }, { queueId: 'q1' }] });
  expect(settleYoutubeEntries(queueOf(saved[1]), saved, 0)).toBeNull();
});

it('leaves songs alone that the user put in Up next twice', () => {
  const b = file('b.mp4');
  const queue = queueOf(b, b, entry(ID));
  const settled = settleYoutubeEntries(queue, [b, file('a.mp4', { youtubeId: ID })], 0)!;
  expect(settled.queue.map(item => item.queueId)).toEqual(['q0', 'q1', 'q2']);
});

it('finds the file of a Watch by its address, its id and its YouTube video', () => {
  const watch = (id: string, extra = {}): any => ({ id: `watch-${id}`, sourceId: id, url: `https://srv/${id}`, title: id, type: 'watch', ...extra });
  const saved = [
    file('watch-1.mp4', { sourceId: '1' }),
    file('watch-2.mp4', { sourceId: '2', remoteUrl: 'https://old/2' }),
    file('song.mp4', { youtubeId: ID }),
    file('sound.mp3', { youtubeId: 'onlysound__' }),
  ];
  const copies = savedCopiesByUrl(saved, [watch('1'), watch('3', { youtubeId: ID }), watch('4', { youtubeId: 'onlysound__' })]);
  expect(copies.get('https://srv/1')).toMatch(/watch-1/);
  expect(copies.get('https://old/2')).toMatch(/watch-2/);
  expect(copies.get('https://srv/3')).toMatch(/song/);
  expect(copies.has('https://srv/4')).toBe(false);
});

it('saves a playlist to the account without this phone’s own addresses', () => {
  const saved = [
    file('song.mp4', { youtubeId: ID }), file('sound.mp3', { youtubeId: ID }),
    file('watch-2.mp4', { sourceId: '2', remoteUrl: 'https://srv/2' }), file('own.mp4'),
  ];
  const urls = (watches: any[]) => portableQueue(queueOf(...saved), saved, watches).map(item => item.url);
  expect(urls([])).toEqual([entry(ID).url, entry(ID, true).url, 'https://srv/2', saved[3].url]);
  const watch: any = { id: 'watch-7', sourceId: '7', url: 'https://srv/7', type: 'watch', youtubeId: ID };
  expect(urls([watch])[0]).toBe('https://srv/7');
});

it('re-bases only our own downloads', () => {
  const now = 'file:///now/Documents/downloads/a.mp4';
  expect(currentDownloadUri('file:///old/Documents/downloads/a.mp4')).toBe(now);
  expect(currentDownloadUri(now)).toBe(now);
  for (const other of ['', 'https://x/Documents/downloads/a.mp4', 'file:///old/DCIM/a.mp4', 'file:///old/Documents/downloads/in/a.mp4']) {
    expect(currentDownloadUri(other)).toBe(other);
  }
});

it('steps past songs that cannot play, in the shuffled order too', () => {
  const can = (...ok: number[]) => (index: number) => ok.includes(index);
  expect(stepToPlayable(4, 0, 1, false, null, can(0, 3))).toBe(3);
  expect(stepToPlayable(4, 0, 1, false, null, can(0))).toBe(-1);
  expect(stepToPlayable(4, 0, 1, true, null, can(0))).toBe(0);
  expect(stepToPlayable(4, 2, -1, true, null, can(3))).toBe(3);
  expect(stepToPlayable(4, 2, 1, false, [2, 0, 3, 1], can(1, 3))).toBe(3);
  expect(stepToPlayable(0, 0, 1, true, null, can())).toBe(-1);
});

describe('downloads that were cut off', () => {
  const url = entry(ID).url;
  const request = { url, title: 'Song', quality: 720, audioOnly: false, postAsWatch: true };
  const restart = () => resetPlayerDownloadsForTests();

  it('start again as they were asked for, once per run and three times in all', async () => {
    downloadYoutubeEntry(request);
    await settle();
    expect(mockStarted[0]).toMatchObject({ url, quality: 720, postAsWatch: true, saveToDevice: true });
    // Same run: not again.
    expect(await takeDownloadsToResume([url])).toEqual([]);
    restart();
    expect(await takeDownloadsToResume([url])).toMatchObject([{ ...request, tries: 2 }]);
    expect(await takeDownloadsToResume([url])).toEqual([]);
    restart();
    expect(await takeDownloadsToResume([url])).toMatchObject([{ tries: 3 }]);
    restart();
    expect(await takeDownloadsToResume([url])).toEqual([]);
    expect(mockStore.size).toBe(0);
  });

  it('are forgotten when done, cancelled, taken out of Up next, or old', async () => {
    for (const status of ['completed', 'cancelled']) {
      downloadYoutubeEntry(request);
      mockDone[`job${mockStarted.length}`]({ status });
      await settle();
      expect(await pendingPlayerDownload(url)).toBeNull();
    }
    downloadYoutubeEntry(request);
    mockDone[`job${mockStarted.length}`]({ status: 'failed' });
    await settle();
    expect(await pendingPlayerDownload(url)).toMatchObject({ title: 'Song' });
    restart();
    expect(await takeDownloadsToResume([])).toEqual([]);
    expect(mockStore.size).toBe(0);

    await rememberPlayerDownload(request);
    const all = JSON.parse(mockStore.get('videoPlayerPendingDownloads')!);
    all[url].askedAt = Date.now() - 8 * 24 * 60 * 60 * 1000;
    mockStore.set('videoPlayerPendingDownloads', JSON.stringify(all));
    restart();
    expect(await takeDownloadsToResume([url])).toEqual([]);
  });

  it('one asked for while the list is being checked is left alone', async () => {
    await rememberPlayerDownload(request);
    expect(await takeDownloadsToResume([])).toEqual([]);
    expect(await pendingPlayerDownload(url)).toMatchObject({ tries: 1 });
  });

  it('survive a damaged note on the phone', async () => {
    mockStore.set('videoPlayerPendingDownloads', '{broken');
    expect(await takeDownloadsToResume([url])).toEqual([]);
    mockStore.set('videoPlayerPendingDownloads', JSON.stringify({ [url]: null }));
    expect(await takeDownloadsToResume([url])).toEqual([]);
  });
});
