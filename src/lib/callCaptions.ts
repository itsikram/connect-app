import AsyncStorage from '@react-native-async-storage/async-storage';
import config from './config';

/*
 * Live captions of the other person in a call.
 *
 * The call page (lib/agoraWebHtml.ts, command 'captions') taps the other
 * person's audio as it plays it and posts it here as 16 kHz 16-bit PCM in
 * base64 ('caption-audio', routed by AgoraWebEngine). This sends it to the
 * speech server (/ws/speech, Bangla and English) and hands back the words.
 * No second microphone is opened: Agora keeps the call's microphone, and the
 * other person needs nothing new on their side.
 */

export const CALL_CAPTIONS_PREF_KEY = '@connect/call-captions';

export type CaptionStatus = 'connecting' | 'on' | 'reconnecting' | 'failed' | 'off';

type AudioListener = (base64: string) => void;
const audioListeners = new Set<AudioListener>();

/** The call page's audio of the other person (base64 16 kHz PCM). */
export function emitCaptionAudio(data: unknown) {
  if (typeof data !== 'string' || !data) return;
  audioListeners.forEach(listener => {
    try {
      listener(data);
    } catch {
      // one listener failing must not stop the others
    }
  });
}

export function onCaptionAudio(listener: AudioListener) {
  audioListeners.add(listener);
  return () => {
    audioListeners.delete(listener);
  };
}

const SAMPLE_RATE = 16000;
// Their audio stopped (muted, reconnecting): keep the speech service fed with
// silence, or Deepgram closes an idle stream after about 10 s.
const SILENCE_AFTER_MS = 600;
const SILENCE_EVERY_MS = 250;
// 3996 samples (about 250 ms) of 16-bit silence: 7992 zero bytes in base64.
const SILENCE_BASE64 = 'A'.repeat((7992 / 3) * 4);
// Audio messages kept while the socket connects (about 5 s).
const MAX_QUEUED = 20;
const SOCKET_TIMEOUT_MS = 8000;
const RETRY_DELAYS_MS = [1000, 2000, 4000, 8000, 15000];
// A connection that lasted this long was working: count retries anew.
const HEALTHY_CONNECTION_MS = 60000;

export const speechSocketUrl = (token: string) => {
  const base = String(config.SOCKET_BASE_URL || '').replace(/\/+$/, '');
  const url = new URL(base);
  url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
  url.pathname = '/ws/speech';
  const cleanToken = String(token || '').replace(/^Bearer\s+/i, '');
  if (cleanToken) url.searchParams.set('token', cleanToken);
  return url.toString();
};

const openSocket = (url: string, onCreate: (ws: WebSocket) => void) =>
  new Promise<WebSocket>((resolve, reject) => {
    const ws = new WebSocket(url);
    onCreate(ws);
    const cleanup = () => {
      clearTimeout(timer);
      ws.onopen = null;
      ws.onerror = null;
      ws.onclose = null;
    };
    const fail = (message: string) => {
      cleanup();
      try {
        ws.close();
      } catch {
        // ignore
      }
      reject(new Error(message));
    };
    const timer = setTimeout(() => fail('Speech socket timed out'), SOCKET_TIMEOUT_MS);
    ws.onopen = () => {
      cleanup();
      resolve(ws);
    };
    ws.onerror = () => fail('Speech socket failed');
    ws.onclose = () => fail('Speech socket closed');
  });

type Options = {
  /** The app language: only decides near ties between Bangla and English. */
  hint?: 'bn' | 'en';
  onPartial?: (text: string) => void;
  onFinal?: (text: string) => void;
  onStatus?: (status: CaptionStatus) => void;
  /** Tests: where the sign-in token comes from. */
  getToken?: () => Promise<string | null>;
};

