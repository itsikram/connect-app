// Media player preloading: every upcoming track on Wi-Fi, only the next one on
// mobile data. The file system, network and downloads are faked here.
type Download = { url: string; to: string; finish: (over?: any) => void; fail: () => void; cancelled: boolean };

const mockFiles = new Map<string, number>();
const mockDownloads: Download[] = [];
let mockFree = 50 * 1024 ** 3;
let mockNetListener: ((net: any) => void) | null = null;
let mockNet: any = null;
let mockCallBusy = false;

jest.mock('expo-file-system', () => {
  class MockFile {
    uri: string;
    name: string;
    constructor(...parts: any[]) {
      this.uri = parts.map(p => (typeof p === 'string' ? p : p.uri)).join('/').replace(/([^:/])\/+/g, '$1/');
      this.name = this.uri.split('/').pop()!;
    }
    get exists() { return mockFiles.has(this.uri); }
    get size() { return mockFiles.get(this.uri) ?? 0; }
    get lastModified() { return 1; }
    delete() { mockFiles.delete(this.uri); }
  }
  class MockDirectory {
    uri: string;
    constructor(...parts: any[]) {
      this.uri = parts.map(p => (typeof p === 'string' ? p : p.uri)).join('/');
    }
    get exists() { return true; }
    create() {}
    list() {
      return [...mockFiles.keys()].filter(uri => uri.startsWith(`${this.uri}/`)).map(uri => new MockFile(uri));
    }
  }
  return {
    File: MockFile,
    Directory: MockDirectory,
    Paths: { cache: { uri: 'file:///cache' }, get availableDiskSpace() { return mockFree; } },
  };
});

jest.mock('expo-file-system/legacy', () => ({
  createDownloadResumable: (url: string, to: string) => {
    let settle: (value: any) => void;
    let reject: (error: Error) => void;
    const result = new Promise((res, rej) => { settle = res; reject = rej; });
    const entry: Download = {
      url,
      to,
      cancelled: false,
      finish: ({ size = 100, status = 200, headers = { 'Content-Type': 'video/mp4', 'Content-Length': '100' } } = {}) => {
        mockFiles.set(to, size);
        settle({ status, headers, uri: to });
      },
      fail: () => reject(new Error('network')),
    };
    return {
      downloadAsync: () => { mockDownloads.push(entry); mockFiles.set(to, 1); return result; },
      cancelAsync: async () => { entry.cancelled = true; settle(undefined); },
    };
  },
  moveAsync: async ({ from, to }: any) => {
    mockFiles.set(to, mockFiles.get(from)!);
    mockFiles.delete(from);
  },
}));

jest.mock('@react-native-community/netinfo', () => ({
  __esModule: true,
  default: {
    addEventListener: (listener: any) => {
      mockNetListener = listener;
      listener(mockNet);
      return () => { mockNetListener = null; };
    },
  },
}));

jest.mock('../src/lib/callSession', () => ({ isCallBusy: () => mockCallBusy }));
// Songs that play from the server have their own test (ytStream.test).
jest.mock('../src/lib/api', () => ({ __esModule: true, default: { get: async () => ({ data: {} }), post: async () => ({ data: {} }) } }));
jest.mock('../src/lib/config', () => ({ __esModule: true, default: {} }));

const WIFI = { type: 'wifi', isConnected: true, details: { isConnectionExpensive: false } };
const DATA = { type: 'cellular', isConnected: true, details: { isConnectionExpensive: true } };
const url = (name: string) => `https://cdn.test/${name}.mp4`;
const flush = async () => { for (let i = 0; i < 12; i += 1) await Promise.resolve(); };
const running = () => mockDownloads[mockDownloads.length - 1];
const started = () => mockDownloads.map(d => d.url);

let preload: typeof import('../src/lib/playerPreload');

const play = (current: string, upcoming: string[], playing = true) =>
  preload.setPreloadPlan('player', { current: url(current), upcoming: upcoming.map(url), playing });

beforeEach(() => {
  jest.resetModules();
  jest.spyOn(console, 'warn').mockImplementation(() => {});
  mockFiles.clear();
  mockDownloads.length = 0;
  mockFree = 50 * 1024 ** 3;
  mockNet = WIFI;
  mockCallBusy = false;
  preload = require('../src/lib/playerPreload');
});

it('loads every upcoming track on Wi-Fi, one after another in order', async () => {
  play('a', ['b', 'c', 'd']);
  await flush();
  expect(started()).toEqual([url('b')]);
  for (const name of ['b', 'c', 'd']) {
    expect(running().url).toBe(url(name));
    running().finish();
    await flush();
  }
  expect(started()).toEqual(['b', 'c', 'd'].map(url));
  expect(preload.getPlayableUri(url('d'))).toMatch(/^file:\/\/\/cache\/player-preload\/\w+\.mp4$/);
  expect(preload.getPlayableUri(url('a'))).toBe(url('a'));
});

