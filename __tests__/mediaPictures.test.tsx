// Thumbnails kept on the phone, the covers drawn from them for the notification
// bar, and what a player hands to expo-video.
import React from 'react';
import renderer, { act } from 'react-test-renderer';
import { Platform } from 'react-native';

const mockFiles = new Map<string, string>(); // URI -> contents
const mockStore = new Map<string, string>();
const mockNet = { online: true, type: 'image/jpeg', asked: [] as string[] };
const mockLoaded: any[] = [];

jest.mock('expo-file-system', () => {
  class MockFile {
    uri: string;
    constructor(...parts: any[]) { this.uri = parts.map(p => (typeof p === 'string' ? p : p.uri)).join('/'); }
    get name() { return this.uri.split('/').pop(); }
    get exists() { return mockFiles.has(this.uri); }
    get lastModified() { return 1; }
    delete() { mockFiles.delete(this.uri); }
  }
  class MockDirectory {
    uri: string;
    constructor(...parts: any[]) { this.uri = parts.map(p => (typeof p === 'string' ? p : p.uri)).join('/'); }
    get exists() { return true; }
    list() { return [...mockFiles.keys()].filter(uri => uri.startsWith(`${this.uri}/`)).map(uri => new MockFile(uri)); }
  }
  return { File: MockFile, Directory: MockDirectory, Paths: { document: { uri: 'file:///doc' }, cache: { uri: 'file:///cache' } } };
});
jest.mock('expo-file-system/legacy', () => ({
  documentDirectory: 'file:///doc/',
  EncodingType: { Base64: 'base64' },
  createDownloadResumable: (url: string, to: string) => ({
    downloadAsync: async () => {
      mockNet.asked.push(url);
      if (!mockNet.online) throw new Error('offline');
      mockFiles.set(to, `picture of ${url}`);
      return { status: 200, uri: to, headers: { 'Content-Type': mockNet.type } };
    },
    cancelAsync: async () => {},
  }),
  writeAsStringAsync: async (to: string, text: string) => { mockFiles.set(to, text); },
  moveAsync: async ({ from, to }: any) => { mockFiles.set(to, mockFiles.get(from)!); mockFiles.delete(from); },
  deleteAsync: async (uri: string) => { mockFiles.delete(uri); },
  getInfoAsync: async (uri: string) => ({ exists: mockFiles.has(uri) || uri.endsWith('/'), size: 5 }),
  makeDirectoryAsync: async () => {},
  readDirectoryAsync: async (dir: string) =>
    [...mockFiles.keys()].filter(uri => uri.startsWith(dir)).map(uri => uri.slice(dir.length)),
}));
jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: {
    getItem: async (key: string) => mockStore.get(key) ?? null,
    setItem: async (key: string, value: string) => { mockStore.set(key, value); },
  },
}));
jest.mock('expo-notifications', () => ({}));
jest.mock('expo-media-library/legacy', () => { throw new Error('no gallery here'); });
jest.mock('expo-audio', () => ({ RecordingPresets: {}, AudioQuality: {} }));
jest.mock('expo-audio/build/AudioModule', () => ({}));
jest.mock('../src/lib/callSession', () => ({ isCallBusy: () => false }));
jest.mock('../src/lib/expoGo', () => ({ isExpoGo: () => true }));
jest.mock('expo-video', () => ({
  VideoView: () => null,
  useVideoPlayer: (source: any) => {
    const ReactLib = require('react');
    ReactLib.useMemo(() => mockLoaded.push(source), [JSON.stringify(source)]);
    return ReactLib.useMemo(
      () => ({ play() {}, pause() {}, addListener: () => ({ remove() {} }) }),
      [],
    );
  },
}));
// The drawing itself is checked by eye; here: what is drawn, and how often.
const mockDrawn: string[] = [];
jest.mock('@shopify/react-native-skia', () => {
  const chain: any = new Proxy(() => chain, { get: (_t, key) => (key === 'then' ? undefined : chain) });
  return {
    AlphaType: {}, BlurStyle: {}, ColorType: {}, FilterMode: {}, ImageFormat: {}, MipmapMode: {}, TileMode: {},
    Skia: {
      Data: { fromBase64: () => 'badge', fromURI: async (uri: string) => mockFiles.get(uri) },
      Image: {
        MakeImageFromEncoded: (data: string) =>
          data === 'badge' || /jpg/.test(data) ? { data, width: () => 480, height: () => 360 } : null,
      },
      Surface: {
        Make: () => ({
          getCanvas: () => ({ drawRect() {}, drawRRect() {}, drawImageRectOptions: (image: any) => { mockDrawn.push(image.data); } }),
          flush() {},
          makeImageSnapshot: () => ({ readPixels: () => null, encodeToBase64: () => 'cover' }),
        }),
      },
      Paint: () => chain, Shader: chain, MaskFilter: chain,
      Color: () => 0, Point: () => 0, XYWHRect: () => 0, RRectXY: () => 0,
    },
  };
});

