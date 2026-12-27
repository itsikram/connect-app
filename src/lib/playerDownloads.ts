/**
 * Saves the songs picked in the media player on the phone, so they play
 * without a connection.
 *
 * A download lives in memory only, so one that was cut off (the app was
 * closed, the phone restarted) would leave its entry in Up next for ever as a
 * page nothing can play. They are written down here and started again the
 * next time the player opens.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { saveWatchVideoFromUrl } from './saveWatchVideo';
import {
  BackgroundDownloadJob,
  dismissBackgroundDownload,
  getBackgroundDownloadJobs,
  startBackgroundYoutubeDownload,
  waitForBackgroundDownload,
} from './ytDownloadManager';

// Per account, like Up next itself (accountData.ts).
const KEY = 'videoPlayerPendingDownloads';
const MAX_TRIES = 3;
const MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

export type PendingPlayerDownload = {
  /** Address of its entry in Up next (videoPlayerLibrary.ts youtubeEntry). */
  url: string;
  title: string;
  quality: number;
  audioOnly: boolean;
  postAsWatch: boolean;
  /** Set for a video that is on Watch already: its file only has to be saved. */
  watchId?: string;
  thumbnail?: string;
  /** How many times it was started. */
  tries: number;
  askedAt: number;
};

export type PlayerDownloadRequest = Omit<PendingPlayerDownload, 'tries' | 'askedAt'>;

type Stored = Record<string, PendingPlayerDownload>;

// One change at a time: several songs can be asked for in one go.
let change: Promise<unknown> = Promise.resolve();
// Started again once per run of the app: one that fails twice in a row waits
// for the user (or for the next time the app opens).
const resumed = new Set<string>();

async function read(): Promise<Stored> {
  try {
    const parsed = JSON.parse((await AsyncStorage.getItem(KEY)) || '{}');
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

function update(edit: (all: Stored) => boolean): Promise<void> {
  const next = change.then(async () => {
    const all = await read();
    if (!edit(all)) return;
    if (Object.keys(all).length) await AsyncStorage.setItem(KEY, JSON.stringify(all));
    else await AsyncStorage.removeItem(KEY);
  });
  change = next.catch(() => {});
  return change as Promise<void>;
}

/** The user asked for this song (again): its download counts from the start. */
export function rememberPlayerDownload(download: PlayerDownloadRequest): Promise<void> {
  resumed.add(download.url);
  return update((all) => {
    all[download.url] = { ...download, tries: 1, askedAt: Date.now() };
    return true;
  });
}

/** It is on the phone, was cancelled, or left Up next. */
export function forgetPlayerDownloads(urls: string[]): Promise<void> {
  if (!urls.length) return Promise.resolve();
  return update((all) => {
    const there = urls.filter((url) => all[url]);
    there.forEach((url) => delete all[url]);
    return there.length > 0;
  });
}

/** How this song was asked for, while it is not on the phone yet. */
export async function pendingPlayerDownload(url: string): Promise<PendingPlayerDownload | null> {
  await change;
  return (await read())[url] || null;
}

/**
 * The downloads to start again now: asked for, still in Up next (`wanted`),
 * and not tried too often. Each one is handed out once per run of the app.
 */
export async function takeDownloadsToResume(wanted: string[]): Promise<PendingPlayerDownload[]> {
  const out: PendingPlayerDownload[] = [];
  await update((all) => {
    let changed = false;
    const now = Date.now();
    Object.keys(all).forEach((url) => {
      // Asked for (or started again) since the app opened: leave it alone.
      if (resumed.has(url)) return;
      const entry = all[url];
      const stale =
        !entry ||
        !wanted.includes(url) ||
        entry.tries >= MAX_TRIES ||
        now - (Number(entry.askedAt) || 0) > MAX_AGE_MS;
      if (stale) {
        delete all[url];
        changed = true;
        return;
      }
      resumed.add(url);
      entry.tries = (Number(entry.tries) || 0) + 1;
      changed = true;
      out.push({ ...entry });
    });
    return changed;
  });
  return out;
}

/** Its download is over: nothing to start again, unless it failed. */
export function followPlayerDownload(url: string, jobId: string) {
  waitForBackgroundDownload(jobId)
    .then((job) => {
      if (job?.status === 'completed' || job?.status === 'cancelled') return forgetPlayerDownloads([url]);
      return undefined;
    })
    .catch(() => {});
}

/**
 * Downloads a YouTube entry of Up next to the phone. Throws when it is in the
 * downloads queue already. `again`: started by the app, not by the user.
 */
export function downloadYoutubeEntry(
  request: PlayerDownloadRequest,
  again = false,
): BackgroundDownloadJob {
  const { url, title, quality, audioOnly, postAsWatch } = request;
  const job = startBackgroundYoutubeDownload({
    url: url.split('#')[0],
    title,
    quality,
    audioOnly,
    postAsWatch,
    saveToDevice: true,
  });
  // The one that failed before is answered by this one.
  getBackgroundDownloadJobs()
    .filter(
      (old) =>
        old.status === 'failed' &&
        old.source !== 'facebook' &&
        old.videoId === job.videoId &&
        old.audioOnly === job.audioOnly,
    )
    .forEach((old) => dismissBackgroundDownload(old.id));
  if (!again) rememberPlayerDownload(request);
  followPlayerDownload(url, job.id);
  return job;
}

/** Saves a video that is on Watch, which streams until its file is here. */
export function keepWatchOnPhone(
  watch: { watchId: string; url: string; title: string; thumbnail?: string },
  again = false,
) {
  const { watchId, url, title, thumbnail } = watch;
  if (!watchId || !/^https?:/i.test(url)) return;
  if (!again) {
    rememberPlayerDownload({
      url,
      title,
      watchId,
      thumbnail,
      quality: 0,
      audioOnly: false,
      postAsWatch: false,
    });
  }
  saveWatchVideoFromUrl({ _id: watchId, videoUrl: url, caption: title, thumbnail })
    .then((result) => {
      if (result.ok || result.reason === 'cancelled') return forgetPlayerDownloads([url]);
      return undefined;
    })
    .catch((error) => console.warn('Could not save the video on the phone:', error?.message));
}

/** For tests. */
export function resetPlayerDownloadsForTests() {
  resumed.clear();
  change = Promise.resolve();
}
