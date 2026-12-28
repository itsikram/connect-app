/** My own profile kept for use without internet (lib/profileCache). */
const mockFiles = new Map<string, string>();
const mockDownloads: string[] = [];
let mockFail = false;
jest.mock('expo-file-system/legacy', () => ({
  documentDirectory: 'file:///docs/',
  makeDirectoryAsync: async () => {},
  readAsStringAsync: async (p: string) => {
    if (!mockFiles.has(p)) throw new Error('missing');
    return mockFiles.get(p);
  },
  writeAsStringAsync: async (p: string, text: string) => void mockFiles.set(p, text),
  moveAsync: async ({ from, to }: any) => {
    mockFiles.set(to, mockFiles.get(from)!);
    mockFiles.delete(from);
  },
  deleteAsync: async (p: string) => {
    [...mockFiles.keys()].filter(k => k === p || (p.endsWith('/') && k.startsWith(p))).forEach(k => mockFiles.delete(k));
  },
  getInfoAsync: async (p: string) => ({ exists: mockFiles.has(p) }),
  downloadAsync: async (url: string, file: string) => {
    if (mockFail) throw new Error('Network request failed');
    mockDownloads.push(url);
    mockFiles.set(file, 'img');
    return { status: 200 };
  },
}));

import { forgetProfileCache, isOfflineError, openProfileCache } from '../src/lib/profileCache';

/** As after the app was closed: nothing kept in memory. */
const restarted = () => {
  let fresh!: typeof import('../src/lib/profileCache');
  jest.isolateModules(() => {
    fresh = require('../src/lib/profileCache');
  });
  return fresh;
};

beforeEach(async () => {
  await forgetProfileCache('alice');
  await forgetProfileCache('bob');
  mockFiles.clear();
  mockDownloads.length = 0;
  mockFail = false;
});

it('is there after the app is closed, and only for its own account', async () => {
  await openProfileCache('alice').write({ profile: { _id: 'alice', fullName: 'Alice' }, posts: [{ _id: 'p1' }] });
  await openProfileCache('alice').write({ connects: [{ _id: 'c1' }] });
  const app = restarted();
  await expect(app.openProfileCache('alice').read()).resolves.toMatchObject({
    profile: { fullName: 'Alice' },
    posts: [{ _id: 'p1' }],
    connects: [{ _id: 'c1' }],
  });
  await expect(app.openProfileCache('bob').read()).resolves.toBeNull();
});

it('keeps a limited number of each list', async () => {
  await openProfileCache('alice').write({ posts: Array.from({ length: 90 }, (_, i) => ({ _id: i })) });
  expect((await openProfileCache('alice').read())!.posts).toHaveLength(40);
});

it('logging out removes it, and what was still loading is not saved again', async () => {
  const handle = openProfileCache('alice');
  await handle.write({ posts: [{ _id: 'p1' }] });
  await openProfileCache('bob').write({ posts: [{ _id: 'b1' }] });
  await forgetProfileCache('alice');
  await handle.write({ posts: [{ _id: 'late' }] });
  await handle.keepPicture('cover', 'https://x/c.jpg', 'https://x/c.jpg');
  expect([...mockFiles.keys()].filter(k => k.includes('/alice/'))).toEqual([]);
  await expect(restarted().openProfileCache('alice').read()).resolves.toBeNull();
  await expect(restarted().openProfileCache('bob').read()).resolves.toMatchObject({ posts: [{ _id: 'b1' }] });
});

it('keeps the two top pictures, replaces the old one, and keeps it when a download fails', async () => {
  const cache = openProfileCache('alice');
  await cache.keepPicture('cover', 'https://x/a.jpg', 'https://x/a.jpg?w=800');
  const first = (await cache.read())!.cover!;
  expect(first).toMatchObject({ url: 'https://x/a.jpg' });
  await cache.keepPicture('cover', 'https://x/a.jpg', 'https://x/a.jpg?w=800');
  expect(mockDownloads).toHaveLength(1);
  mockFail = true;
  await cache.keepPicture('cover', 'https://x/b.jpg', 'https://x/b.jpg');
  expect((await cache.read())!.cover).toEqual(first);
  mockFail = false;
  await cache.keepPicture('cover', 'https://x/b.jpg', 'https://x/b.jpg');
  expect((await cache.read())!.cover!.url).toBe('https://x/b.jpg');
  expect(mockFiles.has(first.file)).toBe(false);
});

it('a picture that is gone from the phone is not offered', async () => {
  const cache = openProfileCache('alice');
  await cache.keepPicture('avatar', 'https://x/me.jpg', 'https://x/me.jpg');
  mockFiles.delete((await cache.read())!.avatar!.file);
  expect((await restarted().openProfileCache('alice').read())!.avatar).toBeUndefined();
});

it('knows no internet from a server answer', () => {
  expect(isOfflineError({ request: {}, message: 'Network Error' })).toBe(true);
  expect(isOfflineError({ message: 'timeout of 30000ms exceeded' })).toBe(true);
  expect(isOfflineError({ response: { status: 500 }, request: {} })).toBe(false);
  expect(isOfflineError(null)).toBe(false);
});
