import AsyncStorage from '@react-native-async-storage/async-storage';
import api from '../lib/api';
import { currentDownloadUri, listDownloads, mediaKindFromName } from '../lib/downloads';
import { saveThumbnails } from '../lib/mediaThumbnails';
import { getWatchSavedMetaMap, parseWatchIdFromFileName } from '../lib/saveWatchVideo';
import { extractYouTubeVideoId, isYouTubeVideoUrl } from '../lib/ytDownload';

const PLAYLIST_STORAGE_KEY = 'videoPlayerCustomPlaylist';
const PLAYLIST_ORDER_KEY = 'videoPlayerPlaylistOrder';
const PLAY_QUEUE_KEY = 'videoPlayerPlayQueue';
const PLAYBACK_STATE_KEY = 'videoPlayerPlaybackState';
const SAVED_PLAYLIST_CACHE_KEY = 'cached_video_player_saved';
const WATCH_PLAYLIST_CACHE_KEY = 'cached_video_player_watches';

export const MIN_PLAY_COUNT = 1;
export const MAX_PLAY_COUNT = 99;

export const SORT_OPTIONS = [
  { id: 'custom', label: 'Custom order' },
  { id: 'title-asc', label: 'Title A–Z' },
  { id: 'title-desc', label: 'Title Z–A' },
  { id: 'type', label: 'By source' },
] as const;

export const FILTER_OPTIONS = [
  { id: 'all', label: 'All' },
  { id: 'server', label: 'Server' },
  { id: 'local', label: 'Local' },
  { id: 'watch', label: 'Watches' },
  { id: 'saved', label: 'Saved' },
  { id: 'url', label: 'Custom' },
] as const;

export type PlaylistType = 'watch' | 'saved' | 'url' | 'file';
export type FilterId = (typeof FILTER_OPTIONS)[number]['id'];
export type SortId = (typeof SORT_OPTIONS)[number]['id'];

export type PlaylistItem = {
  id: string;
  url: string;
  title: string;
  type: PlaylistType;
  thumbnail: string;
  sourceId: string;
  youtubeId?: string;
  /** A saved file: the address on the server it is a copy of. */
  remoteUrl?: string;
  online: boolean;
};

export type QueueItem = {
  queueId: string;
  videoId: string;
  url: string;
  title: string;
  thumbnail: string;
  type: PlaylistType;
  playCount: number;
};

export type PlaybackState = {
  queueId?: string;
  videoId: string;
  url: string;
  queueIndex: number;
  currentVideoIndex: number;
  playPass: number;
  positionSeconds: number;
  isPlaying: boolean;
  isLooping: boolean;
  /** When it was saved (ms). The Music widget's own player may have got further since. */
  savedAt?: number;
};

const readJson = async <T>(key: string, fallback: T): Promise<T> => {
  try {
    const raw = await AsyncStorage.getItem(key);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw);
    return parsed ?? fallback;
  } catch {
    return fallback;
  }
};

const writeJson = async (key: string, value: unknown) => {
  try {
    await AsyncStorage.setItem(key, JSON.stringify(value));
  } catch (_) {}
};

/** `saved-<file>` ids hold the file's address: see currentDownloadUri. */
const currentSavedId = (id: string) =>
  id.startsWith('saved-file:') ? `saved-${currentDownloadUri(id.slice(6))}` : id;

export const normalizePlaylistItem = (item: any): PlaylistItem | null => {
  if (!item?.url) return null;
  return {
    id: currentSavedId(String(item.id)),
    url: currentDownloadUri(item.url),
    title: item.title || 'Untitled video',
    type: item.type || 'url',
    thumbnail: item.thumbnail || '',
    sourceId: currentDownloadUri(item.sourceId || item.savedVideoId || item.watchId || ''),
    youtubeId: item.youtubeId || undefined,
    remoteUrl: item.remoteUrl || undefined,
    online: item.online !== false,
  };
};

export const loadCustomPlaylist = async (): Promise<PlaylistItem[]> => {
  const parsed = await readJson<any[]>(PLAYLIST_STORAGE_KEY, []);
  if (!Array.isArray(parsed)) return [];
  return parsed.map(normalizePlaylistItem).filter(Boolean) as PlaylistItem[];
};

export const saveCustomPlaylist = async (items: PlaylistItem[]) => {
  const customOnly = (items || []).filter((v) => v.type === 'url' || v.type === 'file');
  if (customOnly.length === 0) {
    await AsyncStorage.removeItem(PLAYLIST_STORAGE_KEY);
    return;
  }
  await writeJson(
    PLAYLIST_STORAGE_KEY,
    customOnly.map(({ id, url, title, type, sourceId, thumbnail, online }) => ({
      id,
      url,
      title,
      type,
      sourceId,
      thumbnail,
      online,
    })),
  );
};

