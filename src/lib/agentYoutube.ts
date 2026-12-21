import { extractYouTubeVideoId, searchYoutube, toWatchUrl } from './ytDownload';
import { startBackgroundYoutubeDownload } from './ytDownloadManager';

export type AgentYoutubeRequest = {
  query?: string;
  url?: string;
  videoId?: string;
  title?: string;
  thumbnail?: string;
  quality?: number;
  audioOnly?: boolean;
};

/** Finds the video the AI agent was asked for and starts downloading it. */
export async function startAgentYoutubeDownload(
  options: AgentYoutubeRequest,
): Promise<{ url: string; title?: string; thumbnail?: string }> {
  let url =
    options.url || (options.videoId ? toWatchUrl(options.videoId) : null);
  let title = options.title;
  let thumbnail = options.thumbnail;
  if (!url && options.query) {
    const [result] = await searchYoutube(options.query, 1);
    url = String(result?.url || '').trim() || null;
    title = title || String(result?.title || '').trim() || undefined;
    thumbnail =
      thumbnail || String(result?.thumbnail || '').trim() || undefined;
  }
  if (!url || !extractYouTubeVideoId(url)) {
    throw new Error('I could not find a downloadable YouTube video.');
  }
  const job = startBackgroundYoutubeDownload({
    url,
    title: title || `YouTube ${extractYouTubeVideoId(url)}`,
    quality: options.quality || 1080,
    audioOnly: options.audioOnly,
  });
  if (!job) throw new Error('Could not start the YouTube download.');
  return { url, title, thumbnail };
}
