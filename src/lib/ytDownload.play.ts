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

// Facebook saving in the shared download code still checks for stalled jobs.
const MAX_CHECKS_WITHOUT_CHANGE = 1800;
export const createStallGuard: Original['createStallGuard'] = () => {
  let last = '';
  let same = 0;
  return data => {
    const now = `${data.status}|${data.stage}|${data.pct}`;
    same = now === last ? same + 1 : 0;
    last = now;
    if (same < MAX_CHECKS_WITHOUT_CHANGE) return;
    const error = new Error('The server stopped working on this download. Please try again.') as Error & {
      isJobFailure?: boolean;
    };
    error.isJobFailure = true;
    throw error;
  };
};