export const loadPlaylistOrder = async (): Promise<string[]> => {
  const parsed = await readJson<any[]>(PLAYLIST_ORDER_KEY, []);
  return Array.isArray(parsed) ? parsed.map(String) : [];
};

export const savePlaylistOrder = async (orderIds: string[]) => {
  if (!Array.isArray(orderIds) || orderIds.length === 0) {
    await AsyncStorage.removeItem(PLAYLIST_ORDER_KEY);
    return;
  }
  await writeJson(PLAYLIST_ORDER_KEY, orderIds);
};

export const sortPlaylist = (
  items: PlaylistItem[],
  sortMode: string,
  customOrder: string[] = [],
): PlaylistItem[] => {
  if (!items?.length) return [];

  if (sortMode === 'title-asc') {
    return [...items].sort((a, b) => a.title.localeCompare(b.title));
  }
  if (sortMode === 'title-desc') {
    return [...items].sort((a, b) => b.title.localeCompare(a.title));
  }
  if (sortMode === 'type') {
    const typeOrder: Record<string, number> = { watch: 0, saved: 1, url: 2, file: 3 };
    return [...items].sort(
      (a, b) =>
        (typeOrder[a.type] ?? 9) - (typeOrder[b.type] ?? 9) || a.title.localeCompare(b.title),
    );
  }

  if (sortMode === 'custom' && customOrder.length > 0) {
    const orderMap = new Map(customOrder.map((id, index) => [id, index]));
    return [...items].sort((a, b) => {
      const ai = orderMap.has(a.id) ? orderMap.get(a.id)! : Number.MAX_SAFE_INTEGER;
      const bi = orderMap.has(b.id) ? orderMap.get(b.id)! : Number.MAX_SAFE_INTEGER;
      if (ai !== bi) return ai - bi;
      return a.title.localeCompare(b.title);
    });
  }

  return items;
};

export const reorderPlaylistIds = (orderIds: string[], fromIndex: number, toIndex: number) => {
  const next = [...orderIds];
  const [moved] = next.splice(fromIndex, 1);
  next.splice(toIndex, 0, moved);
  return next;
};

export const syncPlaylistOrder = (orderIds: string[], items: PlaylistItem[]) => {
  const itemIds = items.map((item) => item.id);
  const kept = orderIds.filter((id) => itemIds.includes(id));
  const missing = itemIds.filter((id) => !kept.includes(id));
  return [...kept, ...missing];
};

export const watchesToPlaylistItems = (watches: any[]): PlaylistItem[] => {
  if (!Array.isArray(watches)) return [];
  return watches
    .filter((w) => w?.videoUrl)
    .map((w) =>
      normalizePlaylistItem({
        id: `watch-${w._id}`,
        url: w.videoUrl,
        title: w.caption || `${w.author?.user?.firstName || w.author?.fullName || 'Watch'} video`,
        type: 'watch',
        thumbnail: w.thumbnail || w.photos || '',
        sourceId: w._id,
        youtubeId: w.youtubeId,
        online: true,
      }),
    )
    .filter(Boolean) as PlaylistItem[];
};

export const getCachedSavedPlaylist = async (): Promise<PlaylistItem[] | null> => {
  const parsed = await readJson<any[] | null>(SAVED_PLAYLIST_CACHE_KEY, null);
  if (!Array.isArray(parsed)) return null;
  return parsed.map(normalizePlaylistItem).filter(Boolean) as PlaylistItem[];
};

export const setCachedSavedPlaylist = async (items: PlaylistItem[]) => {
  if (!Array.isArray(items)) return;
  await writeJson(
    SAVED_PLAYLIST_CACHE_KEY,
    items.map(normalizePlaylistItem).filter(Boolean),
  );
};

export const getCachedWatchPlaylist = async (): Promise<PlaylistItem[] | null> => {
  const parsed = await readJson<any[] | null>(WATCH_PLAYLIST_CACHE_KEY, null);
  if (!Array.isArray(parsed)) return null;
  return parsed.map(normalizePlaylistItem).filter(Boolean) as PlaylistItem[];
};

export const setCachedWatchPlaylist = async (items: PlaylistItem[]) => {
  if (!Array.isArray(items)) return;
  await writeJson(
    WATCH_PLAYLIST_CACHE_KEY,
    items.map(normalizePlaylistItem).filter(Boolean),
  );
};