it('loads only the next track on mobile data, then the one after when it starts', async () => {
  mockNet = DATA;
  play('a', ['b', 'c', 'd']);
  await flush();
  running().finish();
  await flush();
  expect(started()).toEqual([url('b')]);

  play('b', ['c', 'd']);
  await flush();
  expect(started()).toEqual([url('b'), url('c')]);
});

it('leaving Wi-Fi stops a later track but keeps the next one loading', async () => {
  play('a', ['b', 'c']);
  await flush();
  mockNetListener!(DATA);
  await flush();
  expect(running()).toMatchObject({ url: url('b'), cancelled: false });

  mockNetListener!(WIFI);
  running().finish();
  await flush();
  expect(running().url).toBe(url('c'));
  mockNetListener!(DATA);
  await flush();
  expect(running()).toMatchObject({ url: url('c'), cancelled: true });
  expect([...mockFiles.keys()].some(uri => uri.endsWith('.part'))).toBe(false);

  mockNetListener!(WIFI);
  await flush();
  expect(started()).toEqual([url('b'), url('c'), url('c')]);
});

it('starts nothing while paused, offline or in a call', async () => {
  play('a', ['b'], false);
  await flush();
  expect(started()).toEqual([]);

  mockCallBusy = true;
  play('a', ['b']);
  await flush();
  expect(started()).toEqual([]);

  mockCallBusy = false;
  mockNetListener!({ type: 'none', isConnected: false });
  await flush();
  expect(started()).toEqual([]);
  mockNetListener!(WIFI);
  await flush();
  expect(started()).toEqual([url('b')]);
});

it('keeps the running download when the screen hands over to the pop-out', async () => {
  play('a', ['b']);
  await flush();
  preload.setPreloadPlan('player', null);
  preload.setPreloadPlan('pop-out', { current: url('a'), upcoming: [url('b')], playing: true });
  await flush();
  expect(mockDownloads).toHaveLength(1);
  expect(running().cancelled).toBe(false);

  preload.setPreloadPlan('pop-out', null);
  await flush();
  expect(running().cancelled).toBe(true);
  expect(mockNetListener).toBeNull();
});

it('rejects error pages and cut-off files, and gives up after two tries', async () => {
  play('a', ['b', 'c', 'd']);
  await flush();
  running().finish({ headers: { 'content-type': 'text/html; charset=utf-8' } });
  await flush();
  expect(running().url).toBe(url('c'));
  running().finish({ size: 40 });
  await flush();
  running().fail();
  await flush();
  expect(started()).toEqual([url('b'), url('c'), url('c'), url('d')]);
  expect(preload.getPlayableUri(url('b'))).toBe(url('b'));
  expect(preload.getPlayableUri(url('c'))).toBe(url('c'));
});

it('streams again when the saved file is gone or would not play', async () => {
  play('a', ['b']);
  await flush();
  running().finish();
  await flush();
  const saved = preload.getPlayableUri(url('b'));
  expect(saved).toMatch(/^file:/);
  mockFiles.clear();
  expect(preload.getPlayableUri(url('b'))).toBe(url('b'));

  play('a', ['b', 'c']);
  await flush();
  running().finish();
  await flush();
  preload.discardPreloaded(url('b'));
  expect(preload.getPlayableUri(url('b'))).toBe(url('b'));
  expect(mockFiles.has(saved)).toBe(false);
});

it('drops played tracks to make room, and never the ones coming sooner', async () => {
  const big = { size: preload.MAX_CACHE_BYTES / 2, headers: {} };
  play('a', ['b', 'c', 'd']);
  await flush();
  running().finish(big);
  await flush();
  running().finish(big);
  await flush();
  expect(started()).toEqual([url('b'), url('c')]);

  // "b" is being played now, "c" is next: neither may go.
  play('b', ['c', 'd']);
  await flush();
  expect(started()).toHaveLength(2);

  play('c', ['d']);
  await flush();
  expect(running().url).toBe(url('d'));
  expect(preload.getPlayableUri(url('b'))).toBe(url('b'));
  expect(preload.getPlayableUri(url('c'))).toMatch(/^file:/);
});

it('leaves a nearly full phone alone', async () => {
  mockFree = preload.MIN_FREE_BYTES - 1;
  play('a', ['b']);
  await flush();
  expect(started()).toEqual([]);
});

