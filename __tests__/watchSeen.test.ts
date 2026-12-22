// Watch time on the Videos screen: how it is counted and how it is sent.
const mockPost = jest.fn(async (_url: string, _body: any): Promise<any> => ({ status: 200 }));
jest.mock('../src/lib/api', () => ({
  __esModule: true,
  default: { post: (url: string, body: any) => mockPost(url, body) },
}));

import { createPlayMeter, flushWatchViews, reportWatchView, resetWatchViews } from '../src/utils/watchSeen';

// The player reports twice a second while it plays.
const play = (meter: ReturnType<typeof createPlayMeter>, from: number, seconds: number, length = 20000) => {
  for (let at = from; at <= from + seconds * 1000; at += 500) {
    meter.tick({ isPlaying: true, positionMillis: at, durationMillis: length });
  }
};

describe('how much of a video was played', () => {
  it('counts the time that really played, against the length of the video', () => {
    const meter = createPlayMeter();
    play(meter, 0, 10);
    expect(meter.take()).toEqual({ seconds: 10, percent: 50 });
  });

  it('a looping video keeps counting when it starts again', () => {
    const meter = createPlayMeter();
    play(meter, 0, 20);
    play(meter, 0, 5);
    const view = meter.take();
    expect(view?.seconds).toBe(25);
    expect(view?.percent).toBe(100);
  });

  it('a jump along the bar is not watching, and a paused video counts nothing', () => {
    const meter = createPlayMeter();
    play(meter, 0, 2);
    play(meter, 15000, 2);
    expect(meter.take()?.seconds).toBe(4);

    const paused = createPlayMeter();
    for (let at = 0; at < 5000; at += 500) paused.tick({ isPlaying: false, positionMillis: at, durationMillis: 20000 });
    expect(paused.take()).toBeNull();
  });

  it('reports nothing twice, and nothing for a video that never started', () => {
    const meter = createPlayMeter();
    expect(meter.take()).toBeNull();
    meter.tick(null);
    meter.tick({ isPlaying: true, positionMillis: 0, durationMillis: 0 });
    expect(meter.take()).toBeNull();
    play(meter, 0, 3);
    expect(meter.take()?.seconds).toBe(3);
    expect(meter.take()).toBeNull();
    play(meter, 3000, 2);
    expect(meter.take()?.seconds).toBe(5);
  });
});

describe('sending watch time', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.clearAllMocks();
    resetWatchViews();
  });
  afterEach(() => jest.useRealTimers());

  it('waits and sends several videos in one request, the best numbers of each', () => {
    reportWatchView({ watchId: 'a', seconds: 3.4, percent: 10 });
    reportWatchView({ watchId: 'b', seconds: 20, percent: 80.2 });
    reportWatchView({ watchId: 'a', seconds: 9, percent: 30 });
    expect(mockPost).not.toHaveBeenCalled();

    jest.advanceTimersByTime(8000);
    expect(mockPost).toHaveBeenCalledTimes(1);
    expect(mockPost).toHaveBeenCalledWith('/feed/watch-seen', {
      views: [
        { watchId: 'a', seconds: 9, percent: 30 },
        { watchId: 'b', seconds: 20, percent: 80 },
      ],
    });
    jest.advanceTimersByTime(20000);
    expect(mockPost).toHaveBeenCalledTimes(1);
  });

  it('sends at once when five videos are waiting', () => {
    ['a', 'b', 'c', 'd'].forEach(watchId => reportWatchView({ watchId, seconds: 5, percent: 50 }));
    expect(mockPost).not.toHaveBeenCalled();
    reportWatchView({ watchId: 'e', seconds: 5, percent: 50 });
    expect(mockPost).toHaveBeenCalledTimes(1);
    expect(mockPost.mock.calls[0][1].views).toHaveLength(5);
  });

  it('ignores a video that never played, and a failed request breaks nothing', async () => {
    reportWatchView({ watchId: 'a', seconds: 0.2, percent: 1 });
    await flushWatchViews();
    expect(mockPost).not.toHaveBeenCalled();

    mockPost.mockRejectedValueOnce(new Error('offline'));
    reportWatchView({ watchId: 'a', seconds: 12, percent: 100 });
    await expect(flushWatchViews()).resolves.toBeUndefined();
  });
});