export const loadWatchPlaylistItems = async (profileId?: string): Promise<PlaylistItem[]> => {
  try {
    const response = await api.get('watch/related', {
      params: profileId ? { profile_id: profileId } : undefined,
    });
    const list = Array.isArray(response.data) ? response.data : [];
    const items = watchesToPlaylistItems(list);
    await setCachedWatchPlaylist(items);
    return items;
  } catch (err) {
    console.error('Failed to load watches for video player:', err);
    return (await getCachedWatchPlaylist()) || [];
  }
};

export const loadSavedPlaylistItems = async (): Promise<PlaylistItem[]> => {
  try {
    const [files, metaMap] = await Promise.all([listDownloads(), getWatchSavedMetaMap()]);
    // Songs saved as sound only (MP3) belong in a music player too.
    const items = files
      .map((f) => {
        const watchId = parseWatchIdFromFileName(f.name);
        const saved = watchId ? metaMap[watchId] : undefined;
        return normalizePlaylistItem({
          id: watchId ? `saved-${watchId}` : `saved-${f.path}`,
          url: f.uri,
          title: saved?.title || f.title || f.name.replace(/\.[^.]+$/, '') || f.name,
          type: 'saved',
          thumbnail: saved?.thumbnail || f.thumbnail || '',
          sourceId: watchId || f.path,
          youtubeId: f.youtubeId,
          remoteUrl: saved?.videoUrl,
          online: false,
        });
      })
      .filter(Boolean) as PlaylistItem[];
    await setCachedSavedPlaylist(items);
    // Videos saved by an older version don't have their picture on the phone yet.
    saveThumbnails(items.map((item) => item.thumbnail)).catch(() => {});
    return items;
  } catch (err) {
    console.error('Failed to load saved videos for video player:', err);
    return (await getCachedSavedPlaylist()) || [];
  }
};

/**
 * Which tracks on the server the user also has as a saved file, by their
 * address there. The player then plays the file (playerPreload.ts), which
 * also works without a connection.
 */
export const savedCopiesByUrl = (saved: PlaylistItem[], watches: PlaylistItem[]) => {
  const copies = new Map<string, string>();
  const watchUrlById = new Map(watches.map((watch) => [watch.sourceId, watch.url]));
  saved.forEach((file) => {
    if (file.type !== 'saved' || !file.url) return;
    if (file.remoteUrl) copies.set(file.remoteUrl, file.url);
    // A Watch saved by another account on this phone has no notes here.
    const watchUrl = watchUrlById.get(file.sourceId);
    if (watchUrl) copies.set(watchUrl, file.url);
  });
  // A YouTube video saved with the download sheet is the same film as its Watch.
  watches.forEach((watch) => {
    if (!watch.youtubeId || copies.has(watch.url)) return;
    const file = saved.find(
      (item) => item.youtubeId === watch.youtubeId && mediaKindFromName(item.url) === 'video',
    );
    if (file) copies.set(watch.url, file.url);
  });
  return copies;
};

// A YouTube song in Up next starts as its YouTube page, which nothing can
// play: it stands for the download. Sound-only requests carry this mark, so
// the same song can be there as a video and as an MP3.
const AUDIO_MARK = '#audio';

// By its site too: a video file on another site may well have ?v= in its link.
const YOUTUBE_SITE = /^https?:\/\/([\w-]+\.)*(youtube\.com|youtu\.be|youtube-nocookie\.com)\//i;
export const isYoutubeEntry = (url?: string) =>
  !!url && YOUTUBE_SITE.test(url) && isYouTubeVideoUrl(url);
export const wantsAudioOnly = (url?: string) => !!url && url.endsWith(AUDIO_MARK);

/** The entry that stands for a YouTube video until it is on the phone. */
export const youtubeEntry = (video: {
  youtubeId: string;
  url?: string;
  title?: string;
  thumbnail?: string;
  audioOnly?: boolean;
}): PlaylistItem | null => {
  const page = (video.url || `https://www.youtube.com/watch?v=${video.youtubeId}`).split('#')[0];
  return normalizePlaylistItem({
    id: `youtube-${video.audioOnly ? 'audio-' : ''}${video.youtubeId}`,
    url: video.audioOnly ? `${page}${AUDIO_MARK}` : page,
    title: video.title || 'YouTube video',
    thumbnail: video.thumbnail || '',
    type: 'url',
    online: true,
    youtubeId: video.youtubeId,
  });
};

