import { useEffect, useRef } from 'react';
import {
  onAssistantWidgetMusic,
  setAssistantWidgetMusic,
  stopAssistantWidgetMusic,
  takeAssistantWidgetMusic,
  type AssistantMusicCommand,
} from './assistantWidget';
import { artworkFor } from './mediaCover';
import {
  getCachedSavedPlaylist,
  getCachedWatchPlaylist,
  loadCustomPlaylist,
  loadPlaybackState,
  loadPlayQueue,
  savePlaybackState,
} from '../utils/videoPlayerLibrary';

// The Music widget on the home screen and the app's players (the Media Player
// screen and the pop-out player).
//
// While one of them is open it takes the widget's buttons, and the widget is
// told what it plays. When none is, the phone plays the same list by itself
// (Android: a small player of its own), so the list goes along as it is. A
// track the phone cannot play without the app goes without its address, and
// the phone passes it over.

/** A track as the players have it: `queueId` in the Media Player, `id` in the pop-out. */
export type MusicWidgetTrack = {
  queueId?: string;
  id?: string;
  url: string;
  title?: string;
  thumbnail?: string;
};

export type MusicWidgetNow = {
  tracks: readonly MusicWidgetTrack[];
  index: number;
  /** Seconds into the track. */
  position: number;
  playing: boolean;
};

/** What a player gives the widget: what it has right now, and its three buttons. */
export type MusicWidgetPlayer = {
  now(): MusicWidgetNow;
  toggle(): void;
  next(): void;
  prev(): void;
};

const MAX_TRACKS = 200;
// While a track plays, its place is told again this often at most.
const MOVE_EVERY_MS = 15_000;
// A player that opens does not wait longer than this for the phone's answer.
const TAKE_OVER_WAIT_MS = 1500;

// A page of YouTube is not a file the phone can play.
const YOUTUBE_PAGE = /^https?:\/\/([\w-]+\.)*(youtube\.com|youtube-nocookie\.com|youtu\.be)\//i;
const FILE_OR_WEB = /^(file|https?):\/\//i;

/** Can the phone play it without the app? A file on the phone, or a media address. */
export const isWidgetPlayable = (url: unknown): url is string =>
  typeof url === 'string' && FILE_OR_WEB.test(url) && !YOUTUBE_PAGE.test(url);

type Item = { id: string; url: string; title: string; cover: string | null };

const toItem = (track: MusicWidgetTrack): Item => {
  // The cover the notification shows too (mediaCover.ts).
  const cover = artworkFor(track?.thumbnail || '');
  return {
    id: String(track?.queueId ?? track?.id ?? track?.url ?? ''),
    // Empty: the widget shows the track, but the phone cannot play it alone.
    url: isWidgetPlayable(track?.url) ? track.url : '',
    title: String(track?.title || '').trim(),
    cover: cover && FILE_OR_WEB.test(cover) ? cover : null,
  };
};

// The list as it was told last, so a new place in the same list costs little.
let made: { tracks: readonly MusicWidgetTrack[]; start: number; items: Item[] } | null = null;

/**
 * What the widget is told: { items, index, position, playing, alive }, or ''
 * for an empty list. `items` is the player's list as it is, every track in
 * its place; `index`, `position` and `playing` are those of the track that
 * plays. `alive`: a player of the app is open and takes the buttons. `fresh`
 * false keeps the list of the last time when it is the same one (for a new
 * place only).
 */
export function musicWidgetJson(now: MusicWidgetNow, alive: boolean, fresh = true): string {
  const { tracks } = now;
  if (!tracks.length) {
    made = null;
    return '';
  }
  const current = Math.min(Math.max(0, Math.floor(now.index) || 0), tracks.length - 1);
  // A long list: the part with this track in it.
  const start = current < MAX_TRACKS ? 0 : Math.min(current, tracks.length - MAX_TRACKS);
  const items =
    !fresh && made?.tracks === tracks && made.start === start
      ? made.items
      : tracks.slice(start, start + MAX_TRACKS).map(toItem);
  made = { tracks, start, items };
  const position = Number.isFinite(now.position) ? Math.max(0, now.position) : 0;
  return JSON.stringify({
    items,
    index: current - start,
    position: Math.round(position * 10) / 10,
    playing: now.playing === true,
    alive,
  });
}

// The players that are open. The one that opened last takes the buttons.
const players: MusicWidgetPlayer[] = [];
let stopListening: (() => void) | null = null;
let signedIn = true;
let toldAt = 0;

const tell = (fresh: boolean): void => {
  const player = players[players.length - 1];
  if (!player || !signedIn) return;
  toldAt = Date.now();
  try {
    setAssistantWidgetMusic(musicWidgetJson(player.now(), true, fresh));
  } catch {
    // The widget keeps what it has.
  }
};

const pressed = (command: AssistantMusicCommand): void => {
  try {
    players[players.length - 1]?.[command]();
  } catch {
    // The button did nothing this time.
  }
};

/** Another track, play or pause, or another list: the widget shows it at once. */
export function musicWidgetChanged(): void {
  tell(true);
}

