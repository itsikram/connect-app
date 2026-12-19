/** Saving must never move a file between folders: Android asks the user each time. */
const mockLibrary = {
  getPermissionsAsync: jest.fn(async () => ({ status: 'granted' })),
  requestPermissionsAsync: jest.fn(async () => ({ status: 'granted' })),
  getAlbumAsync: jest.fn(),
  createAssetAsync: jest.fn(async () => ({ id: '1' })),
  createAlbumAsync: jest.fn(async () => ({ id: 'a' })),
  addAssetsToAlbumAsync: jest.fn(),
  saveToLibraryAsync: jest.fn(),
};
jest.mock('expo-media-mockLibrary/legacy', () => mockLibrary, { virtual: true });
jest.mock('expo-notifications', () => ({}));
jest.mock('expo-file-system/legacy', () => ({ documentDirectory: 'file:///docs/' }));
jest.mock('@react-native-async-storage/async-storage', () => ({ __esModule: true, default: {} }));
jest.mock('../src/lib/mediaThumbnails', () => ({}));

import { saveToDeviceGallery } from '../src/lib/downloads';

const FILE = 'file:///docs/downloads/a.mp4';
beforeEach(() => {
  jest.clearAllMocks();
  jest.spyOn(console, 'warn').mockImplementation(() => {});
});

it('creates the file in the album when there is one', async () => {
  mockLibrary.getAlbumAsync.mockResolvedValue({ id: 'album' });
  expect(await saveToDeviceGallery(FILE)).toBe(true);
  expect(mockLibrary.createAssetAsync.mock.calls).toEqual([[FILE, { id: 'album' }]]);
  expect(mockLibrary.addAssetsToAlbumAsync).not.toHaveBeenCalled();
});

it('makes the album from the file the first time', async () => {
  mockLibrary.getAlbumAsync.mockResolvedValue(null);
  expect(await saveToDeviceGallery(FILE)).toBe(true);
  expect(mockLibrary.createAlbumAsync).toHaveBeenCalledWith('Connect', undefined, false, FILE);
  expect(mockLibrary.createAssetAsync).not.toHaveBeenCalled();
});

it('saves outside the album when the album refuses the file', async () => {
  mockLibrary.getAlbumAsync.mockResolvedValue({ id: 'album' });
  mockLibrary.createAssetAsync.mockRejectedValueOnce(new Error('not allowed here'));
  expect(await saveToDeviceGallery(FILE)).toBe(true);
  expect(mockLibrary.createAssetAsync).toHaveBeenLastCalledWith(FILE);
});
