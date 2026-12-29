// Background Facebook job: phone-only downloads go straight to Facebook's CDN;
// Watch posts (and CDN failures) go through the Connect server job.
const mockApi = { get: jest.fn(), post: jest.fn() };
const mockSave = jest.fn();

jest.mock('../src/lib/api', () => ({
  __esModule: true,
  default: { get: (...a: any[]) => mockApi.get(...a), post: (...a: any[]) => mockApi.post(...a) },
}));
jest.mock('../src/lib/downloads', () => ({ askToNotify: async () => {}, downloadVideoAndSave: (...a: any[]) => mockSave(...a) }));
const mockPage = jest.fn();
jest.mock('../src/lib/facebookPage', () => ({ readFacebookPage: (...a: any[]) => mockPage(...a) }));
jest.mock('expo-notifications', () => ({
  requestPermissionsAsync: jest.fn(async () => ({})),
  scheduleNotificationAsync: jest.fn(async () => ''),
  setNotificationChannelAsync: jest.fn(async () => null),
  AndroidImportance: { LOW: 2 },
}));
jest.mock('../src/lib/config', () => ({ __esModule: true, default: { SOCKET_BASE_URL: 'http://srv' } }));

import {
  BackgroundDownloadJob,
  startBackgroundFacebookDownload,
  subscribeBackgroundDownloads,
} from '../src/lib/ytDownloadManager';

const DIRECT = 'https://video.fdac.fna.fbcdn.net/o1/v/t2/AQN_hd.mp4?oe=1';
const PAGE = 'https://m.facebook.com/reel/1234567890123/';

function finished(id: string): Promise<BackgroundDownloadJob> {
  return new Promise(resolve => {
    const off = subscribeBackgroundDownloads(list => {
      const job = list.find(j => j.id === id);
      if (job && job.status !== 'running' && job.status !== 'waiting') {
        setTimeout(() => off(), 0);
        resolve(job);
      }
    });
  });
}

beforeEach(() => {
  jest.clearAllMocks();
  mockSave.mockResolvedValue('file:///downloads/x.mp4');
  mockPage.mockResolvedValue(null);
});

const FOUND = 'https://video.fdac.fna.fbcdn.net/o1/v/t2/found.mp4?oe=2';

it('finds the file itself when the page played the video as a stream', async () => {
  mockPage.mockResolvedValue({ videoUrl: FOUND });
  const job = startBackgroundFacebookDownload({
    pageUrl: PAGE, videoUrl: '', videoId: '', caption: '', title: 'a', saveToDevice: true, postAsWatch: false,
  });
  expect((await finished(job.id)).status).toBe('completed');
  expect(mockPage).toHaveBeenCalledWith(PAGE, '1234567890123');
  expect(mockSave).toHaveBeenCalledWith(FOUND, 'facebook-a', expect.anything());
  expect(mockApi.post).not.toHaveBeenCalled();
});

it('gives the server the file it found for a Watch post', async () => {
  mockPage.mockResolvedValue({ videoUrl: FOUND });
  mockApi.post.mockResolvedValue({ data: { status: 'accepted', progress_id: 'w1' } });
  mockApi.get.mockResolvedValue({ data: { status: 'completed', pct: 100, file_url: 'https://drive/w.mp4', watch_posted: true } });
  const job = startBackgroundFacebookDownload({
    pageUrl: PAGE, videoUrl: 'blob:https://m.facebook.com/1', videoId: 'w', caption: 'c', title: 'c', saveToDevice: false, postAsWatch: true,
  });
  expect((await finished(job.id)).watchPosted).toBe(true);
  expect(mockApi.post.mock.calls[0][1]).toEqual({ url: PAGE, videoUrl: FOUND, caption: 'c', postAsWatch: true });
});

it('still saves the video on the phone when posting to Watch fails', async () => {
  mockApi.post.mockResolvedValue({ data: { status: 'accepted', progress_id: 'w2' } });
  mockApi.get.mockResolvedValue({ data: { status: 'failed', error: 'Could not download this Facebook video.' } });
  const job = startBackgroundFacebookDownload({
    pageUrl: PAGE, videoUrl: DIRECT, videoId: 'w2', caption: 'c', title: 'c', saveToDevice: true, postAsWatch: true,
  });
  const done = await finished(job.id);
  expect(done).toMatchObject({ status: 'failed', savedToDevice: true, error: expect.stringMatching(/^Saved to your phone, but/) });
  expect(mockSave).toHaveBeenCalledWith(DIRECT, 'facebook-c', expect.anything());
});

