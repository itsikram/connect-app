/**
 * Loads the media player's upcoming tracks ahead of time, so the next one
 * starts at once (also with the screen off or the connection gone).
 *
 * Wi-Fi: every track still to come. Mobile data: only the next one. While
 * saving data (dataSaver.ts): only the next one, and only its sound; a whole
 * video that may never be played is too much.
 *
 * Tracks are saved as whole files in the app's cache folder and played from
 * there when their turn comes. The player keeps using the original URL as the
 * track's identity (queue, pop-out, resume); only the player's source changes.
 *
 * In audio mode videos on our own server are loaded without their picture
 * (audioOnlyUrl), usually a fraction of the size. Those copies are kept under
 * that URL, apart from full ones.
 *
 * No timers here: Android stops JS timers while the app is in the background,
 * which is exactly when music is usually playing.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { DeviceEventEmitter, Platform } from 'react-native';
import NetInfo from '@react-native-community/netinfo';
import { Directory, File, Paths } from 'expo-file-system';
import * as LegacyFileSystem from 'expo-file-system/legacy';
import { isCallBusy } from './callSession';
import { isSavingData, subscribeDataSaver } from './dataSaver';
import { prepareCovers } from './mediaCover';
import { saveThumbnails } from './mediaThumbnails';
import { keyFor } from './urlKey';
import { canStream, isStreamEntry, streamBroke, useStreamUri } from './ytStream';

export type PreloadMode = 'all' | 'next' | 'none';

type Plan = {
  current: string;
  upcoming: string[];
  playing: boolean;
  audioOnly?: boolean;
  /** Thumbnails of the current track and the upcoming ones. */
  thumbnails?: string[];
};
type CachedTrack = { uri: string; size: number; savedAt: number };
type Job = {
  url: string;
  task: { cancelAsync: () => Promise<unknown> };
  cancelled: boolean;
};

const FOLDER = 'player-preload';
// Room the preloaded tracks may use, and what must stay free on the phone.
export const MAX_CACHE_BYTES = 1024 ** 3;
export const MIN_FREE_BYTES = 500 * 1024 ** 2;
const MAX_ATTEMPTS = 2;
// How many tracks get their thumbnail and notification cover ahead of time.
const MAX_PICTURES = 60;

const plans = new Map<string, Plan>();
// Failed tries since the track or the connection last changed.
const attempts = new Map<string, number>();
// Answered with something that isn't a playable file; always streamed.
const unusable = new Set<string>();
let cached: Map<string, CachedTrack> | null = null;
let mode: PreloadMode = 'none';
let job: Job | null = null;
let pumpQueued = false;
let stopListening: (() => void) | null = null;

/** A phone's hotspot is Wi-Fi paid for with mobile data, so it counts as data. */
export function preloadModeFor(net: any): PreloadMode {
  if (!net || net.type === 'none' || net.isConnected === false) return 'none';
  const metered = net.details?.isConnectionExpensive;
  if (net.type === 'wifi' || net.type === 'ethernet') return metered === true ? 'next' : 'all';
  if (net.type === 'cellular') return 'next';
  return metered === false ? 'all' : 'next';
}

function upcomingTracks<T>(playlist: T[], index: number, looping: boolean): T[] {
  const rest = playlist.slice(index + 1);
  if (looping) rest.push(...playlist.slice(0, Math.max(0, index)));
  return rest;
}

/** Tracks after `index` in playing order; a repeating list wraps around. */
export function upcomingUrls(
  playlist: { url: string }[],
  index: number,
  looping: boolean,
): string[] {
  return upcomingTracks(playlist, index, looping)
    .map(item => item.url)
    .filter(Boolean);
}

