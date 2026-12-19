import { Platform } from 'react-native';
import * as Notifications from 'expo-notifications';
import { DOWNLOAD_CANCELLED, cancelWaitingDownload, enqueueDownload, reportDownloadProgress } from './downloadQueue';
import { askToNotify, downloadVideoAndSave } from './downloads';
import {
  isFacebookMediaUrl,
  pollFacebookDownloadProgress,
  startFacebookDownloadJob,
} from './fbDownload';
import {
  extractYouTubeVideoId,
  getStageLabel,
  pollYoutubeDownloadProgress,
  startYoutubeDownloadJob,
} from './ytDownload';

/** waiting: other downloads are before it (downloadQueue.ts). */
export type BackgroundDownloadStatus = 'waiting' | 'running' | 'completed' | 'failed' | 'cancelled';

export type BackgroundDownloadJob = {
  id: string;
  videoId: string;
  url: string;
  title: string;
  audioOnly: boolean;
  quality: number;
  postAsWatch: boolean;
  stage: string;
  progress: number;
  status: BackgroundDownloadStatus;
  error?: string;
  watchPosted?: boolean;
  /** Where the video comes from; YouTube when unset. */
  source?: 'youtube' | 'facebook';
  /** Saved to the phone's gallery when the job finishes. */
  savedToDevice?: boolean;
  /** Set when the job is done: where the server keeps the video, and its Watch. */
  fileUrl?: string;
  watchId?: string;
};

export type StartBackgroundDownloadOptions = {
  url: string;
  title?: string;
  quality?: number;
  audioOnly?: boolean;
  postAsWatch?: boolean;
  /** Off: the server only fetches it and posts it to Watch. On by default. */
  saveToDevice?: boolean;
};

type Listener = (jobs: BackgroundDownloadJob[]) => void;

const jobs = new Map<string, BackgroundDownloadJob>();
const cancelledIds = new Set<string>();
const listeners = new Set<Listener>();
const lastNotifyAt = new Map<string, number>();

const DOWNLOADS_CHANNEL = 'downloads';
let channelReady = false;

const STATUS_ORDER: BackgroundDownloadStatus[] = ['running', 'waiting', 'failed', 'completed', 'cancelled'];

// The running one first, then the waiting ones in the order they will run.
// (A Map keeps the order in which jobs were added, and so does sort.)
function snapshot(): BackgroundDownloadJob[] {
  return Array.from(jobs.values()).sort(
    (a, b) => STATUS_ORDER.indexOf(a.status) - STATUS_ORDER.indexOf(b.status),
  );
}

export const isBackgroundDownloadActive = (job?: BackgroundDownloadJob | null) =>
  job?.status === 'waiting' || job?.status === 'running';

/** Runs the job when it is its turn. One cancelled before that just goes away. */
function queueJob(job: BackgroundDownloadJob, run: (job: BackgroundDownloadJob) => Promise<void>) {
  jobs.set(job.id, job);
  // Asked now: when its turn comes the app may be off the screen.
  askToNotify();
  enqueueDownload(job.id, job.title, () => {
    patchJob(job.id, { status: 'running', stage: 'starting', progress: 2 });
    return run(jobs.get(job.id) || job);
  }).catch(() => {
    patchJob(job.id, { status: 'cancelled', stage: 'failed', error: DOWNLOAD_CANCELLED });
    forget(job.id);
  });
  emit();
  return jobs.get(job.id) || job;
}

function forget(id: string) {
  jobs.delete(id);
  lastNotifyAt.delete(id);
  cancelledIds.delete(id);
  emit();
}

function emit() {
  const list = snapshot();
  listeners.forEach((listener) => {
    try {
      listener(list);
    } catch (error) {
      console.warn('Download job listener error:', error);
    }
  });
}

function patchJob(id: string, patch: Partial<BackgroundDownloadJob>) {
  const current = jobs.get(id);
  if (!current) return;
  jobs.set(id, { ...current, ...patch });
  emit();
}

async function ensureDownloadChannel() {
  if (channelReady || Platform.OS !== 'android') return;
  try {
    await Notifications.setNotificationChannelAsync(DOWNLOADS_CHANNEL, {
      name: 'Downloads',
      importance: Notifications.AndroidImportance.LOW,
      vibrationPattern: [100, 250],
      sound: undefined,
    });
    channelReady = true;
  } catch (_) {}
}

