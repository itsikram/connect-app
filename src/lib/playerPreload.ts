/**
 * Loads the media player's upcoming tracks ahead of time, so the next one
 * starts at once (also with the screen off or the connection gone).
 *
 * Wi-Fi: every track still to come. Mobile data: only the next one.
 *
 * Tracks are saved as whole files in the app's cache folder and played from
 * there when their turn comes. The player keeps using the original URL as the
 * track's identity (queue, pop-out, resume); only the player's source changes.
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

export type PreloadMode = 'all' | 'next' | 'none';

type Plan = { current: string; upcoming: string[]; playing: boolean };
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

/** Tracks after `index` in playing order; a repeating list wraps around. */
export function upcomingUrls(
  playlist: { url: string }[],
  index: number,
  looping: boolean,
): string[] {
  const rest = playlist.slice(index + 1);
  if (looping) rest.push(...playlist.slice(0, Math.max(0, index)));
  return rest.map(item => item.url).filter(Boolean);
}

/** Files already on the phone, live streams and YouTube pages can't be saved. */
export function canPreload(url: string): boolean {
  return (
    /^https?:\/\//i.test(url) &&
    !/\.(m3u8|mpd)(\?|#|$)/i.test(url) &&
    !/^https?:\/\/([\w-]+\.)*(youtube\.com|youtu\.be|youtube-nocookie\.com)(\/|$)/i.test(url)
  );
}

// 53-bit string hash (cyrb53): file names must be short and stable per URL.
function keyFor(url: string): string {
  let a = 0xdeadbeef;
  let b = 0x41c6ce57;
  for (let i = 0; i < url.length; i += 1) {
    const code = url.charCodeAt(i);
    a = Math.imul(a ^ code, 2654435761);
    b = Math.imul(b ^ code, 1597334677);
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36);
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

/** The saved copy of a track when there is one, else its own URL. */
export function getPlayableUri(url: string): string {
  if (Platform.OS === 'web' || !canPreload(url)) return url;
  return cachedUri(url) || url;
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
    const upcoming = mode === 'all' ? plan.upcoming : plan.upcoming.slice(0, 1);
    upcoming.filter(canPreload).forEach(url => wanted.add(url));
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

// Runs after the current work, so the player screen handing over to the
// pop-out (one plan removed, one added) doesn't cancel the running download.
function queuePump() {
  if (pumpQueued) return;
  pumpQueued = true;
  Promise.resolve().then(pump);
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
  stopListening = () => {
    removeNetInfo();
    callSubscription.remove();
    stopListening = null;
    mode = 'none';
  };
}

export function setPreloadPlan(owner: string, plan: Plan | null) {
  if (Platform.OS === 'web') return;
  if (plan) {
    if (plans.get(owner)?.current !== plan.current) attempts.clear();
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
}: {
  owner: string;
  playlist: { url: string }[];
  index: number;
  looping: boolean;
  enabled: boolean;
  playing: boolean;
}) {
  const current = playlist[index]?.url || '';
  // Compared as text: the list is rebuilt on every library refresh.
  const upcoming = useMemo(
    () => upcomingUrls(playlist, index, looping).join('\n'),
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
    });
  }, [owner, current, upcoming, enabled, playing]);

  useEffect(() => () => setPreloadPlan(owner, null), [owner]);
}

/**
 * Source for the player. Decided once per track: switching to the saved copy
 * half-way would restart it.
 */
export function usePlayableUri(url: string | undefined, trackKey: string) {
  const [brokenUri, setBrokenUri] = useState('');
  const saved = useMemo(() => (url ? getPlayableUri(url) : ''), [url, trackKey]);
  const uri = saved && saved === brokenUri ? url : saved;

  /** Call when the player fails; a broken saved copy falls back to streaming. */
  const onPlaybackError = useCallback(() => {
    if (!url || !saved || saved === url) return;
    discardPreloaded(url);
    setBrokenUri(saved);
  }, [url, saved]);

  return { uri: uri || undefined, onPlaybackError };
}
