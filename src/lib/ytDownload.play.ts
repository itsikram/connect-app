// The Google Play version cannot search or download from other sites. What is
// left are the answers the shared screens ask for.
type Original = typeof import('./ytDownload');

export const extractYouTubeVideoId: Original['extractYouTubeVideoId'] = () => null;
/** A web page, not a file the media player can play. */
export const isYouTubeVideoUrl: Original['isYouTubeVideoUrl'] = url =>
  /^https?:\/\/([\w-]+\.)*(youtube\.com|youtu\.be)\//i.test(url);
export const toWatchUrl: Original['toWatchUrl'] = () => null;
export const searchYoutube: Original['searchYoutube'] = async () => [];

const STAGES: Record<string, string> = {
  waiting: 'Waiting for its turn…',
  starting: 'Starting…',
  completed: 'Completed',
  failed: 'Failed',
};
export const getStageLabel: Original['getStageLabel'] = stage =>
  STAGES[stage || ''] || 'Downloading…';