async function updateJobNotification(job: BackgroundDownloadJob, force = false) {
  if (
    job.status === 'running' &&
    reportDownloadProgress(job.title, job.progress, getStageLabel(job.stage), force)
  ) {
    return;
  }
  const now = Date.now();
  const last = lastNotifyAt.get(job.id) || 0;
  if (!force && now - last < 1500) return;
  lastNotifyAt.set(job.id, now);

  try {
    await ensureDownloadChannel();
    const content: Notifications.NotificationContentInput = {
      title:
        job.status === 'completed'
          ? 'Download complete'
          : job.status === 'failed'
            ? 'Download failed'
            : job.status === 'cancelled'
              ? 'Download cancelled'
              : `Downloading ${Math.round(job.progress)}%`,
      body:
        job.status === 'failed'
          ? job.error || job.title
          : `${job.title} — ${getStageLabel(job.stage)}`,
      sound: job.status === 'completed' || job.status === 'failed',
    };
    await Notifications.scheduleNotificationAsync({
      content,
      trigger: null,
      identifier: job.id,
    });
  } catch (_) {}
}

/** The download server sometimes fails within seconds and works on the next try. */
const isPassingServerFailure = (error: any) =>
  !!error?.isJobFailure && /background job failed|try again in a moment/i.test(error?.message || '');
const SERVER_RETRY_DELAY_MS = 3000;

async function runJob(job: BackgroundDownloadJob, saveToDevice: boolean, retry = true): Promise<void> {
  const isCancelled = () => cancelledIds.has(job.id);

  try {
    await updateJobNotification(job, true);

    const json = await startYoutubeDownloadJob({
      url: job.url,
      height: job.quality,
      postAsWatch: job.audioOnly ? false : job.postAsWatch,
      audioOnly: job.audioOnly,
    });

    if (isCancelled()) throw new Error(DOWNLOAD_CANCELLED);

    const startedTitle = json?.title || json?.download_title || job.title;
    patchJob(job.id, {
      title: startedTitle,
      progress: Math.max(job.progress, json?.progress_id ? 5 : job.progress),
      stage: json?.progress_id ? 'preparing' : job.stage,
    });

    let fileUrl = json?.file_url;
    let finalTitle = startedTitle;
    let watchPosted = json?.watch_posted;
    let watchId = json?.watch_id;

    if (json?.status === 'accepted' && json.progress_id) {
      const completed = await pollYoutubeDownloadProgress({
        progressId: json.progress_id,
        shouldCancel: isCancelled,
        onUpdate: (data) => {
          const next: Partial<BackgroundDownloadJob> = {
            progress: Math.max(jobs.get(job.id)?.progress || 0, Math.round(Number(data.pct) || 0)),
            stage: data.stage || 'downloading',
            title: data.title || jobs.get(job.id)?.title || job.title,
          };
          patchJob(job.id, next);
          const latest = jobs.get(job.id);
          if (latest) updateJobNotification(latest);
        },
      });
      fileUrl = completed.file_url;
      finalTitle = completed.title || finalTitle;
      watchPosted = completed.watch_posted;
      watchId = completed.watch_id;
    } else if (!(json?.status === 'completed' && json.file_url)) {
      throw new Error(json?.error || json?.message || 'Unexpected response from download server');
    }

    if (isCancelled()) throw new Error(DOWNLOAD_CANCELLED);
    if (!fileUrl) throw new Error('Download finished but no file URL was returned');

    if (saveToDevice) {
      patchJob(job.id, {
        title: finalTitle,
        stage: 'saving',
        progress: Math.max(jobs.get(job.id)?.progress || 0, 5),
      });
      const saving = jobs.get(job.id);
      if (saving) await updateJobNotification(saving, true);

      await downloadVideoAndSave(fileUrl, finalTitle, {
        extension: job.audioOnly ? 'mp3' : 'mp4',
        thumbnail: `https://i.ytimg.com/vi/${job.videoId}/hqdefault.jpg`,
        silent: true,
        isCancelled,
        onProgress: (pct) => {
          patchJob(job.id, { stage: 'saving', progress: pct });
          const latest = jobs.get(job.id);
          if (latest) updateJobNotification(latest);
        },
      });
    }

    patchJob(job.id, {
      status: 'completed',
      stage: 'completed',
      progress: 100,
      title: finalTitle,
      // A video that was in Watch already comes back with its id only.
      watchPosted: !!watchPosted || (job.postAsWatch && !!watchId),
      fileUrl,
      watchId,
    });
    const done = jobs.get(job.id);
    if (done) await updateJobNotification(done, true);

    setTimeout(() => forget(job.id), 8000);
  } catch (error: any) {
    if (isCancelled() || error?.message === DOWNLOAD_CANCELLED) {
      patchJob(job.id, { status: 'cancelled', stage: 'failed', error: DOWNLOAD_CANCELLED });
      const cancelled = jobs.get(job.id);
      if (cancelled) await updateJobNotification(cancelled, true);
      forget(job.id);
      return;
    }

    if (retry && isPassingServerFailure(error)) {
      patchJob(job.id, { stage: 'preparing' });
      await new Promise(resolve => setTimeout(resolve, SERVER_RETRY_DELAY_MS));
      return runJob(job, saveToDevice, false);
    }

    const status = error?.response?.status;
    const errMsg =
      status === 401
        ? 'Please log in to download videos'
        : error?.response?.data?.error ||
          error?.response?.data?.message ||
          error?.message ||
          'Failed to download video';
    console.error('Background YouTube download error:', error);
    patchJob(job.id, { status: 'failed', stage: 'failed', error: errMsg });
    const failed = jobs.get(job.id);
    if (failed) await updateJobNotification(failed, true);
  }
}