it('looks for a new link when the first one no longer works', async () => {
  mockSave.mockRejectedValueOnce(new Error('Download failed with status 403'));
  mockPage.mockResolvedValue({ videoUrl: FOUND });
  const job = startBackgroundFacebookDownload({
    pageUrl: PAGE, videoUrl: DIRECT, videoId: 'n', caption: '', title: 'n', saveToDevice: true, postAsWatch: false,
  });
  expect((await finished(job.id)).status).toBe('completed');
  expect(mockSave).toHaveBeenLastCalledWith(FOUND, 'facebook-n', expect.anything());
  expect(mockApi.post).not.toHaveBeenCalled();
});

it('phone only with a direct link downloads from the CDN without the server', async () => {
  const job = startBackgroundFacebookDownload({
    pageUrl: PAGE, videoUrl: DIRECT, videoId: '1', caption: 'c', title: 'c', saveToDevice: true, postAsWatch: false,
  });
  const done = await finished(job.id);
  expect(done.status).toBe('completed');
  expect(done.savedToDevice).toBe(true);
  expect(mockSave).toHaveBeenCalledWith(DIRECT, 'facebook-c', expect.objectContaining({ extension: 'mp4' }));
  expect(mockApi.post).not.toHaveBeenCalled();
});

it('posting to Watch sends the edited caption to the server, then saves the file', async () => {
  mockApi.post.mockResolvedValue({ data: { status: 'accepted', progress_id: 'p1' } });
  mockApi.get
    .mockResolvedValueOnce({ data: { status: 'running', stage: 'downloading', pct: 40 } })
    .mockResolvedValueOnce({ data: { status: 'completed', pct: 100, file_url: 'https://drive/f.mp4', watch_posted: true } });
  const job = startBackgroundFacebookDownload({
    pageUrl: PAGE, videoUrl: DIRECT, videoId: '2', caption: 'Edited caption', title: 'Edited caption',
    saveToDevice: true, postAsWatch: true,
  });
  const done = await finished(job.id);
  expect(done.status).toBe('completed');
  expect(done.watchPosted).toBe(true);
  expect(mockApi.post).toHaveBeenCalledWith(
    '/fb-download/start',
    { url: PAGE, videoUrl: DIRECT, caption: 'Edited caption', postAsWatch: true },
    expect.anything(),
  );
  expect(mockApi.get).toHaveBeenCalledWith('/fb-download/progress/p1', expect.anything());
  expect(mockSave).toHaveBeenCalledWith('https://drive/f.mp4', 'facebook-Edited caption', expect.anything());
}, 15000);

it('falls back to the server when the CDN link fails', async () => {
  mockSave.mockRejectedValueOnce(new Error('Download failed with status 403'));
  mockApi.post.mockResolvedValue({ data: { status: 'accepted', progress_id: 'p2' } });
  mockApi.get.mockResolvedValue({ data: { status: 'completed', pct: 100, file_url: 'https://drive/g.mp4' } });
  const job = startBackgroundFacebookDownload({
    pageUrl: PAGE, videoUrl: DIRECT, videoId: '3', caption: '', title: 'Facebook video', saveToDevice: true, postAsWatch: false,
  });
  const done = await finished(job.id);
  expect(done.status).toBe('completed');
  expect(mockSave).toHaveBeenLastCalledWith('https://drive/g.mp4', expect.any(String), expect.anything());
}, 15000);

it('reports a server failure', async () => {
  mockApi.post.mockResolvedValue({ data: { status: 'accepted', progress_id: 'p3' } });
  mockApi.get.mockResolvedValue({ data: { status: 'failed', error: 'Could not download this Facebook video.' } });
  const job = startBackgroundFacebookDownload({
    pageUrl: PAGE, videoUrl: '', videoId: '4', caption: 'x', title: 'x', saveToDevice: false, postAsWatch: true,
  });
  const done = await finished(job.id);
  expect(done.status).toBe('failed');
  expect(done.error).toBe('Could not download this Facebook video.');
});

it('needs at least one of save / post', () => {
  expect(() =>
    startBackgroundFacebookDownload({
      pageUrl: PAGE, videoUrl: '', caption: '', title: '', saveToDevice: false, postAsWatch: false,
    }),
  ).toThrow(/Save to phone/);
});
