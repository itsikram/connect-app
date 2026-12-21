/** The download button on a photo in a chat. */
const mockFiles = {
  cacheDirectory: 'file:///cache/',
  documentDirectory: 'file:///docs/',
  downloadAsync: jest.fn(async (_url: string, file: string) => ({ uri: file, status: 200 })),
  deleteAsync: jest.fn(async () => {}),
};
const mockSave = jest.fn(async (_file: string) => true);
jest.mock('expo-file-system/legacy', () => mockFiles);
jest.mock('../src/lib/downloads', () => ({ saveToDeviceGallery: mockSave }));

const { savePhoto } = require('../src/lib/savePhoto');

beforeEach(() => jest.clearAllMocks());

it('puts the photo in the gallery and clears its own copy', async () => {
  await savePhoto('https://x.test/api/media/drive1/a.PNG?w=800');
  const file = mockFiles.downloadAsync.mock.calls[0][1];
  expect(file).toMatch(/^file:\/\/\/cache\/connect-photo-\d+\.png$/);
  expect(mockSave).toHaveBeenCalledWith(file);
  expect(mockFiles.deleteAsync).toHaveBeenCalledWith(file, { idempotent: true });
});

it('says why it did not work, and still clears its copy', async () => {
  mockFiles.downloadAsync.mockResolvedValueOnce({ uri: '', status: 404 });
  await expect(savePhoto('https://x.test/photo')).rejects.toThrow('could not be downloaded');
  expect(mockSave).not.toHaveBeenCalled();
  mockSave.mockResolvedValueOnce(false);
  await expect(savePhoto('https://x.test/photo')).rejects.toThrow('may save photos');
  expect(mockFiles.deleteAsync).toHaveBeenCalledTimes(2);
});