export function getBackgroundDownloadJobs(): BackgroundDownloadJob[] {
  return snapshot();
}

export function getActiveBackgroundDownloads(): BackgroundDownloadJob[] {
  return snapshot().filter(isBackgroundDownloadActive);
}

export function subscribeBackgroundDownloads(listener: Listener): () => void {
  listeners.add(listener);
  listener(snapshot());
  return () => listeners.delete(listener);
}

/** The job once it is completed, failed or cancelled. */
export function waitForBackgroundDownload(id: string): Promise<BackgroundDownloadJob | null> {
  return new Promise((resolve) => {
    let last = jobs.get(id) || null;
    const check = () => {
      const job = jobs.get(id);
      if (job) last = job;
      if (job && isBackgroundDownloadActive(job)) return;
      listeners.delete(check);
      resolve(last);
    };
    listeners.add(check);
    check();
  });
}

export function cancelBackgroundDownload(id: string) {
  const job = jobs.get(id);
  if (!job || !isBackgroundDownloadActive(job) || cancelWaitingDownload(id)) return;
  cancelledIds.add(id);
  patchJob(id, { stage: 'failed' });
}

export function dismissBackgroundDownload(id: string) {
  const job = jobs.get(id);
  if (!job) return;
  if (isBackgroundDownloadActive(job)) {
    cancelBackgroundDownload(id);
    return;
  }
  jobs.delete(id);
  lastNotifyAt.delete(id);
  emit();
}

export type StartFacebookDownloadOptions = {
  /** Post / reel permalink. */
  pageUrl: string;
  /** Direct fbcdn MP4 with sound, when the page exposed one. */
  videoUrl?: string;
  videoId?: string;
  /** Watch caption (what the user left in the editable field). */
  caption: string;
  /** Short label for the banner, notifications and file name. */
  title: string;
  /** The video's picture, saved with it on the phone. */
  thumbnail?: string;
  saveToDevice: boolean;
  postAsWatch: boolean;
};

type FacebookJobExtras = {
  pageUrl: string;
  videoUrl: string;
  caption: string;
  thumbnail?: string;
  saveToDevice: boolean;
};

