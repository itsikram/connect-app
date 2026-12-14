import { Platform } from 'react-native';
import * as Notifications from 'expo-notifications';
import { downloadVideoAndSave } from './downloads';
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

export type BackgroundDownloadStatus = 'running' | 'completed' | 'failed' | 'cancelled';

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
};

export type StartBackgroundDownloadOptions = {
  url: string;
  title?: string;
  quality?: number;
  audioOnly?: boolean;
  postAsWatch?: boolean;
};

type Listener = (jobs: BackgroundDownloadJob[]) => void;

const jobs = new Map<string, BackgroundDownloadJob>();
const cancelledIds = new Set<string>();
const listeners = new Set<Listener>();
const lastNotifyAt = new Map<string, number>();

const DOWNLOADS_CHANNEL = 'downloads';
let channelReady = false;

function snapshot(): BackgroundDownloadJob[] {
  return Array.from(jobs.values()).sort((a, b) => b.id.localeCompare(a.id));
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

async function runJob(job: BackgroundDownloadJob) {
  const isCancelled = () => cancelledIds.has(job.id);

  try {
    await Notifications.requestPermissionsAsync();
    await updateJobNotification(job, true);

    const json = await startYoutubeDownloadJob({
      url: job.url,
      height: job.quality,
      postAsWatch: job.audioOnly ? false : job.postAsWatch,
      audioOnly: job.audioOnly,
    });

    if (isCancelled()) throw new Error('Download cancelled');

    const startedTitle = json?.title || json?.download_title || job.title;
    patchJob(job.id, {
      title: startedTitle,
      progress: Math.max(job.progress, json?.progress_id ? 5 : job.progress),
      stage: json?.progress_id ? 'preparing' : job.stage,
    });

    let fileUrl = json?.file_url;
    let finalTitle = startedTitle;
    let watchPosted = json?.watch_posted;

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
    } else if (!(json?.status === 'completed' && json.file_url)) {
      throw new Error(json?.error || json?.message || 'Unexpected response from download server');
    }

    if (isCancelled()) throw new Error('Download cancelled');
    if (!fileUrl) throw new Error('Download finished but no file URL was returned');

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

    patchJob(job.id, {
      status: 'completed',
      stage: 'completed',
      progress: 100,
      title: finalTitle,
      watchPosted: !!watchPosted,
    });
    const done = jobs.get(job.id);
    if (done) await updateJobNotification(done, true);

    setTimeout(() => {
      jobs.delete(job.id);
      lastNotifyAt.delete(job.id);
      cancelledIds.delete(job.id);
      emit();
    }, 8000);
  } catch (error: any) {
    if (isCancelled() || error?.message === 'Download cancelled') {
      patchJob(job.id, { status: 'cancelled', stage: 'failed', error: 'Download cancelled' });
      const cancelled = jobs.get(job.id);
      if (cancelled) await updateJobNotification(cancelled, true);
      jobs.delete(job.id);
      cancelledIds.delete(job.id);
      emit();
      return;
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
  return snapshot().filter((job) => job.status === 'running');
}

export function subscribeBackgroundDownloads(listener: Listener): () => void {
  listeners.add(listener);
  listener(snapshot());
  return () => listeners.delete(listener);
}

export function cancelBackgroundDownload(id: string) {
  const job = jobs.get(id);
  if (!job || job.status !== 'running') return;
  cancelledIds.add(id);
  patchJob(id, { stage: 'failed' });
}

export function dismissBackgroundDownload(id: string) {
  const job = jobs.get(id);
  if (!job) return;
  if (job.status === 'running') {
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
    await Notifications.requestPermissionsAsync();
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
        if (isCancelled() || error?.message === 'Download cancelled') throw error;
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
      if (isCancelled()) throw new Error('Download cancelled');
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
    setTimeout(() => {
      jobs.delete(job.id);
      lastNotifyAt.delete(job.id);
      cancelledIds.delete(job.id);
      emit();
    }, 8000);
  } catch (error: any) {
    if (isCancelled() || error?.message === 'Download cancelled') {
      patchJob(job.id, { status: 'cancelled', stage: 'failed', error: 'Download cancelled' });
      const cancelled = jobs.get(job.id);
      if (cancelled) await updateJobNotification(cancelled, true);
      jobs.delete(job.id);
      cancelledIds.delete(job.id);
      emit();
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
    (job) => job.source === 'facebook' && job.status === 'running' && job.url === key,
  );
  if (alreadyRunning) throw new Error('This video is already downloading');

  const job: BackgroundDownloadJob = {
    id: `fb-${Date.now()}`,
    videoId: options.videoId || '',
    url: key,
    title: options.title || 'Facebook video',
    audioOnly: false,
    quality: 0,
    postAsWatch: options.postAsWatch,
    stage: 'starting',
    progress: 2,
    status: 'running',
    source: 'facebook',
  };
  jobs.set(job.id, job);
  emit();
  runFacebookJob(job, {
    pageUrl: options.pageUrl,
    videoUrl: options.videoUrl || '',
    caption: options.caption,
    thumbnail: options.thumbnail,
    saveToDevice: options.saveToDevice,
  });
  return job;
}

export function startBackgroundYoutubeDownload(options: StartBackgroundDownloadOptions): BackgroundDownloadJob {
  const videoId = extractYouTubeVideoId(options.url);
  if (!videoId) {
    throw new Error('Open a YouTube video first');
  }

  const alreadyRunning = snapshot().find(
    (job) => job.videoId === videoId && job.status === 'running' && job.audioOnly === !!options.audioOnly,
  );
  if (alreadyRunning) {
    throw new Error('This video is already downloading');
  }

  const job: BackgroundDownloadJob = {
    id: `yt-${videoId}-${Date.now()}`,
    videoId,
    url: options.url,
    title: options.title || `YouTube ${videoId}`,
    audioOnly: !!options.audioOnly,
    quality: options.quality || 1080,
    postAsWatch: options.audioOnly ? false : !!options.postAsWatch,
    stage: 'starting',
    progress: 2,
    status: 'running',
  };

  jobs.set(job.id, job);
  emit();
  runJob(job);
  return job;
}
