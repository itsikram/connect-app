// Nothing to show: the Google Play version has no downloads from other sites.
import type { BackgroundDownloadJob } from '../lib/ytDownloadManager';

type Original = typeof import('./YoutubeDownloadUI');

const NONE: BackgroundDownloadJob[] = [];
export const useBackgroundDownloadJobs: Original['useBackgroundDownloadJobs'] = () => NONE;
export const useBackgroundDownloadToasts: Original['useBackgroundDownloadToasts'] = () => {};
export const YoutubeDownloadSheet = ((_props: unknown) => null) as Original['YoutubeDownloadSheet'];
export const YoutubeDownloadBanner = ((_props: unknown) => null) as Original['YoutubeDownloadBanner'];