export function createCallCaptions({ hint = 'en', onPartial, onFinal, onStatus, getToken }: Options = {}) {
  let running = false;
  let ws: WebSocket | null = null;
  // Still connecting: closed straight away if captions are turned off.
  let connecting: WebSocket | null = null;
  let openedAt = 0;
  let retries = 0;
  let retryTimer: ReturnType<typeof setTimeout> | null = null;
  let silenceTimer: ReturnType<typeof setInterval> | null = null;
  let unsubscribe: (() => void) | null = null;
  let lastAudioAt = 0;
  let queue: string[] = [];

  const setStatus = (status: CaptionStatus) => {
    try {
      onStatus?.(status);
    } catch {
      // ignore
    }
  };

  const sendAudio = (data: string) => {
    if (ws && ws.readyState === WebSocket.OPEN) {
      try {
        ws.send(JSON.stringify({ type: 'audio', data }));
      } catch {
        // the close handler reconnects
      }
      return;
    }
    queue.push(data);
    if (queue.length > MAX_QUEUED) queue.shift();
  };

  const onAudio = (data: string) => {
    if (!running) return;
    lastAudioAt = Date.now();
    sendAudio(data);
  };

  const fillSilence = () => {
    if (!running || !ws || ws.readyState !== WebSocket.OPEN) return;
    if (Date.now() - lastAudioAt < SILENCE_AFTER_MS) return;
    sendAudio(SILENCE_BASE64);
  };

  const stopTimers = () => {
    if (retryTimer) clearTimeout(retryTimer);
    if (silenceTimer) clearInterval(silenceTimer);
    retryTimer = null;
    silenceTimer = null;
  };

  const closeSocket = () => {
    const socket = ws;
    ws = null;
    if (!socket) return;
    socket.onmessage = null;
    socket.onclose = null;
    socket.onerror = null;
    try {
      if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify({ type: 'stop' }));
    } catch {
      // ignore
    }
    try {
      socket.close();
    } catch {
      // ignore
    }
  };

  let connect: () => Promise<void> = async () => {};

  const scheduleRetry = () => {
    if (!running || retryTimer) return;
    if (openedAt && Date.now() - openedAt >= HEALTHY_CONNECTION_MS) retries = 0;
    openedAt = 0;
    if (retries >= RETRY_DELAYS_MS.length) {
      running = false;
      stopTimers();
      unsubscribe?.();
      unsubscribe = null;
      setStatus('failed');
      return;
    }
    setStatus('reconnecting');
    retryTimer = setTimeout(() => {
      retryTimer = null;
      connect();
    }, RETRY_DELAYS_MS[retries]);
    retries += 1;
  };

  const handleMessage = (socket: WebSocket) => (event: { data?: unknown }) => {
    if (!running || socket !== ws) return;
    let payload: any;
    try {
      payload = JSON.parse(String(event?.data ?? ''));
    } catch {
      return;
    }
    if (payload?.type === 'partial') {
      const text = String(payload.text || '').trim();
      if (text) {
        retries = 0;
        onPartial?.(text);
      }
    } else if (payload?.type === 'final') {
      const text = String(payload.text || '').trim();
      if (text) {
        retries = 0;
        onFinal?.(text);
      } else {
        onPartial?.('');
      }
    } else if (payload?.type === 'error') {
      // The server gave this recording up: start a new one.
      closeSocket();
      scheduleRetry();
    }
  };

  connect = async () => {
    if (!running) return;
    setStatus(retries ? 'reconnecting' : 'connecting');
    let socket: WebSocket | null = null;
    let created: WebSocket | null = null;
    try {
      const token = getToken ? await getToken() : await AsyncStorage.getItem('authToken');
      if (!running) return;
      socket = await openSocket(speechSocketUrl(token || ''), next => {
        created = next;
        connecting = next;
      });
    } catch {
      socket = null;
    }
    if (connecting === created) connecting = null;
    if (!running) {
      try {
        socket?.close();
      } catch {
        // ignore
      }
      return;
    }
    if (!socket) {
      scheduleRetry();
      return;
    }
    ws = socket;
    openedAt = Date.now();
    socket.onmessage = handleMessage(socket);
    socket.onerror = () => {};
    socket.onclose = () => {
      if (ws !== socket) return;
      ws = null;
      scheduleRetry();
    };
    socket.send(JSON.stringify({
      type: 'start',
      language: 'auto',
      hint,
      mimeType: 'audio/l16',
      encoding: 'linear16',
      sampleRate: SAMPLE_RATE,
    }));
    const early = queue;
    queue = [];
    early.forEach(data => socket?.send(JSON.stringify({ type: 'audio', data })));
    setStatus('on');
  };

  return {
    start() {
      if (running) return;
      running = true;
      retries = 0;
      lastAudioAt = 0;
      unsubscribe = onCaptionAudio(onAudio);
      silenceTimer = setInterval(fillSilence, SILENCE_EVERY_MS);
      connect();
    },
    stop() {
      const wasRunning = running;
      running = false;
      stopTimers();
      unsubscribe?.();
      unsubscribe = null;
      closeSocket();
      if (connecting) {
        try {
          connecting.close();
        } catch {
          // ignore
        }
        connecting = null;
      }
      queue = [];
      if (wasRunning) setStatus('off');
    },
    isRunning: () => running,
  };
}