/** Files already on the phone, live streams and YouTube pages can't be saved. */
export function canPreload(url: string): boolean {
  return (
    /^https?:\/\//i.test(url) &&
    !/\.(m3u8|mpd)(\?|#|$)/i.test(url) &&
    !/^https?:\/\/([\w-]+\.)*(youtube\.com|youtu\.be|youtube-nocookie\.com)(\/|$)/i.test(url)
  );
}

/**
 * Just the sound of a video stored on our server, else the URL itself. Files
 * the server can't split are redirected to the normal video.
 */
export function audioOnlyUrl(url: string): string {
  const path = url.split('#')[0];
  return /^https?:\/\/[^/?]+(\/[^?]*)?\/api\/media\/[\w-]+\/[\w-]{10,}(\/[^/?]*)?$/i.test(path) &&
    !/\.(mp3|m4a|aac|wav|ogg|opus|flac)$/i.test(path)
    ? `${path}?audio=1`
    : url;
}

const EXTENSION_BY_TYPE: Record<string, string> = {
  'video/mp4': 'mp4',
  'video/quicktime': 'mov',
  'video/webm': 'webm',
  'video/x-m4v': 'm4v',
  'audio/mpeg': 'mp3',
  'audio/mp3': 'mp3',
  'audio/mp4': 'm4a',
  'audio/x-m4a': 'm4a',
  'audio/aac': 'aac',
  'audio/wav': 'wav',
  'audio/x-wav': 'wav',
  'audio/ogg': 'ogg',
};

// iOS picks the decoder from the file name, so it needs the right extension.
function extensionFor(url: string, contentType: string): string {
  const fromUrl = /\.(mp4|m4v|mov|webm|mp3|m4a|aac|wav|ogg)(?:[?#]|$)/i.exec(url);
  return fromUrl ? fromUrl[1].toLowerCase() : EXTENSION_BY_TYPE[contentType] || 'mp4';
}

const folder = () => new Directory(Paths.cache, FOLDER);

function removeFile(uri: string) {
  try {
    const file = new File(uri);
    if (file.exists) file.delete();
  } catch (_) {
    // Already gone: the system and the "Clear cache" setting also empty it.
  }
}

/** What is already saved, read from disk once (also drops half-done files). */
function tracks(): Map<string, CachedTrack> {
  if (cached) return cached;
  cached = new Map();
  try {
    const dir = folder();
    if (!dir.exists) return cached;
    for (const entry of dir.list()) {
      if (!(entry instanceof File)) continue;
      const match = /^([a-z0-9]+)\.(\w+)$/.exec(entry.name);
      if (!match || match[2] === 'part') {
        removeFile(entry.uri);
        continue;
      }
      cached.set(match[1], {
        uri: entry.uri,
        size: entry.size || 0,
        savedAt: entry.lastModified || 0,
      });
    }
  } catch (error) {
    console.warn('Could not read preloaded tracks', error);
  }
  return cached;
}

// Tracks the user also saved on the phone (Downloads), by their address on the
// server. Kept up to date by the media player (videoPlayerLibrary.ts).
let savedCopies = new Map<string, string>();

export function setSavedCopies(copies: Map<string, string>) {
  savedCopies = new Map(copies);
}

/** The user's own saved file of a track, when it is still there. */
export function savedCopyOf(url: string): string | null {
  const uri = savedCopies.get(url);
  if (!uri) return null;
  try {
    if (new File(uri).exists) return uri;
  } catch (_) {
    // Treat an unreadable file as missing.
  }
  savedCopies.delete(url);
  return null;
}

function cachedUri(url: string): string | null {
  const key = keyFor(url);
  const track = tracks().get(key);
  if (!track) return null;
  try {
    if (new File(track.uri).exists) return track.uri;
  } catch (_) {
    // Treat an unreadable file as missing.
  }
  tracks().delete(key);
  return null;
}

/**
 * What can play a track, best first: the user's saved file, copies loaded
 * ahead, then streaming. The first two also play without a connection.
 */
function sourcesFor(url: string, audioOnly: boolean): string[] {
  const light = audioOnly ? audioOnlyUrl(url) : url;
  const here =
    Platform.OS === 'web'
      ? []
      : [savedCopyOf(url), ...(canPreload(url) ? [cachedUri(light), cachedUri(url)] : [])];
  return [...new Set([...here, light, url].filter((uri): uri is string => !!uri))];
}

/** The saved copy of a track when there is one, else its own URL. */
export function getPlayableUri(url: string, audioOnly = false): string {
  return sourcesFor(url, audioOnly)[0];
}

/** Forget a saved copy that would not play; it streams from now on. */
export function discardPreloaded(url: string) {
  const key = keyFor(url);
  const track = tracks().get(key);
  if (track) removeFile(track.uri);
  tracks().delete(key);
  unusable.add(url);
}

function wantedUrls(): string[] {
  // A call needs the connection more than the next track does.
  if (mode === 'none' || isCallBusy()) return [];
  const wanted = new Set<string>();
  plans.forEach(plan => {
    const saving = isSavingData();
    if (saving && !plan.audioOnly) return;
    const upcoming = mode === 'all' && !saving ? plan.upcoming : plan.upcoming.slice(0, 1);
    // A track saved on the phone needs no second copy.
    upcoming.filter(url => canPreload(url) && !savedCopyOf(url)).forEach(url => {
      // A full copy already here plays in audio mode too.
      wanted.add(plan.audioOnly && !cachedUri(url) ? audioOnlyUrl(url) : url);
    });
  });
  return [...wanted];
}

/**
 * Frees space for `url`: first tracks no longer in any list (oldest first),
 * then tracks that play later than `url`. False when there is no room.
 */
function makeRoomFor(url: string): boolean {
  const order = new Map<string, number>();
  plans.forEach(plan => {
    [plan.current, ...plan.upcoming].forEach((item, position) => {
      const key = keyFor(item);
      order.set(key, Math.min(position, order.get(key) ?? Infinity));
      if (!plan.audioOnly) return;
      const lightKey = keyFor(audioOnlyUrl(item));
      order.set(lightKey, Math.min(position, order.get(lightKey) ?? Infinity));
    });
  });
  const position = order.get(keyFor(url)) ?? Infinity;
  const removable = [...tracks().entries()]
    .map(([key, track]) => ({ key, track, at: order.get(key) ?? Infinity }))
    .filter(item => item.at > position)
    .sort((x, y) => (x.at === y.at ? x.track.savedAt - y.track.savedAt : y.at - x.at));

  const full = () => {
    let used = 0;
    tracks().forEach(track => {
      used += track.size;
    });
    return used >= MAX_CACHE_BYTES || Paths.availableDiskSpace < MIN_FREE_BYTES;
  };
  while (full()) {
    const next = removable.shift();
    if (!next) return false;
    removeFile(next.track.uri);
    tracks().delete(next.key);
  }
  return true;
}

function header(headers: Record<string, string> | undefined, name: string): string {
  const key = Object.keys(headers || {}).find(item => item.toLowerCase() === name);
  return key ? String(headers![key]) : '';
}

async function download(url: string) {
  const key = keyFor(url);
  let partUri = '';
  let current: Job | null = null;
  try {
    const dir = folder();
    if (!dir.exists) dir.create({ intermediates: true, idempotent: true });
    partUri = new File(dir, `${key}.part`).uri;
    const task = LegacyFileSystem.createDownloadResumable(url, partUri);
    current = { url, task, cancelled: false };
    job = current;

    const result = await task.downloadAsync();
    if (current.cancelled || !result) return;

    const type = header(result.headers, 'content-type').split(';')[0].trim().toLowerCase();
    const expected = Number(header(result.headers, 'content-length')) || 0;
    const size = new File(partUri).size || 0;
    if (result.status !== 200) throw new Error(`HTTP ${result.status}`);
    if (type && !/^(video|audio)\/|^application\/(octet-stream|mp4|ogg)$/.test(type)) {
      unusable.add(url);
      return;
    }
    if (!size || (expected && size !== expected)) throw new Error('Incomplete file');

    const uri = new File(dir, `${key}.${extensionFor(url, type)}`).uri;
    removeFile(uri);
    await LegacyFileSystem.moveAsync({ from: partUri, to: uri });
    tracks().set(key, { uri, size, savedAt: Date.now() });
    attempts.delete(url);
  } catch (error) {
    if (!current?.cancelled) {
      attempts.set(url, (attempts.get(url) || 0) + 1);
      console.warn('Could not preload the next track', error);
    }
  } finally {
    if (partUri) removeFile(partUri);
    job = null;
    queuePump();
  }
}

/** One download at a time, in playing order, so playback keeps its bandwidth. */
function pump() {
  pumpQueued = false;
  const wanted = wantedUrls();
  if (job) {
    if (!job.cancelled && !wanted.includes(job.url)) {
      job.cancelled = true;
      job.task.cancelAsync().catch(() => {});
    }
    return;
  }
  if (![...plans.values()].some(plan => plan.playing)) return;
  const next = wanted.find(
    url => !unusable.has(url) && (attempts.get(url) || 0) < MAX_ATTEMPTS && !cachedUri(url),
  );
  if (!next) return;
  try {
    if (!makeRoomFor(next)) return;
  } catch (error) {
    console.warn('Could not check space for the next track', error);
    return;
  }
  download(next);
}

let preparedPictures = '';

/**
 * Thumbnails and notification covers, ready before their track starts: every
 * upcoming one on Wi-Fi, else just the next. Also while nothing plays yet.
 */
function preparePictures() {
  const wanted = new Set<string>();
  plans.forEach(plan => {
    (plan.thumbnails || [])
      .slice(0, mode === 'all' ? MAX_PICTURES : 2)
      .forEach(thumbnail => thumbnail && wanted.add(thumbnail));
  });
  const key = `${mode}\n${[...wanted].join('\n')}`;
  if (!wanted.size || key === preparedPictures) return;
  preparedPictures = key;
  // Covers are for Android's notification; drawing one also saves its thumbnail.
  (Platform.OS === 'android' ? prepareCovers : saveThumbnails)([...wanted]).catch(() => {});
}

// Runs after the current work, so the player screen handing over to the
// pop-out (one plan removed, one added) doesn't cancel the running download.
function queuePump() {
  if (pumpQueued) return;
  pumpQueued = true;
  Promise.resolve().then(() => {
    preparePictures();
    pump();
  });
}

function listen() {
  if (stopListening) return;
  const removeNetInfo = NetInfo.addEventListener(net => {
    const next = preloadModeFor(net);
    if (next === mode) return;
    mode = next;
    attempts.clear();
    queuePump();
  });
  const callSubscription = DeviceEventEmitter.addListener(
    'communication-session-active',
    queuePump,
  );
  const removeDataSaver = subscribeDataSaver(queuePump);
  stopListening = () => {
    removeNetInfo();
    removeDataSaver();
    callSubscription.remove();
    stopListening = null;
    mode = 'none';
  };
}

export function setPreloadPlan(owner: string, plan: Plan | null) {
  if (Platform.OS === 'web') return;
  if (plan) {
    const previous = plans.get(owner);
    if (previous?.current !== plan.current || !previous.audioOnly !== !plan.audioOnly) {
      attempts.clear();
    }
    plans.set(owner, plan);
    listen();
  } else if (!plans.delete(owner)) {
    return;
  }
  queuePump();
  // After the pump above, which still has to cancel a running download.
  Promise.resolve().then(() => {
    if (plans.size === 0) stopListening?.();
  });
}

/** Keeps the tracks after `index` loading while `playing`. */
export function useTrackPreload({
  owner,
  playlist,
  index,
  looping,
  enabled,
  playing,
  audioOnly = false,
}: {
  owner: string;
  playlist: { url: string; thumbnail?: string }[];
  index: number;
  looping: boolean;
  enabled: boolean;
  playing: boolean;
  audioOnly?: boolean;
}) {
  const current = playlist[index]?.url || '';
  // Compared as text: the list is rebuilt on every library refresh.
  const upcoming = useMemo(
    () => upcomingUrls(playlist, index, looping).join('\n'),
    [playlist, index, looping],
  );
  const thumbnails = useMemo(
    () =>
      [playlist[index], ...upcomingTracks(playlist, index, looping)]
        .slice(0, MAX_PICTURES)
        .map(item => item?.thumbnail || '')
        .join('\n'),
    [playlist, index, looping],
  );

  useEffect(() => {
    if (!enabled || !current) {
      setPreloadPlan(owner, null);
      return;
    }
    setPreloadPlan(owner, {
      current,
      upcoming: upcoming ? upcoming.split('\n') : [],
      playing,
      audioOnly,
      thumbnails: thumbnails.split('\n'),
    });
  }, [owner, current, upcoming, thumbnails, enabled, playing, audioOnly]);

  useEffect(() => () => setPreloadPlan(owner, null), [owner]);
}

/**
 * Source for the player. Decided once per track and mode: switching to the
 * saved copy half-way would interrupt it.
 *
 * A YouTube page is never a source itself: it plays as a stream from our
 * server (ytStream.ts), which takes a moment to arrive. `unavailable` is on
 * when there is no such stream; the song then has to wait for its file.
 */
export function usePlayableUri(url: string | undefined, trackKey: string, audioOnly = false) {
  const streamed = isStreamEntry(url);
  const streamUri = useStreamUri(streamed ? url : undefined, audioOnly);
  const [broken, setBroken] = useState<{ trackKey: string; uris: string[] }>({ trackKey, uris: [] });
  // Every track starts afresh: what failed may have been the connection.
  if (broken.trackKey !== trackKey) setBroken({ trackKey, uris: [] });
  // Up when its saved file arrived while it was streaming, and it is needed.
  const [savedLater, setSavedLater] = useState(0);
  const sources = useMemo(
    () => (!url ? [] : streamed ? (streamUri ? [streamUri] : []) : sourcesFor(url, audioOnly)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [url, trackKey, audioOnly, savedLater, streamed, streamUri],
  );
  const failed = broken.trackKey === trackKey ? broken.uris : [];
  const uri = streamed ? sources[0] : sources.find(item => !failed.includes(item)) || url;

  /**
   * Call when the player fails: a broken saved copy falls back to streaming,
   * and a sound-only stream to the full video. A stream that broke off goes on
   * from the user's own saved file, when that has arrived in the meantime.
   * False when there is nothing else left to play this track from.
   */
  const onPlaybackError = useCallback((): boolean => {
    if (!url || !uri) return false;
    if (streamed) {
      // A new link is asked for once; after that the song waits for its file.
      streamBroke(url, audioOnly, uri);
      return true;
    }
    if (uri === url) {
      const copy = Platform.OS === 'web' ? null : savedCopyOf(url);
      if (!copy || sources.includes(copy)) return false;
      setSavedLater(count => count + 1);
      return true;
    }
    [url, audioOnlyUrl(url)].forEach(key => {
      if (tracks().get(keyFor(key))?.uri === uri) discardPreloaded(key);
    });
    setBroken(previous => ({
      trackKey,
      uris: previous.trackKey === trackKey ? [...previous.uris, uri] : [uri],
    }));
    return true;
  }, [url, uri, trackKey, sources, streamed, audioOnly]);

  return {
    uri: uri || undefined,
    onPlaybackError,
    unavailable: streamed && !canStream(url, audioOnly),
  };
}