it('finds tracks saved before a restart and removes half-done files', async () => {
  play('a', ['b']);
  await flush();
  running().finish();
  await flush();
  const saved = preload.getPlayableUri(url('b'));
  mockFiles.set('file:///cache/player-preload/abc.part', 5);
  jest.resetModules();
  const again = require('../src/lib/playerPreload');
  expect(again.getPlayableUri(url('b'))).toBe(saved);
  expect(mockFiles.has('file:///cache/player-preload/abc.part')).toBe(false);
});

it('knows Wi-Fi from mobile data, and treats a hotspot as data', () => {
  const { preloadModeFor } = preload;
  expect(preloadModeFor(WIFI)).toBe('all');
  expect(preloadModeFor({ type: 'wifi', isConnected: true, details: null })).toBe('all');
  expect(preloadModeFor({ ...WIFI, details: { isConnectionExpensive: true } })).toBe('next');
  expect(preloadModeFor(DATA)).toBe('next');
  expect(preloadModeFor({ type: 'vpn', isConnected: true, details: { isConnectionExpensive: true } })).toBe('next');
  expect(preloadModeFor({ type: 'none', isConnected: false })).toBe('none');
});

it('lists what comes next, wrapping only when the list repeats', () => {
  const list = ['a', 'b', 'c'].map(name => ({ url: url(name) }));
  expect(preload.upcomingUrls(list, 1, false)).toEqual([url('c')]);
  expect(preload.upcomingUrls(list, 1, true)).toEqual([url('c'), url('a')]);
  expect(preload.upcomingUrls(list, 2, false)).toEqual([]);
});

it('skips device files, live streams and YouTube pages', () => {
  const { canPreload } = preload;
  expect(canPreload(url('a'))).toBe(true);
  expect(canPreload('file:///downloads/a.mp4')).toBe(false);
  expect(canPreload('https://cdn.test/live.m3u8?x=1')).toBe(false);
  expect(canPreload('https://www.youtube.com/watch?v=abcdefghijk')).toBe(false);
  expect(canPreload('https://cdn.test/a.mp4?v=2')).toBe(true);
});

const own = (name: string) => `https://api.test/api/media/drive-1/${name.repeat(12)}/${name}.mp4`;
const light = (name: string) => `${own(name)}?audio=1`;

it('asks for the sound only of videos on our server, and nothing else', () => {
  expect(preload.audioOnlyUrl(own('a'))).toBe(light('a'));
  expect(preload.audioOnlyUrl(`${own('a')}#t=5`)).toBe(light('a'));
  for (const same of [light('a'), own('a').replace('.mp4', '.mp3'), url('a'), 'file:///x/api/media/d/aaaaaaaaaaaa/a.mp4', '']) {
    expect(preload.audioOnlyUrl(same)).toBe(same);
  }
});

it('saves the sound only in audio mode, except where a full copy is here', async () => {
  const list = (audioOnly: boolean) => {
    preload.setPreloadPlan('player', { current: own('a'), upcoming: [own('b'), own('c')], playing: true, audioOnly });
    return flush();
  };
  await list(false);
  running().finish();
  await flush();
  expect(started()).toEqual([own('b'), own('c')]);

  // Switching cancels the big download for the small one; "b" is already here.
  await list(true);
  expect(mockDownloads[1].cancelled).toBe(true);
  expect(started()[2]).toBe(light('c'));
  running().finish({ headers: { 'Content-Type': 'audio/mp4' } as any });
  await flush();
  expect(mockDownloads).toHaveLength(3);

  expect(preload.getPlayableUri(own('b'), true)).toBe(preload.getPlayableUri(own('b')));
  expect(preload.getPlayableUri(own('b'))).toMatch(/^file:/);
  expect(preload.getPlayableUri(own('c'), true)).toMatch(/^file:/);
  // The sound alone is no use once the picture is wanted.
  expect(preload.getPlayableUri(own('c'))).toBe(own('c'));
});

it('while saving data loads only the sound of the next track, never a whole video', async () => {
  const saver = require('../src/lib/dataSaver') as typeof import('../src/lib/dataSaver');
  mockNet = DATA;
  saver.startDataSaver();
  play('a', ['b', 'c']);
  await flush();
  expect(started()).toEqual([]);

  preload.setPreloadPlan('player', { current: url('a'), upcoming: ['b', 'c'].map(url), playing: true, audioOnly: true });
  await flush();
  expect(started()).toEqual([url('b')]);
  running().finish();
  await flush();
  expect(started()).toEqual([url('b')]);

  // Turned off in Settings: the next video is loaded again
  saver.setDataSaverMode('off');
  play('b', ['c']);
  await flush();
  expect(started()).toEqual([url('b'), url('c')]);
});