const A = 'https://i.test/a.jpg';
const B = 'https://i.test/b.jpg';
const fresh = () => {
  let modules: any;
  jest.isolateModules(() => {
    modules = { ...require('../src/lib/mediaThumbnails'), ...require('../src/lib/mediaCover'), ...require('../src/lib/downloads') };
  });
  return modules as typeof import('../src/lib/mediaThumbnails') &
    typeof import('../src/lib/mediaCover') & typeof import('../src/lib/downloads');
};
const setOS = (os: string) => Object.defineProperty(Platform, 'OS', { value: os, configurable: true });

beforeEach(() => {
  mockFiles.clear();
  mockStore.clear();
  mockDrawn.length = 0;
  mockLoaded.length = 0;
  Object.assign(mockNet, { online: true, type: 'image/jpeg', asked: [] });
  setOS('android');
});
afterAll(() => setOS('ios'));

it('keeps a thumbnail once and shows it without a connection', async () => {
  let app = fresh();
  expect(app.thumbnailOnPhone(A)).toBeNull();
  await Promise.all([app.saveThumbnail(A), app.saveThumbnails([A, undefined, '', A])]);
  expect(mockNet.asked).toEqual([A]);

  mockNet.online = false;
  app = fresh(); // the app was closed in between
  expect(mockFiles.get(app.thumbnailOnPhone(A)!)).toBe(`picture of ${A}`);
  expect(await app.saveThumbnail(B)).toBeNull();
  expect([...mockFiles.keys()].some(uri => uri.endsWith('.part'))).toBe(false);
});

it('keeps no videos or error pages as a thumbnail', async () => {
  const app = fresh();
  expect(await app.saveThumbnail('https://i.test/clip.mp4')).toBeNull();
  expect(app.artworkFor('https://i.test/clip.mp4')).toBeUndefined();
  expect(mockNet.asked).toEqual([]);
  mockNet.type = 'text/html';
  expect(await app.saveThumbnail(A)).toBeNull();
  expect(mockFiles.size).toBe(0);
});

it('draws the cover once and gives it to the notification, also offline', async () => {
  let app = fresh();
  expect(app.artworkFor(A)).toBe(A); // nothing on the phone yet
  const cover = await app.prepareCover(A);
  expect(mockDrawn).toEqual([`picture of ${A}`, `picture of ${A}`, 'badge']);
  expect(app.artworkFor(A)).toBe(cover);

  mockNet.online = false;
  app = fresh();
  expect(app.artworkFor(A)).toBe(cover);
  await app.prepareCover(A);
  expect(mockDrawn).toHaveLength(3);
  // No thumbnail, and one that can't be had: Connect's own cover.
  const own = await app.prepareCover('');
  expect(app.artworkFor('')).toBe(own);
  expect(await app.prepareCover(B)).toBeNull();
});

it('leaves a picture it cannot read alone, and web pictures to the iPhone', async () => {
  const app = fresh();
  const odd = 'https://i.test/odd.avif';
  expect(await app.prepareCover(odd)).toBeNull();
  expect(await app.prepareCover(odd)).toBeNull();
  expect(mockDrawn).toEqual([]);

  setOS('ios');
  expect(await app.prepareCover(A)).toBeNull();
  expect(app.artworkFor(A)).toBe(A);
  expect(app.artworkFor('file:///a.jpg')).toBeUndefined();
});

it('saves the picture with a download and forgets it with the file', async () => {
  const app = fresh();
  jest.spyOn(console, 'warn').mockImplementation(() => {});
  const save = (name: string, thumbnail?: string) =>
    app.downloadVideoAndSave(`https://v.test/${name}.mp4`, name, { silent: true, exactName: true, thumbnail });
  await Promise.all([save('one', A), save('two', B), save('three')]);

  const list = await app.listDownloads();
  expect(Object.fromEntries(list.map(item => [item.name, item.thumbnail]))).toEqual({
    'one.mp4': A, 'two.mp4': B, 'three.mp4': '',
  });
  expect(app.thumbnailOnPhone(A)).not.toBeNull();
  await app.deleteDownload(list.find(item => item.name === 'one.mp4')!.path);
  expect(JSON.parse(mockStore.get('@download_thumbnails')!)).toEqual({ 'two.mp4': B });
});

it('gives the player title and picture, without loading a playing track again', async () => {
  const { Video } = require('../src/lib/avCompat');
  const show = (uri: string, title: string, artwork: string) => (
    <Video source={{ uri }} trackKey={uri} shouldPlay nowPlaying={{ title, artist: 'Connect', artwork }} />
  );
  let tree: any;
  await act(async () => { tree = renderer.create(show('a.mp4', 'Song A', A)); });
  // The cover is ready only now: not worth an interruption.
  await act(async () => { tree.update(show('a.mp4', 'Song A', 'file:///cover.jpg')); });
  await act(async () => { tree.update(show('b.mp4', 'Song B', 'file:///b.jpg')); });
  await act(async () => { tree.unmount(); });
  expect(mockLoaded).toEqual([
    { uri: 'a.mp4', metadata: { title: 'Song A', artist: 'Connect', artwork: A } },
    { uri: 'b.mp4', metadata: { title: 'Song B', artist: 'Connect', artwork: 'file:///b.jpg' } },
  ]);
});
