// Tells the server how much of each video was played, so the Videos screen
// can show a played video lower next time and learn what the person likes to
// watch (POST /feed/watch-seen). The website does the same in
// web/src/utils/watchSeen.js.
//
// Reports are gathered and sent a few at a time: one request for several
// videos, never one per swipe.
import api from '../lib/api';

const SEND_AFTER_MS = 8000;
const SEND_AT = 5;
const MAX_KEPT = 50;
/** Less than this was played: nothing worth telling. */
const MIN_SECONDS = 0.5;
/** The player reports twice a second; a longer step is a seek or a stall. */
const MAX_STEP_MS = 2500;

export type WatchView = { watchId: string; seconds: number; percent: number };
type PlayStatus = { isPlaying?: boolean; positionMillis?: number; durationMillis?: number } | null | undefined;

const waiting = new Map<string, WatchView>();
let timer: ReturnType<typeof setTimeout> | null = null;

const clearTimer = () => {
  if (timer) clearTimeout(timer);
  timer = null;
};

/** Sends what is waiting now. Never throws: watch time is not worth an error. */
export const flushWatchViews = (): Promise<void> => {
  clearTimer();
  if (!waiting.size) return Promise.resolve();
  const views = [...waiting.values()];
  waiting.clear();
  return api
    .post('/feed/watch-seen', { views })
    .then(() => undefined)
    .catch(() => undefined);
};

/** Adds one video's numbers; the best of several reports for a video is kept. */
export const reportWatchView = ({ watchId, seconds, percent }: WatchView) => {
  if (!watchId || !(seconds >= MIN_SECONDS)) return;
  const before = waiting.get(watchId);
  waiting.set(watchId, {
    watchId,
    seconds: Math.round(Math.max(before?.seconds || 0, seconds)),
    percent: Math.round(Math.max(before?.percent || 0, Math.min(100, percent || 0))),
  });
  if (waiting.size >= SEND_AT || waiting.size > MAX_KEPT) {
    void flushWatchViews();
  } else if (!timer) {
    timer = setTimeout(() => void flushWatchViews(), SEND_AFTER_MS);
  }
};

/**
 * Counts the time a video really played, from the player's status updates.
 * Videos on the Videos screen loop, so "how far" is the time played against
 * the video's length, not the position: a second time round still counts.
 */
export const createPlayMeter = () => {
  let playedMs = 0;
  let last: number | null = null;
  let lengthMs = 0;
  let toldMs = 0;
  return {
    tick(status: PlayStatus) {
      if (!status) return;
      const at = Number(status.positionMillis) || 0;
      if (last !== null && status.isPlaying) {
        const step = at - last;
        if (step > 0 && step < MAX_STEP_MS) playedMs += step;
      }
      last = at;
      const length = Number(status.durationMillis);
      if (length > 0 && Number.isFinite(length)) lengthMs = length;
    },
    /** The view to report, or null when nothing new was played since the last one. */
    take(): { seconds: number; percent: number } | null {
      const seconds = playedMs / 1000;
      if (seconds < MIN_SECONDS || (playedMs - toldMs) / 1000 < MIN_SECONDS) return null;
      toldMs = playedMs;
      return { seconds, percent: lengthMs > 0 ? Math.min(100, (playedMs / lengthMs) * 100) : 0 };
    },
  };
};

/** For tests: forget what is waiting. */
export const resetWatchViews = () => {
  clearTimer();
  waiting.clear();
};
