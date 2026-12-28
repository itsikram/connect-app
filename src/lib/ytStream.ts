/**
 * A YouTube video plays at once, as a stream, while its file is still on the
 * way (YouTube -> our storage -> this phone). The server gives a link that
 * plays the video through it (server: services/ytStreamService.js); the phone
 * never talks to YouTube itself.
 *
 * A link is asked for once per video and kind (its sound alone, or with the
 * picture) and kept until it ends. When the server has no stream for a video,
 * or is an older one that knows no streams, the answer is "none": the song then
 * waits for its download, exactly as it did before there were streams.
 */
import { useEffect, useState } from 'react';
import NetInfo from '@react-native-community/netinfo';
import api from './api';
import { extractYouTubeVideoId } from './ytDownload';

type Link = { uri: string; expiresAt: number };
type State =
  | { kind: 'loading' }
  // `brokeAt`: when the link before this one stopped playing (0: never).
  | { kind: 'ready'; link: Link; brokeAt: number }
  // `network`: there was no answer, which a connection that is back may cure.
  | { kind: 'none'; until: number; network: boolean };

const YOUTUBE_SITE = /^https?:\/\/([\w-]+\.)*(youtube\.com|youtu\.be|youtube-nocookie\.com)\//i;
// Sound-only entries carry this mark (utils/videoPlayerLibrary.ts).
const AUDIO_MARK = '#audio';

// How long "no" from the server stands, and how long no answer at all does.
const NO_STREAM_MS = 10 * 60 * 1000;
const NO_ANSWER_MS = 30 * 1000;
// A new link that breaks this soon after the one before it is the same fault.
const SAME_FAULT_MS = 2 * 60 * 1000;
// A link this close to its end is not started any more.
const END_MARGIN_MS = 30 * 1000;
// Finding a stream takes the server a few seconds, more when it is busy.
const ANSWER_TIMEOUT_MS = 40 * 1000;

const states = new Map<string, State>();
const listeners = new Set<() => void>();
let online = true;
let listening = false;
// Whether the server gives streams at all: not known until it has answered.
let serverHasStreams: boolean | null = null;
let serverAskedAgainAt = 0;

const tell = () => listeners.forEach((listener) => listener());

function keyOf(url: string | undefined, audioOnly: boolean): string | null {
  if (!url || !YOUTUBE_SITE.test(url)) return null;
  const id = extractYouTubeVideoId(url);
  if (!id) return null;
  return `${id}|${audioOnly || url.endsWith(AUDIO_MARK) ? 'sound' : 'picture'}`;
}

/** A YouTube page: played as a stream from our server, never by itself. */
export const isStreamEntry = (url?: string) => keyOf(url, false) !== null;

function listen() {
  if (listening) return;
  listening = true;
  NetInfo.addEventListener((net) => {
    const next = !!net && net.isConnected !== false;
    if (next === online) return;
    online = next;
    if (online) {
      // What failed without a connection is tried again with one.
      states.forEach((state, key) => {
        if (state.kind === 'none' && state.network) states.delete(key);
      });
    }
    tell();
  });
}

const fresh = (link: Link) => link.expiresAt - END_MARGIN_MS > Date.now();

function serverSaysNo(): boolean {
  if (serverHasStreams !== false) return false;
  if (Date.now() < serverAskedAgainAt) return true;
  // Long enough ago: it may have been updated since.
  serverHasStreams = null;
  return false;
}

