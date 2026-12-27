// The Google Play version has no downloads from other sites, so this list is
// always empty. Connect's own videos are saved by saveWatchVideo.ts.
import type { BackgroundDownloadJob, StartBackgroundDownloadOptions } from './ytDownloadManager';

export type { BackgroundDownloadJob, StartBackgroundDownloadOptions };
type Original = typeof import('./ytDownloadManager');

const notHere = (): never => {
  throw new Error('This version of Connect cannot do that.');
};

export const isBackgroundDownloadActive: Original['isBackgroundDownloadActive'] = () => false;
export const getBackgroundDownloadJobs: Original['getBackgroundDownloadJobs'] = () => [];
export const getActiveBackgroundDownloads: Original['getActiveBackgroundDownloads'] = () => [];
export const subscribeBackgroundDownloads: Original['subscribeBackgroundDownloads'] = listener => {
  listener([]);
  return () => {};
};
export const waitForBackgroundDownload: Original['waitForBackgroundDownload'] = async () => null;
export const cancelBackgroundDownload: Original['cancelBackgroundDownload'] = () => {};
export const dismissBackgroundDownload: Original['dismissBackgroundDownload'] = () => {};
export const startBackgroundYoutubeDownload: Original['startBackgroundYoutubeDownload'] = notHere;
export const startBackgroundFacebookDownload: Original['startBackgroundFacebookDownload'] = notHere;
