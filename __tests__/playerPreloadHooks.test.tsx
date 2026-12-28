// What the player is given to play: the saved copy when a track starts, never a
// switch half-way, and streaming again when the saved copy is broken.
import React from 'react';
import renderer, { act } from 'react-test-renderer';

const mockFiles = new Map<string, number>();
const mockPending: { url: string; finish: () => void }[] = [];

jest.mock('expo-file-system', () => {
  class MockFile {
    uri: string;
    constructor(...parts: any[]) { this.uri = parts.map(p => (typeof p === 'string' ? p : p.uri)).join('/'); }
    get exists() { return mockFiles.has(this.uri); }
    get size() { return mockFiles.get(this.uri) ?? 0; }
    delete() { mockFiles.delete(this.uri); }
  }
  class MockDirectory extends MockFile {
    get exists() { return true; }
    list() { return []; }
  }
  return {
    File: MockFile,
    Directory: MockDirectory,
    Paths: { cache: { uri: 'file:///cache' }, availableDiskSpace: 50 * 1024 ** 3 },
  };
});
jest.mock('expo-file-system/legacy', () => ({
  createDownloadResumable: (url: string, to: string) => ({
    downloadAsync: () => new Promise(resolve => {
      mockPending.push({
        url,
        finish: () => { mockFiles.set(to, 100); resolve({ status: 200, headers: { 'content-type': 'audio/mpeg' } }); },
      });
    }),
    cancelAsync: async () => {},
  }),
  moveAsync: async ({ from, to }: any) => { mockFiles.set(to, mockFiles.get(from)!); mockFiles.delete(from); },
}));
jest.mock('@react-native-community/netinfo', () => ({
  __esModule: true,
  default: { addEventListener: (cb: any) => { cb({ type: 'cellular', isConnected: true }); return () => {}; } },
}));
jest.mock('../src/lib/callSession', () => ({ isCallBusy: () => false }));
jest.mock('../src/lib/api', () => ({ __esModule: true, default: { get: async () => ({ data: {} }), post: async () => ({ data: {} }) } }));
jest.mock('../src/lib/config', () => ({ __esModule: true, default: {} }));

import { usePlayableUri, useTrackPreload } from '../src/lib/playerPreload';

const LIST = ['a', 'b', 'c'].map(name => ({ url: `https://cdn.test/${name}` }));
let seen: ReturnType<typeof usePlayableUri>;

function Player({ index }: { index: number }) {
  useTrackPreload({ owner: 'test', playlist: LIST, index, looping: false, enabled: true, playing: true });
  seen = usePlayableUri(LIST[index].url, String(index));
  return null;
}

it('plays the next track from the phone and falls back to streaming', async () => {
  let tree: any;
  await act(async () => { tree = renderer.create(<Player index={0} />); });
  expect(seen.uri).toBe(LIST[0].url);
  expect(mockPending.map(d => d.url)).toEqual([LIST[1].url]);

  await act(async () => { mockPending[0].finish(); });
  await act(async () => { tree.update(<Player index={0} />); });
  expect(seen.uri).toBe(LIST[0].url);

  await act(async () => { tree.update(<Player index={1} />); });
  expect(seen.uri).toMatch(/^file:.*\.mp3$/);
  expect(mockPending.map(d => d.url)).toEqual([LIST[1].url, LIST[2].url]);

  // "c" finishing must not disturb "b", which is playing.
  const playing = seen.uri;
  await act(async () => { mockPending[1].finish(); });
  await act(async () => { tree.update(<Player index={1} />); });
  expect(seen.uri).toBe(playing);

  await act(async () => { seen.onPlaybackError(); });
  expect(seen.uri).toBe(LIST[1].url);
  expect(mockFiles.has(playing!)).toBe(false);

  await act(async () => { tree.unmount(); });
});

it('changes source with the mode, and steps down to the video when the sound fails', async () => {
  const own = (name: string) => `https://api.test/api/media/drive-1/${name.repeat(12)}/${name}.mp4`;
  const Switched = ({ name, audioOnly }: { name: string; audioOnly: boolean }) => {
    seen = usePlayableUri(own(name), name, audioOnly);
    return null;
  };
  let tree: any;
  await act(async () => { tree = renderer.create(<Switched name="x" audioOnly={false} />); });
  expect(seen.uri).toBe(own('x'));
  await act(async () => { tree.update(<Switched name="x" audioOnly />); });
  expect(seen.uri).toBe(`${own('x')}?audio=1`);
  await act(async () => { seen.onPlaybackError(); });
  expect(seen.uri).toBe(own('x'));
  await act(async () => { seen.onPlaybackError(); });
  expect(seen.uri).toBe(own('x'));
  await act(async () => { tree.update(<Switched name="y" audioOnly />); });
  expect(seen.uri).toBe(`${own('y')}?audio=1`);
  await act(async () => { tree.update(<Switched name="x" audioOnly />); });
  expect(seen.uri).toBe(`${own('x')}?audio=1`);
  await act(async () => { tree.unmount(); });
});
