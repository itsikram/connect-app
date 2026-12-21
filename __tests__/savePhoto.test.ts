// Save in the photo viewer: the whole photo goes to the gallery under a name it understands.
const mockGallery = jest.fn(async (_uri: string) => true);
const mockDispose = jest.fn();
jest.mock('expo-file-system/legacy', () => ({
  cacheDirectory: 'file:///cache/',
  makeDirectoryAsync: jest.fn(async () => {}),
  downloadAsync: jest.fn(async () => ({ status: 200, headers: { 'Content-Type': 'image/webp; q=1' } })),
  moveAsync: jest.fn(async () => {}),
  copyAsync: jest.fn(async () => {}),
  deleteAsync: jest.fn(async () => {}),
}));
jest.mock('../src/lib/downloads', () => ({ saveToDeviceGallery: (uri: string) => mockGallery(uri) }));
jest.mock('../src/lib/privateChatFiles', () => ({
  driveChatFile: (url: string) => (url.startsWith('drive-chat:') ? ['x'] : null),
  loadDriveChatFile: async () => ({ uri: 'file:///cache/d/river', name: 'river.jpg', dispose: mockDispose }),
}));

import * as FileSystem from 'expo-file-system/legacy';
import { enqueueDownload, isDownloadWaiting } from '../src/lib/downloadQueue';
import { photoFileName, savePhoto } from '../src/lib/savePhoto';

const files = FileSystem as any;

beforeEach(() => jest.clearAllMocks());

it("keeps the photo's own name, and gives a nameless one an extension", async () => {
  expect(photoFileName('https://x.com/a/My%20cat.png?w=96')).toBe('My_cat.png');
  expect(photoFileName('https://x.com/a/..%2F..%2Fcat.png')).not.toContain('/');
  await savePhoto('https://x.com/api/media/a/abcdefghijkl');
  expect(mockGallery.mock.calls[0][0]).toMatch(/^file:\/\/\/cache\/save-photo-\d+\/connect-photo-\d+\.webp$/);
  expect(files.deleteAsync).toHaveBeenCalledTimes(1);
});

it('saves a private Drive photo through the signed-in request', async () => {
  await savePhoto('drive-chat:a:image');
  expect(files.downloadAsync).not.toHaveBeenCalled();
  expect(mockGallery.mock.calls[0][0]).toMatch(/\/river\.jpg$/);
  expect(mockDispose).toHaveBeenCalled();
});

it('fails loudly when the download or the gallery says no, and leaves nothing behind', async () => {
  files.downloadAsync.mockResolvedValueOnce({ status: 404, headers: {} });
  await expect(savePhoto('https://x.com/cat.png')).rejects.toThrow('404');
  expect(mockGallery).not.toHaveBeenCalled();
  mockGallery.mockResolvedValueOnce(false);
  await expect(savePhoto('https://x.com/cat.png')).rejects.toThrow();
  expect(files.deleteAsync).toHaveBeenCalledTimes(2);
});

it('waits for its turn behind a download that is running', async () => {
  let finish = () => {};
  const video = enqueueDownload('video', 'Video', () => new Promise<void>(resolve => (finish = resolve)));
  const photo = savePhoto('https://x.com/cat.png');
  await Promise.resolve();
  expect(isDownloadWaiting('https://x.com/cat.png')).toBe(true);
  expect(files.downloadAsync).not.toHaveBeenCalled();
  finish();
  await Promise.all([video, photo]);
  expect(mockGallery).toHaveBeenCalledTimes(1);
});