/** The saved file of a YouTube entry, once the download is on the phone. */
export const savedCopyOfYoutube = (url: string, saved: PlaylistItem[]): PlaylistItem | null => {
  const youtubeId = isYoutubeEntry(url) ? extractYouTubeVideoId(url) : null;
  if (!youtubeId) return null;
  const kind = wantsAudioOnly(url) ? 'audio' : 'video';
  return (
    saved.find(
      (item) =>
        item.type === 'saved' && item.youtubeId === youtubeId && mediaKindFromName(item.url) === kind,
    ) || null
  );
};

/**
 * Up next with every YouTube entry whose file has arrived turned into that
 * file, so it plays from the phone. `index` is the entry playing; it follows
 * its song. `keep` is an entry that stays as it is for now (it is playing as a
 * stream, and changing its source half-way would be heard). Null when nothing
 * changes.
 */
export const settleYoutubeEntries = (
  queue: QueueItem[],
  saved: PlaylistItem[],
  index: number,
  keep = '',
): { queue: QueueItem[]; index: number } | null => {
  const arrived = new Set<string>();
  const settled = queue.map((item) => {
    const copy = keep && item.url === keep ? null : savedCopyOfYoutube(item.url, saved);
    if (!copy) return item;
    arrived.add(copy.id);
    return {
      ...item,
      videoId: copy.id,
      url: copy.url,
      title: copy.title || item.title,
      thumbnail: copy.thumbnail || item.thumbnail,
      type: copy.type,
    };
  });
  if (!arrived.size) return null;

  // A song is in Up next once: when the file was there already, the entry
  // that just became it goes. The one playing is the one that stays.
  const playing = settled[index];
  const kept: QueueItem[] = [];
  let nextIndex = index;
  settled.forEach((item, at) => {
    const twin = arrived.has(item.videoId)
      ? kept.findIndex((other) => other.videoId === item.videoId)
      : -1;
    if (twin < 0) {
      kept.push(item);
      if (at === index) nextIndex = kept.length - 1;
      return;
    }
    if (item === playing) {
      kept[twin] = item;
      nextIndex = twin;
    }
  });
  return { queue: kept, index: Math.max(0, Math.min(nextIndex, kept.length - 1)) };
};

/**
 * Up next as it is saved to the account, for the user's other devices: a file
 * on this phone is nothing there, so its Watch or its YouTube video goes in
 * its place. Loaded here again, it plays from the phone again.
 */
export const portableQueue = (
  queue: QueueItem[],
  saved: PlaylistItem[],
  watches: PlaylistItem[],
): QueueItem[] =>
  queue.map((item) => {
    if (item.type !== 'saved') return item;
    const file = saved.find((other) => other.id === item.videoId || other.url === item.url);
    if (!file) return item;
    const isVideo = mediaKindFromName(file.url) === 'video';
    const watch = watches.find(
      (other) =>
        other.sourceId === file.sourceId ||
        (isVideo && !!file.youtubeId && other.youtubeId === file.youtubeId),
    );
    if (watch) return { ...item, videoId: watch.id, url: watch.url, type: watch.type };
    if (file.remoteUrl) {
      return { ...item, videoId: `watch-${file.sourceId}`, url: file.remoteUrl, type: 'watch' };
    }
    const entry = file.youtubeId
      ? youtubeEntry({ youtubeId: file.youtubeId, audioOnly: !isVideo })
      : null;
    return entry ? { ...item, videoId: entry.id, url: entry.url, type: entry.type } : item;
  });

export const mergePlaylist = (...groups: PlaylistItem[][]): PlaylistItem[] => {
  const seen = new Set<string>();
  const merged: PlaylistItem[] = [];

  groups.flat().forEach((item) => {
    if (!item?.url) return;
    const key = `${item.type}:${item.sourceId || item.id}:${item.url}`;
    if (seen.has(key)) return;
    seen.add(key);
    merged.push(item);
  });

  return merged;
};

export const filterPlaylist = (items: PlaylistItem[], filter: string) => {
  if (!filter || filter === 'all') return items;
  if (filter === 'server') {
    return items.filter((v) => v.type === 'watch' || (v.type === 'url' && v.online !== false));
  }
  if (filter === 'local') {
    return items.filter((v) => v.type === 'saved' || v.type === 'file' || v.online === false);
  }
  if (filter === 'online') return items.filter((v) => v.type === 'watch' || v.type === 'url');
  if (filter === 'offline') return items.filter((v) => v.type === 'saved' || v.type === 'file');
  return items.filter((v) => v.type === filter);
};

