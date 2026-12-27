// Files on their way from another app to Connect Share (src/lib/connectShare/outbox.ts).
const mockMoved: string[] = [];
let mockFails = '';
jest.mock('expo-file-system', () => ({
  Paths: { cache: 'file:///cache' },
  Directory: class {
    uri: string;
    exists = true;
    constructor(...parts: any[]) {
      this.uri = parts.map(part => part.uri || part).join('/');
    }
    create() {}
  },
  File: class {
    uri: string;
    constructor(mockUri: string) {
      this.uri = mockUri;
    }
    async move(to: any) {
      if (this.uri === mockFails) throw new Error('disk full');
      mockMoved.push(this.uri);
      this.uri = `${to.uri}/${this.uri.split('/').pop()}`;
    }
  },
}));

import { filesForNearby } from '../src/lib/connectShare/outbox';

const shared = (uri: string, more = {}) => ({ uri, name: 'photo.jpg', mimeType: 'image/jpeg', size: 5, ...more });

beforeEach(() => {
  mockMoved.length = 0;
  mockFails = '';
});

it('sends the originals on Android and leaves the copies to the share', async () => {
  expect(await filesForNearby([
    shared('file:///shared/id_0_p.jpg', { original: 'content://a/1', name: 'ছবি.heic' }),
    shared('too-big:1', { original: 'content://a/2', size: 3e9 }),
  ])).toEqual([
    { uri: 'content://a/1', name: 'ছবি.heic', size: 5, mime: 'image/jpeg' },
    { uri: 'content://a/2', name: 'photo.jpg', size: 3e9, mime: 'image/jpeg' },
  ]);
  expect(mockMoved).toEqual([]);
});

it('moves the copies out of a share that has no originals, as on the iPhone', async () => {
  mockFails = 'file:///inbox/b.jpg';
  const files = await filesForNearby([
    shared('file:///inbox/a.jpg'), shared('file:///inbox/b.jpg'), shared('too-big:2'), shared('x', { original: 'content://a/9' }),
  ]);
  expect(files.map(file => file.uri)).toEqual([
    expect.stringMatching(/^file:\/\/\/cache\/connect-share-out\/\d+\/a\.jpg$/),
    'file:///inbox/b.jpg',
    'content://a/9',
  ]);
  expect(mockMoved).toEqual(['file:///inbox/a.jpg']);
});