/**
 * The track moved on. Call as often as the player reports its place: the
 * widget is told a few times a minute. Not a timer, which stops in the
 * background on Android.
 */
export function musicWidgetMoved(): void {
  if (Date.now() - toldAt >= MOVE_EVERY_MS) tell(false);
}

/** A player opened. Returns what to call when it closes. */
export function registerMusicPlayer(player: MusicWidgetPlayer): () => void {
  players.push(player);
  // Two songs at once would be noise: the widget's own small player stops.
  stopAssistantWidgetMusic();
  if (!stopListening) stopListening = onAssistantWidgetMusic(pressed);
  tell(true);
  return () => {
    const at = players.lastIndexOf(player);
    if (at < 0) return;
    const wasOnTop = at === players.length - 1;
    players.splice(at, 1);
    if (players.length) {
      if (wasOnTop) tell(true);
      return;
    }
    stopListening?.();
    stopListening = null;
    if (!signedIn) return;
    // Nobody takes the buttons now: where it stopped, for the phone to go on from.
    try {
      const last = musicWidgetJson(player.now(), false);
      if (last) setAssistantWidgetMusic(last);
    } catch {
      // The widget keeps what it has.
    }
  };
}

/**
 * For a player: takes the widget's buttons while `active`, and tells the
 * widget when the track, play or pause, or the list changes. `player` may be
 * a new object on every render; nothing is registered again for that.
 */
export function useMusicWidgetPlayer(
  active: boolean,
  player: MusicWidgetPlayer,
  track: string,
  playing: boolean,
  list: unknown,
): void {
  const latest = useRef(player);
  latest.current = player;
  useEffect(() => {
    if (!active) return undefined;
    return registerMusicPlayer({
      now: () => latest.current.now(),
      toggle: () => latest.current.toggle(),
      next: () => latest.current.next(),
      prev: () => latest.current.prev(),
    });
  }, [active]);
  useEffect(() => {
    if (active) musicWidgetChanged();
  }, [active, track, playing, list]);
}

/** Nobody signed in: the widget gets nothing, and what it had is taken away. */
export function setMusicWidgetSignedIn(yes: boolean): void {
  signedIn = yes;
  if (yes) tell(true);
  else setAssistantWidgetMusic('');
}

type Own = { id: string; position: number; at: number; playing: boolean };

/** Reads how far the widget's own player got: { id, index, position, at }. */
export function readWidgetProgress(json: string | null): Own | null {
  try {
    const own = json ? JSON.parse(json) : null;
    if (!own || typeof own !== 'object') return null;
    const { id, position, at } = own;
    if (typeof id !== 'string' || !id || id.length > 500) return null;
    if (typeof at !== 'number' || !Number.isFinite(at) || at <= 0) return null;
    return {
      id,
      position: typeof position === 'number' && Number.isFinite(position) ? Math.max(0, position) : 0,
      at,
      playing: own.playing === true,
    };
  } catch {
    return null;
  }
}

const takeOver = async (): Promise<void> => {
  stopAssistantWidgetMusic();
  const own = readWidgetProgress(await takeAssistantWidgetMusic());
  if (!own) return;
  try {
    const [saved, queue] = await Promise.all([loadPlaybackState(), loadPlayQueue()]);
    if (own.at <= (saved?.savedAt || 0)) return;
    let queueIndex = queue.findIndex(item => item.queueId === own.id);
    let track: { queueId: string; videoId: string; url: string } | undefined = queue[queueIndex];
    if (!track && !queue.length) {
      // Without a queue the Media Player plays its library, each under its own id.
      const lists = await Promise.all([
        getCachedWatchPlaylist(),
        getCachedSavedPlaylist(),
        loadCustomPlaylist(),
      ]);
      const video = lists.flatMap(list => list || []).find(item => item.id === own.id);
      if (video) track = { queueId: video.id, videoId: video.id, url: video.url };
    }
    // A track of another list (the pop-out's): the app's place stays.
    if (!track) return;
    if (queueIndex < 0) queueIndex = saved?.queueIndex ?? 0;
    await savePlaybackState({
      queueId: track.queueId,
      videoId: track.videoId,
      url: track.url,
      queueIndex,
      currentVideoIndex: saved?.currentVideoIndex ?? 0,
      playPass: 1,
      positionSeconds: own.position,
      isPlaying: own.playing,
      isLooping: saved?.isLooping ?? false,
    });
  } catch {
    // The Media Player then starts where it had stopped itself.
  }
};

/**
 * Android: the app's player takes over from the widget's own small one. That
 * one stops, and when it got further than the app's player had, the place it
 * reached is saved as the app's, so the Media Player goes on from there. Call
 * before the saved place is read.
 */
export function takeOverFromMusicWidget(): Promise<void> {
  return new Promise(resolve => {
    const timer = setTimeout(resolve, TAKE_OVER_WAIT_MS);
    const done = () => {
      clearTimeout(timer);
      resolve();
    };
    takeOver().then(done, done);
  });
}