export const getSourceLabel = (video?: PlaylistItem | QueueItem | null) => {
  if (!video) return '';
  if (video.type === 'watch') return 'Server · Watch';
  if (video.type === 'saved') return 'Local · Saved';
  if (video.type === 'file') return 'Local · File';
  return (video as PlaylistItem).online === false ? 'Local · URL' : 'Server · URL';
};

export const clampPlayCount = (value: unknown) => {
  const parsed = Number.parseInt(String(value), 10);
  if (!Number.isFinite(parsed)) return MIN_PLAY_COUNT;
  return Math.min(MAX_PLAY_COUNT, Math.max(MIN_PLAY_COUNT, parsed));
};

export const normalizeQueueItem = (item: any): QueueItem | null => {
  if (!item?.url) return null;
  const videoId = currentSavedId(String(item.videoId || item.id || ''));
  if (!videoId) return null;
  return {
    queueId: String(
      item.queueId || `${videoId}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    ),
    videoId,
    url: currentDownloadUri(item.url),
    title: item.title || 'Untitled video',
    thumbnail: item.thumbnail || '',
    type: item.type || 'url',
    playCount: clampPlayCount(item.playCount),
  };
};

export const loadPlayQueue = async (): Promise<QueueItem[]> => {
  const parsed = await readJson<any[]>(PLAY_QUEUE_KEY, []);
  if (!Array.isArray(parsed)) return [];
  return parsed.map(normalizeQueueItem).filter(Boolean) as QueueItem[];
};

export const savePlayQueue = async (items: QueueItem[]) => {
  if (!Array.isArray(items) || items.length === 0) {
    await AsyncStorage.removeItem(PLAY_QUEUE_KEY);
    return;
  }
  await writeJson(
    PLAY_QUEUE_KEY,
    items.map(({ queueId, videoId, url, title, thumbnail, type, playCount }) => ({
      queueId,
      videoId,
      url,
      title,
      thumbnail,
      type,
      playCount: clampPlayCount(playCount),
    })),
  );
};

export type SavedPlaylist = {
  _id: string;
  name: string;
  items: QueueItem[];
  updatedAt?: string;
};

export const loadSavedPlaylists = async (): Promise<SavedPlaylist[]> => {
  const response = await api.get('/video-playlists');
  return Array.isArray(response.data?.data) ? response.data.data : [];
};

export const saveNamedPlaylist = async (name: string, items: QueueItem[]): Promise<SavedPlaylist | undefined> => {
  const response = await api.post('/video-playlists', { name, items });
  return response.data?.data;
};

export const deleteNamedPlaylist = async (id: string) => {
  await api.delete(`/video-playlists/${id}`);
};

export const loadPlaybackState = async (): Promise<PlaybackState | null> => {
  const state = await readJson<PlaybackState | null>(PLAYBACK_STATE_KEY, null);
  if (!state || !state.videoId || !state.url) return null;
  return {
    queueId: state.queueId ? String(state.queueId) : undefined,
    videoId: currentSavedId(String(state.videoId)),
    url: currentDownloadUri(String(state.url)),
    queueIndex: Math.max(0, Number(state.queueIndex) || 0),
    currentVideoIndex: Math.max(0, Number(state.currentVideoIndex) || 0),
    playPass: clampPlayCount(state.playPass),
    positionSeconds: Math.max(0, Number(state.positionSeconds) || 0),
    isPlaying: state.isPlaying === true,
    isLooping: state.isLooping === true,
    savedAt: Math.max(0, Number(state.savedAt) || 0),
  };
};

export const savePlaybackState = async (state: PlaybackState) => {
  if (!state?.videoId || !state.url) return;
  await writeJson(PLAYBACK_STATE_KEY, {
    ...state,
    queueIndex: Math.max(0, state.queueIndex),
    currentVideoIndex: Math.max(0, state.currentVideoIndex),
    playPass: clampPlayCount(state.playPass),
    positionSeconds: Math.max(0, state.positionSeconds),
    savedAt: Date.now(),
  });
};

export const videoToQueueItem = (video: PlaylistItem, playCount = MIN_PLAY_COUNT) =>
  normalizeQueueItem({
    videoId: video?.id,
    url: video?.url,
    title: video?.title,
    thumbnail: video?.thumbnail,
    type: video?.type,
    playCount,
  });

export const getTypeLabel = (type?: string) => {
  switch (type) {
    case 'watch':
      return 'Watch';
    case 'saved':
      return 'Saved';
    case 'file':
      return 'File';
    default:
      return 'URL';
  }
};
