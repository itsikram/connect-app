/** Saving must never move a file between folders: Android asks the user each time. */
jest.mock('expo-notifications', () => ({}));
jest.mock('expo-file-system/legacy', () => ({ documentDirectory: 'file:///docs/' }));
jest.mock('@react-native-async-storage/async-storage', () => ({ __esModule: true, default: {} }));
jest.mock('../src/lib/mediaThumbnails', () => ({}));

import { createInAlbum } from '../src/lib/downloads';

const FILE = 'file:///docs/downloads/a.mp4';
const libraryWith = (album: any) => ({
  getAlbumAsync: jest.fn(async () => album),
  createAssetAsync: jest.fn(async () => ({})),
  createAlbumAsync: jest.fn(async () => ({})),
  addAssetsToAlbumAsync: jest.fn(),
});

it('creates the file in the album when there is one', async () => {
  const library = libraryWith({ id: 'album' });
  await createInAlbum(FILE, library);
  expect(library.createAssetAsync).toHaveBeenCalledWith(FILE, { id: 'album' });
  expect(library.addAssetsToAlbumAsync).not.toHaveBeenCalled();
});

it('makes the album from the file the first time', async () => {
  const library = libraryWith(null);
  await createInAlbum(FILE, library);
  expect(library.createAlbumAsync).toHaveBeenCalledWith('Connect', undefined, false, FILE);
  expect(library.createAssetAsync).not.toHaveBeenCalled();
});