async function runFacebookJob(job: BackgroundDownloadJob, extras: FacebookJobExtras) {
  const isCancelled = () => cancelledIds.has(job.id);
  const fileName = `facebook-${job.title}`;
  const saveOnPhone = (url: string) =>
    downloadVideoAndSave(url, fileName, {
      extension: 'mp4',
      thumbnail: extras.thumbnail,
      silent: true,
      isCancelled,
      onProgress: (pct) => {
        patchJob(job.id, { stage: 'saving', progress: pct });
        const latest = jobs.get(job.id);
        if (latest) updateJobNotification(latest);
      },
    });

  try {
    await updateJobNotification(job, true);

    let savedToDevice = false;
    let watchPosted = false;

    // Phone only + a direct link: fetch it straight from Facebook's CDN.
    if (extras.saveToDevice && !job.postAsWatch && isFacebookMediaUrl(extras.videoUrl)) {
      try {
        patchJob(job.id, { stage: 'saving', progress: 3 });
        await saveOnPhone(extras.videoUrl);
        savedToDevice = true;
      } catch (error: any) {
        if (isCancelled() || error?.message === DOWNLOAD_CANCELLED) throw error;
        console.warn('Direct Facebook download failed, using the server:', error?.message);
      }
    }

    if (!savedToDevice) {
      const started = await startFacebookDownloadJob({
        url: extras.pageUrl,
        videoUrl: extras.videoUrl || undefined,
        caption: extras.caption,
        postAsWatch: job.postAsWatch,
      });
      if (isCancelled()) throw new Error(DOWNLOAD_CANCELLED);
      if (!started?.progress_id) throw new Error(started?.error || 'The server did not start the download');
      patchJob(job.id, { stage: 'preparing', progress: 5 });

      const done = await pollFacebookDownloadProgress({
        progressId: started.progress_id,
        shouldCancel: isCancelled,
        onUpdate: (data) => {
          // Server work is the first 70% when the phone copy follows.
          const scale = extras.saveToDevice ? 0.7 : 1;
          patchJob(job.id, {
            stage: data.stage || 'downloading',
            progress: Math.max(jobs.get(job.id)?.progress || 0, Math.round((Number(data.pct) || 0) * scale)),
          });
          const latest = jobs.get(job.id);
          if (latest) updateJobNotification(latest);
        },
      });
      watchPosted = !!done.watch_posted;
      if (job.postAsWatch && !watchPosted) {
        throw new Error('Downloaded, but posting to Watch failed. Try again.');
      }
      if (extras.saveToDevice) {
        if (!done.file_url) throw new Error('Download finished but no file was returned');
        await saveOnPhone(done.file_url);
        savedToDevice = true;
      }
    }

    patchJob(job.id, {
      status: 'completed',
      stage: 'completed',
      progress: 100,
      watchPosted,
      savedToDevice,
    });
    const finished = jobs.get(job.id);
    if (finished) await updateJobNotification(finished, true);
    setTimeout(() => forget(job.id), 8000);
  } catch (error: any) {
    if (isCancelled() || error?.message === DOWNLOAD_CANCELLED) {
      patchJob(job.id, { status: 'cancelled', stage: 'failed', error: DOWNLOAD_CANCELLED });
      const cancelled = jobs.get(job.id);
      if (cancelled) await updateJobNotification(cancelled, true);
      forget(job.id);
      return;
    }
    const status = error?.response?.status;
    const errMsg =
      status === 401
        ? 'Please log in to Connect to download videos'
        : error?.response?.data?.error ||
          error?.response?.data?.message ||
          error?.message ||
          'Failed to download the Facebook video';
    console.error('Background Facebook download error:', error);
    patchJob(job.id, { status: 'failed', stage: 'failed', error: errMsg });
    const failed = jobs.get(job.id);
    if (failed) await updateJobNotification(failed, true);
  }
}

export function startBackgroundFacebookDownload(options: StartFacebookDownloadOptions): BackgroundDownloadJob {
  if (!options.pageUrl && !isFacebookMediaUrl(options.videoUrl || '')) {
    throw new Error('Open a Facebook video or reel first');
  }
  if (!options.saveToDevice && !options.postAsWatch) {
    throw new Error('Choose Save to phone, Post to Watch, or both');
  }
  const key = options.videoId || options.pageUrl || options.videoUrl || '';
  const alreadyRunning = snapshot().find(
    (job) => job.source === 'facebook' && isBackgroundDownloadActive(job) && job.url === key,
  );
  if (alreadyRunning) throw new Error('This video is already in your downloads queue');

  const job: BackgroundDownloadJob = {
    id: `fb-${options.videoId || ''}-${Date.now()}`,
    videoId: options.videoId || '',
    url: key,
    title: options.title || 'Facebook video',
    audioOnly: false,
    quality: 0,
    postAsWatch: options.postAsWatch,
    stage: 'waiting',
    progress: 0,
    status: 'waiting',
    source: 'facebook',
  };
  return queueJob(job, (current) =>
    runFacebookJob(current, {
      pageUrl: options.pageUrl,
      videoUrl: options.videoUrl || '',
      caption: options.caption,
      thumbnail: options.thumbnail,
      saveToDevice: options.saveToDevice,
    }),
  );
}

export function startBackgroundYoutubeDownload(options: StartBackgroundDownloadOptions): BackgroundDownloadJob {
  const videoId = extractYouTubeVideoId(options.url);
  if (!videoId) {
    throw new Error('Open a YouTube video first');
  }

  const alreadyRunning = snapshot().find(
    (job) => job.source !== 'facebook' && job.videoId === videoId && isBackgroundDownloadActive(job) && job.audioOnly === !!options.audioOnly,
  );
  if (alreadyRunning) {
    throw new Error('This video is already in your downloads queue');
  }

  const job: BackgroundDownloadJob = {
    id: `yt-${videoId}-${Date.now()}`,
    videoId,
    url: options.url,
    title: options.title || `YouTube ${videoId}`,
    audioOnly: !!options.audioOnly,
    quality: options.quality || 1080,
    postAsWatch: options.audioOnly ? false : !!options.postAsWatch,
    stage: 'waiting',
    progress: 0,
    status: 'waiting',
  };

  const saveToDevice = options.saveToDevice !== false;
  return queueJob(job, (current) => runJob(current, saveToDevice));
}