async function load(key: string, url: string, brokeAt: number) {
  states.set(key, { kind: 'loading' });
  let next: State;
  try {
    const response = await api.get('/yt-download/stream-link', {
      params: { url: url.split('#')[0], audio: key.endsWith('|sound') ? '1' : '0' },
      timeout: ANSWER_TIMEOUT_MS,
    });
    const data = response?.data || {};
    const uri = typeof data.stream_url === 'string' && /^https?:\/\//i.test(data.stream_url) ? data.stream_url : '';
    if (uri) {
      serverHasStreams = true;
      next = {
        kind: 'ready',
        link: { uri, expiresAt: Number(data.expires_at) || Date.now() + 60 * 60 * 1000 },
        brokeAt,
      };
    } else {
      // An answer without a link: a server that knows no streams.
      serverHasStreams = false;
      serverAskedAgainAt = Date.now() + NO_STREAM_MS;
      next = { kind: 'none', until: serverAskedAgainAt, network: false };
    }
  } catch (error: any) {
    const status = Number(error?.response?.status) || 0;
    const noStream = error?.response?.data?.code === 'no_stream';
    if (status === 404 && noStream) {
      // This video has none (live, private, removed); the server itself is fine.
      serverHasStreams = true;
      next = { kind: 'none', until: Date.now() + NO_STREAM_MS, network: false };
    } else if (status >= 400 && status < 500 && status !== 408 && status !== 429) {
      // No such address (an older server), streams turned off, or signed out.
      serverHasStreams = false;
      serverAskedAgainAt = Date.now() + NO_STREAM_MS;
      next = { kind: 'none', until: serverAskedAgainAt, network: false };
    } else {
      // No answer, or a server in trouble: soon tried again.
      next = { kind: 'none', until: Date.now() + NO_ANSWER_MS, network: true };
      const timer: any = setTimeout(tell, NO_ANSWER_MS + 100);
      timer?.unref?.();
    }
  }
  // Forgotten while it was asked for: the answer is not wanted any more.
  if (states.get(key)?.kind !== 'loading') return;
  states.set(key, next);
  tell();
}

/** The stream of a YouTube page, when there is a link that can be started. */
export function streamOf(url: string | undefined, audioOnly: boolean): string | null {
  const key = keyOf(url, audioOnly);
  const state = key ? states.get(key) : undefined;
  return state?.kind === 'ready' && fresh(state.link) ? state.link.uri : null;
}

/**
 * Whether a YouTube page can be played as a stream: its link is here or asked
 * for, or the server is known to give them. Until the server has answered once
 * only what was asked for counts, so nothing is promised that an older server
 * cannot keep.
 */
export function canStream(url: string | undefined, audioOnly: boolean): boolean {
  const key = keyOf(url, audioOnly);
  if (!key) return false;
  const state = states.get(key);
  if (state?.kind === 'loading') return true;
  if (state?.kind === 'ready') return fresh(state.link) || (online && !serverSaysNo());
  if (state?.kind === 'none' && state.until > Date.now()) return false;
  return online && serverHasStreams === true;
}

/** Asks for the stream of a YouTube page, unless that is done or pointless. */
export function wantStream(url: string | undefined, audioOnly: boolean) {
  const key = keyOf(url, audioOnly);
  if (!key || !url) return;
  listen();
  const state = states.get(key);
  if (state?.kind === 'loading') return;
  if (state?.kind === 'ready' && fresh(state.link)) return;
  if (state?.kind === 'none' && state.until > Date.now()) return;
  if (!online || serverSaysNo()) return;
  load(key, url, state?.kind === 'ready' ? state.brokeAt : 0);
  tell();
}

/**
 * The player could not go on with this stream. Once, a new link is asked for
 * (what YouTube gave may have ended); when that breaks as well, the song waits
 * for its file.
 */
export function streamBroke(url: string | undefined, audioOnly: boolean, uri: string) {
  const key = keyOf(url, audioOnly);
  const state = key ? states.get(key) : undefined;
  if (!key || !url || state?.kind !== 'ready' || state.link.uri !== uri) return;
  const now = Date.now();
  if (now - state.brokeAt < SAME_FAULT_MS) {
    states.set(key, { kind: 'none', until: now + NO_STREAM_MS, network: false });
  } else if (online) {
    load(key, url, now);
  } else {
    states.set(key, { kind: 'none', until: now + NO_ANSWER_MS, network: true });
  }
  tell();
}

/** Counts up whenever a stream arrives or goes, to draw the screen again. */
export function useStreamChanges(): number {
  const [changes, setChanges] = useState(0);
  useEffect(() => {
    const listener = () => setChanges((count) => count + 1);
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  }, []);
  return changes;
}

/**
 * The stream of the YouTube page that is to play now; asked for when it is not
 * here. Undefined while it is on its way, and when there is none.
 */
export function useStreamUri(url: string | undefined, audioOnly: boolean): string | undefined {
  useStreamChanges();
  // On every draw: a link that has ended is asked for again. Costs nothing
  // while there is one.
  useEffect(() => {
    if (url) wantStream(url, audioOnly);
  });
  return streamOf(url, audioOnly) || undefined;
}
