import { useCallback, useEffect, useRef, useState } from 'react';
import { DeviceEventEmitter, Platform } from 'react-native';
import {
  Audio,
  InterruptionModeAndroid,
  InterruptionModeIOS,
} from '../lib/avCompat';
import * as FileSystem from 'expo-file-system/legacy';
import AsyncStorage from '@react-native-async-storage/async-storage';
import config from '../lib/config';
import { useSettings } from '../contexts/SettingsContext';
import { isCallBusy } from '../lib/callSession';
import { isWalkieActive } from '../lib/walkieSession';
import { useMicBusy } from '../lib/micSession';

const TARGET_SAMPLE_RATE = 16000;
const STREAM_POLL_MS = 80;
const STREAM_GROW_WAIT_MS = 650;
const CHUNK_DURATION_MS = Platform.OS === 'ios' ? 240 : 300;
const SOCKET_TIMEOUT_MS = 8000;
const READY_TIMEOUT_MS = 1800;
const FINAL_FLUSH_MS = 320;
const PING_INTERVAL_MS = 15000;
const MIN_PCM_BYTES = 320;
const MIN_AAC_BYTES = 64;
// After "stop" the server sends the checked text of the last sentence,
// normally within a second; wait this long for it before closing.
const REFINED_FINAL_WAIT_MS = 4500;
// iOS: a recording whose file has not grown for this long has been stopped
// under us (see restoreChatPlaybackAudioMode); it is started again.
const RECORDER_STALL_MS = 2000;
const MAX_RECORDER_REVIVALS = 3;
const REVIVAL_SETTLED_MS = 6000;

type ActiveTranscription = {
  token: object;
  stop: (opts?: { discard?: boolean }) => Promise<void>;
};

let activeTranscription: ActiveTranscription | null = null;

type TranscribeHandlers = {
  // refined: the server's checked text, which marks the end of a sentence.
  onFinal?: (text: string, meta?: { refined: boolean }) => void;
  onInterim?: (text: string) => void;
  /** true while the server checks an unclear sentence again, false after. */
  onRefining?: (active: boolean) => void;
  // Agora owns the audio session during calls; do not reconfigure it.
  preserveAudioSession?: boolean;
  captureEnabled?: boolean;
};

export async function setChatRecordingAudioMode() {
  await Audio.setAudioModeAsync({
    allowsRecordingIOS: true,
    playsInSilentModeIOS: true,
    staysActiveInBackground: false,
    interruptionModeIOS: InterruptionModeIOS.DoNotMix,
    interruptionModeAndroid: InterruptionModeAndroid.DoNotMix,
    shouldDuckAndroid: true,
    playThroughEarpieceAndroid: false,
  });
}

/** True while some live transcription holds the microphone. */
export const isLiveTranscriptionActive = () => activeTranscription !== null;

/**
 * Ends the live transcription that holds the microphone, if any (the AI
 * agent listening, voice typing). A voice message calls this first: its
 * words are for the friend, not a command or text for someone else.
 */
export const stopLiveTranscription = async () => {
  const current = activeTranscription;
  if (!current) return;
  try {
    await current.stop({ discard: true });
  } catch {
    /* ignore */
  }
};

export async function restoreChatPlaybackAudioMode() {
  // iOS stops every running recorder, without a word, the moment recording
  // is switched off. A late "back to playback" (from a transcriber that had
  // already been replaced, a second AI agent, a sound about to play) left
  // the screen saying "Listening…" over a dead microphone. Whoever holds the
  // microphone switches back itself when it stops.
  if (activeTranscription) return;
  try {
    await Audio.setAudioModeAsync({
      allowsRecordingIOS: false,
      playsInSilentModeIOS: true,
      staysActiveInBackground: false,
      interruptionModeIOS: InterruptionModeIOS.DuckOthers,
      interruptionModeAndroid: InterruptionModeAndroid.DuckOthers,
      shouldDuckAndroid: true,
      playThroughEarpieceAndroid: false,
    });
  } catch {
    // ignore
  }
}

export async function requestChatMicPermission(): Promise<boolean> {
  try {
    const current = await Audio.getPermissionsAsync();
    if (current.granted) return true;
    const next = await Audio.requestPermissionsAsync();
    return next.granted;
  } catch {
    return false;
  }
}

const toDeepgramLang = (langCode?: string) => {
  const normalized = String(langCode || '').trim();
  if (!normalized || normalized.toLowerCase() === 'auto') return 'auto';
  return normalized.toLowerCase().startsWith('bn') ? 'bn' : 'en-US';
};

const usePcmStream = () => Platform.OS === 'ios';

const speechSocketUrl = (token: string) => {
  const base = String(config.SOCKET_BASE_URL || '').replace(/\/+$/, '');
  const url = new URL(base);
  url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
  url.pathname = '/ws/speech';
  const cleanToken = String(token || '').replace(/^Bearer\s+/i, '');
  if (cleanToken) url.searchParams.set('token', cleanToken);
  return url.toString();
};

const openSpeechSocket = (socketUrl: string, onMessage: (event: any) => void) =>
  new Promise<WebSocket>((resolve, reject) => {
    const ws = new WebSocket(socketUrl);
    ws.binaryType = 'arraybuffer';
    ws.onmessage = onMessage;
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      cleanup();
      try {
        ws.close();
      } catch {
        /* ignore */
      }
      reject(new Error('Speech socket connection timed out'));
    }, SOCKET_TIMEOUT_MS);
    const cleanup = () => {
      clearTimeout(timer);
    };
    ws.onopen = () => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve(ws);
    };
    ws.onerror = () => {
      if (settled) return;
      settled = true;
      cleanup();
      try {
        ws.close();
      } catch {
        /* ignore */
      }
      reject(new Error('Unable to connect to speech server'));
    };
  });

const base64ToBytes = (base64: string) => {
  const binary = globalThis.atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
};

const bytesToBase64 = (bytes: Uint8Array) => {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return globalThis.btoa(binary);
};

const stripWavHeader = (bytes: Uint8Array) => {
  if (bytes.length < 44) return bytes;
  const isRiff =
    bytes[0] === 82 && bytes[1] === 73 && bytes[2] === 70 && bytes[3] === 70;
  const isWave =
    bytes[8] === 87 && bytes[9] === 65 && bytes[10] === 86 && bytes[11] === 69;
  if (!isRiff || !isWave) return bytes;
  for (let i = 12; i < bytes.length - 8; i += 1) {
    if (
      bytes[i] === 100 &&
      bytes[i + 1] === 97 &&
      bytes[i + 2] === 116 &&
      bytes[i + 3] === 97
    ) {
      const dataSize =
        bytes[i + 4] |
        (bytes[i + 5] << 8) |
        (bytes[i + 6] << 16) |
        (bytes[i + 7] << 24);
      const start = i + 8;
      const end = Math.min(
        bytes.length,
        start + Math.max(0, dataSize || bytes.length - start),
      );
      return bytes.subarray(start, end);
    }
  }
  return bytes.subarray(44);
};

const PCM_RECORDING_OPTIONS: Audio.RecordingOptions = {
  isMeteringEnabled: false,
  android: {
    extension: '.aac',
    outputFormat: Audio.AndroidOutputFormat.AAC_ADTS,
    audioEncoder: Audio.AndroidAudioEncoder.AAC,
    sampleRate: TARGET_SAMPLE_RATE,
    numberOfChannels: 1,
    bitRate: 96000,
  },
  ios: {
    extension: '.wav',
    audioQuality: Audio.IOSAudioQuality.HIGH,
    outputFormat: Audio.IOSOutputFormat.LINEARPCM,
    sampleRate: TARGET_SAMPLE_RATE,
    numberOfChannels: 1,
    bitRate: 256000,
    linearPCMBitDepth: 16,
    linearPCMIsBigEndian: false,
    linearPCMIsFloat: false,
  },
  web: {
    mimeType: 'audio/wav',
    bitsPerSecond: 128000,
  },
};

const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

const normalizeSpeechText = (value: string) =>
  String(value || '')
    .replace(/\s+/g, ' ')
    .trim();

const isSameSpeechText = (a: string, b: string) =>
  normalizeSpeechText(a).toLowerCase() === normalizeSpeechText(b).toLowerCase();

export const mergeTranscriptText = (previous = '', incoming = '') => {
  const prev = normalizeSpeechText(previous);
  const next = normalizeSpeechText(incoming);
  if (!prev) return next;
  if (!next) return prev;

  const prevLower = prev.toLowerCase();
  const nextLower = next.toLowerCase();
  if (nextLower === prevLower || prevLower.endsWith(nextLower)) return prev;
  if (nextLower.startsWith(prevLower)) return next;
  if (prevLower.includes(nextLower)) return prev;

  const prevWords = prev.split(' ');
  const nextWords = next.split(' ');
  const maxOverlap = Math.min(prevWords.length, nextWords.length);
  for (let size = maxOverlap; size > 0; size -= 1) {
    if (
      prevWords.slice(-size).join(' ').toLowerCase() ===
      nextWords.slice(0, size).join(' ').toLowerCase()
    ) {
      return `${prev} ${nextWords.slice(size).join(' ')}`.trim();
    }
  }
  return `${prev} ${next}`.trim();
};

const getFileSize = async (uri: string) => {
  try {
    const info = await FileSystem.getInfoAsync(uri);
    if (info.exists && 'size' in info && typeof info.size === 'number') {
      return info.size;
    }
  } catch {
    /* ignore */
  }
  return 0;
};

const sliceBytesToBase64 = (
  bytes: Uint8Array,
  position: number,
  length: number,
) => {
  if (position >= bytes.length || length <= 0) return '';
  return bytesToBase64(
    bytes.subarray(position, Math.min(bytes.length, position + length)),
  );
};

const readFileSlice = async (uri: string, position: number, length: number) => {
  if (length <= 0) return '';

  try {
    const ranged = await FileSystem.readAsStringAsync(uri, {
      encoding: FileSystem.EncodingType.Base64,
      position,
      length,
    });
    if (ranged) {
      const decoded = base64ToBytes(ranged);
      // Honored the byte range.
      if (decoded.length > 0 && decoded.length <= length + 16) {
        return ranged;
      }
      // Some platforms ignore position/length and return the whole file.
      if (decoded.length >= position + Math.min(length, 1)) {
        return sliceBytesToBase64(decoded, position, length);
      }
      if (decoded.length > length) {
        return bytesToBase64(decoded.subarray(0, length));
      }
    }
  } catch {
    /* fall through to a full read */
  }

  try {
    const all = await FileSystem.readAsStringAsync(uri, {
      encoding: FileSystem.EncodingType.Base64,
    });
    return sliceBytesToBase64(base64ToBytes(all), position, length);
  } catch {
    return '';
  }
};

export default function useComposerLiveTranscribe({
  onFinal,
  onInterim,
  onRefining,
  preserveAudioSession = false,
  captureEnabled = true,
}: TranscribeHandlers = {}) {
  const { settings } = useSettings();
  const [listening, setListening] = useState(false);
  // The walkie-talkie does not join by itself into voice typing.
  useMicBusy('voice-typing', listening);
  const onFinalRef = useRef(onFinal);
  const onInterimRef = useRef(onInterim);
  const wantListenRef = useRef(false);
  const wsRef = useRef<WebSocket | null>(null);
  const recordingRef = useRef<Audio.Recording | null>(null);
  const loopPromiseRef = useRef<Promise<void> | null>(null);
  const sessionStartedRef = useRef(false);
  const readyResolverRef = useRef<(() => void) | null>(null);
  const pingTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const ignoreResultsRef = useRef(false);
  const usedStreamRef = useRef(false);
  const languageRef = useRef('auto');
  const lastPartialRef = useRef('');
  const lastFinalRef = useRef('');
  const ownerTokenRef = useRef<object | null>(null);
  // The server sends a checked text for each sentence.
  const refineRef = useRef(false);
  const finalWaiterRef = useRef<(() => void) | null>(null);
  // start() and stop() of one transcriber run one after another: the end of
  // an unfinished stop() used to close the recording and the socket of the
  // start() that followed it.
  const opChainRef = useRef<Promise<unknown>>(Promise.resolve());
  const stopCallsRef = useRef(0);
  const abortStartRef = useRef<(() => void) | null>(null);

  onFinalRef.current = onFinal;
  onInterimRef.current = onInterim;
  const onRefiningRef = useRef(onRefining);
  onRefiningRef.current = onRefining;

  const clearPing = useCallback(() => {
    if (pingTimerRef.current) {
      clearInterval(pingTimerRef.current);
      pingTimerRef.current = null;
    }
  }, []);

  const stopCurrentRecording = useCallback(async () => {
    const recording = recordingRef.current;
    recordingRef.current = null;
    if (!recording) return null;
    try {
      await recording.stopAndUnloadAsync();
    } catch {
      try {
        await recording.stopAndUnloadAsync();
      } catch {
        /* ignore */
      }
    }
    try {
      return recording.getURI();
    } catch {
      return null;
    }
  }, []);

  const sendJson = useCallback((payload: Record<string, unknown>) => {
    const ws = wsRef.current;
    if (!ws || ws.readyState !== WebSocket.OPEN) return false;
    try {
      ws.send(JSON.stringify(payload));
      return true;
    } catch {
      return false;
    }
  }, []);

  const sendAudioBytes = useCallback(
    (bytes: Uint8Array) => {
      if (!bytes.length) return false;
      const ws = wsRef.current;
      if (!ws || ws.readyState !== WebSocket.OPEN) return false;
      try {
        const buffer =
          bytes.byteOffset === 0 && bytes.byteLength === bytes.buffer.byteLength
            ? bytes.buffer
            : bytes.buffer.slice(
                bytes.byteOffset,
                bytes.byteOffset + bytes.byteLength,
              );
        ws.send(buffer as ArrayBuffer);
        return true;
      } catch {
        return sendJson({
          type: 'audio',
          data: bytesToBase64(bytes),
        });
      }
    },
    [sendJson],
  );

  const closeSocket = useCallback(() => {
    const ws = wsRef.current;
    wsRef.current = null;
    sessionStartedRef.current = false;
    readyResolverRef.current = null;
    clearPing();
    if (!ws) return;
    try {
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ type: 'stop' }));
      }
    } catch {
      /* ignore */
    }
    try {
      ws.close();
    } catch {
      /* ignore */
    }
  }, [clearPing]);

  const isTerminalSpeechResult = useCallback((payload: any) => {
    if (payload?.type === 'utterance-end') return true;
    if (payload?.type !== 'final') return false;

    const explicitFlag =
      payload.isFinal ??
      payload.is_final ??
      payload.final ??
      payload.speechFinal ??
      payload.speech_final;
    if (typeof explicitFlag === 'boolean') return explicitFlag;

    const reason = String(payload.reason || payload.status || '').toLowerCase();
    if (
      reason.includes('utterance') ||
      reason.includes('final') ||
      reason.includes('end')
    ) {
      return true;
    }

    return false;
  }, []);

  const handleSocketMessage = useCallback(
    (event: any) => {
      let payload: any;
      try {
        payload = JSON.parse(typeof event.data === 'string' ? event.data : '');
      } catch {
        return;
      }
      if (payload?.type === 'ready') {
        refineRef.current = payload.refine === true;
        readyResolverRef.current?.();
        readyResolverRef.current = null;
        return;
      }
      if (payload?.type === 'error') {
        wantListenRef.current = false;
        setListening(false);
        return;
      }
      if (payload?.type === 'status' && payload.message === 'refining') {
        if (!ignoreResultsRef.current) onRefiningRef.current?.(true);
        return;
      }
      if (payload?.type === 'final') onRefiningRef.current?.(false);
      if (payload?.type === 'final' && payload.done) {
        const waiter = finalWaiterRef.current;
        finalWaiterRef.current = null;
        // Resolve after this final has been delivered below.
        if (waiter) setTimeout(waiter, 0);
      }
      if (ignoreResultsRef.current) return;

      const emitFinal = (text: string) => {
        const finalText = normalizeSpeechText(text);
        if (!finalText) return;
        if (isSameSpeechText(finalText, lastFinalRef.current)) return;
        lastFinalRef.current = finalText;
        lastPartialRef.current = '';
        onFinalRef.current?.(finalText, { refined: refineRef.current });
      };

      if (payload?.type === 'partial') {
        const partial = normalizeSpeechText(payload.text || '');
        if (!partial) return;
        lastPartialRef.current = partial;
        // Partial transcripts are for live feedback only. We wait for an
        // explicit utterance-end or final flag before committing the transcript.
        onInterimRef.current?.(partial);
        return;
      }
      if (payload?.type === 'final' || payload?.type === 'utterance-end') {
        if (payload?.type === 'final' && !isTerminalSpeechResult(payload))
          return;
        // Nothing was said: the rough live text must not be used instead.
        if (payload?.empty || (refineRef.current && !payload.text)) {
          lastPartialRef.current = '';
          return;
        }
        emitFinal(payload.text || lastPartialRef.current);
      }
    },
    [isTerminalSpeechResult],
  );

  const waitForReady = useCallback(async () => {
    await Promise.race([
      new Promise<void>(resolve => {
        readyResolverRef.current = resolve;
      }),
      sleep(READY_TIMEOUT_MS),
    ]);
    readyResolverRef.current = null;
  }, []);

  const startSpeechSession = useCallback(
    (language: string) => {
      if (sessionStartedRef.current) return true;
      const pcm = usePcmStream();
      const started = sendJson({
        type: 'start',
        language,
        // Which language Auto mode prefers when a sentence could be either.
        hint: settings.language === 'bn' ? 'bn' : 'en',
        mimeType: pcm ? 'audio/l16' : 'audio/aac',
        encoding: pcm ? 'linear16' : '',
        sampleRate: TARGET_SAMPLE_RATE,
        chunkDurationMs: STREAM_POLL_MS,
      });
      if (!started) return false;
      sessionStartedRef.current = true;
      waitForReady();
      return true;
    },
    [sendJson, settings.language, waitForReady],
  );

  const sendRecordedUri = useCallback(
    async (uri: string, language: string, stripHeader: boolean) => {
      startSpeechSession(language);
      const base64 = await FileSystem.readAsStringAsync(uri, {
        encoding: FileSystem.EncodingType.Base64,
      });
      if (!base64) return;
      if (usePcmStream()) {
        const pcm = stripHeader
          ? stripWavHeader(base64ToBytes(base64))
          : base64ToBytes(base64);
        sendAudioBytes(pcm);
        return;
      }
      sendJson({
        type: 'audio',
        data: base64,
      });
    },
    [sendAudioBytes, sendJson, startSpeechSession],
  );

  const startFreshRecording = useCallback(async () => {
    const leftover = await stopCurrentRecording();
    if (leftover) {
      try {
        await FileSystem.deleteAsync(leftover, { idempotent: true });
      } catch {
        /* ignore */
      }
    }
    const recording = new Audio.Recording();
    await recording.prepareToRecordAsync(PCM_RECORDING_OPTIONS);
    recordingRef.current = recording;
    await recording.startAsync();
    return recording.getURI();
  }, [preserveAudioSession, stopCurrentRecording]);

  const streamGrowingFile = useCallback(
    async (language: string, preparedUri?: string | null) => {
      // A recording started early (while the socket connected) keeps the
      // user's first words; its file is streamed from the beginning.
      const uri = preparedUri || (await startFreshRecording());
      if (!uri) return false;

      let offset = 0;
      let headerSkipped = false;
      let grew = false;
      const startedAt = Date.now();
      const pcm = usePcmStream();
      let lastGrewAt = startedAt;
      let revivals = 0;
      let revivedAt = 0;

      while (wantListenRef.current) {
        await sleep(STREAM_POLL_MS);
        const liveUri = recordingRef.current?.getURI() || uri;
        const size = await getFileSize(liveUri);
        const minBytes =
          pcm && !headerSkipped ? 64 : pcm ? MIN_PCM_BYTES : MIN_AAC_BYTES;
        if (size > offset + minBytes) {
          grew = true;
          lastGrewAt = Date.now();
          if (revivals && lastGrewAt - revivedAt > REVIVAL_SETTLED_MS)
            revivals = 0;
          const slice = await readFileSlice(liveUri, offset, size - offset);
          offset = size;
          if (!slice) continue;
          startSpeechSession(language);
          if (pcm) {
            let bytes = base64ToBytes(slice);
            if (!headerSkipped) {
              bytes = stripWavHeader(bytes) as Uint8Array<ArrayBuffer>;
              headerSkipped = true;
            }
            if (bytes.length) sendAudioBytes(bytes);
          } else {
            sendJson({ type: 'audio', data: slice });
          }
        } else if (!grew && Date.now() - startedAt > STREAM_GROW_WAIT_MS) {
          return false;
        } else if (
          grew &&
          pcm &&
          !preserveAudioSession &&
          Date.now() - lastGrewAt > RECORDER_STALL_MS
        ) {
          // iOS: the recording stopped although nobody here stopped it (the
          // audio session was switched to playback, or the system took the
          // microphone for a moment). Take the microphone back; if that
          // keeps failing, stop listening rather than pretend to.
          if (revivals >= MAX_RECORDER_REVIVALS) {
            wantListenRef.current = false;
            break;
          }
          revivals += 1;
          try {
            await setChatRecordingAudioMode();
            if (!wantListenRef.current) break;
            await startFreshRecording();
          } catch (error) {
            if (__DEV__) console.warn('Recorder could not restart:', error);
            wantListenRef.current = false;
            break;
          }
          offset = 0;
          headerSkipped = false;
          revivedAt = Date.now();
          lastGrewAt = revivedAt;
        }
      }

      if (!grew) return false;

      const stoppedUri = await stopCurrentRecording();
      const liveUri = stoppedUri || uri;
      const size = await getFileSize(liveUri);
      if (size > offset) {
        const slice = await readFileSlice(liveUri, offset, size - offset);
        if (slice) {
          if (pcm) {
            let bytes = base64ToBytes(slice);
            if (!headerSkipped)
              bytes = stripWavHeader(bytes) as Uint8Array<ArrayBuffer>;
            if (bytes.length) sendAudioBytes(bytes);
          } else {
            sendJson({ type: 'audio', data: slice });
          }
        }
      }
      if (stoppedUri) {
        try {
          await FileSystem.deleteAsync(stoppedUri, { idempotent: true });
        } catch {
          /* ignore */
        }
      }

      return true;
    },
    [
      preserveAudioSession,
      sendAudioBytes,
      sendJson,
      startFreshRecording,
      startSpeechSession,
      stopCurrentRecording,
    ],
  );

  const streamPipelinedChunks = useCallback(
    async (language: string) => {
      // This path is taken when the first recording wrote nothing; on iOS
      // that is a recorder that was not allowed to record.
      if (!preserveAudioSession) await setChatRecordingAudioMode();
      await startFreshRecording();
      while (wantListenRef.current) {
        await sleep(CHUNK_DURATION_MS);
        const uri = await stopCurrentRecording();
        const starting = wantListenRef.current
          ? startFreshRecording()
          : Promise.resolve(null);
        if (uri) {
          sendRecordedUri(uri, language, true)
            .catch(error => {
              console.error('Live transcription chunk failed:', error);
            })
            .finally(() => {
              FileSystem.deleteAsync(uri, { idempotent: true }).catch(() => {});
            });
        }
        await starting;
      }
    },
    [
      preserveAudioSession,
      sendRecordedUri,
      startFreshRecording,
      stopCurrentRecording,
    ],
  );

  const enqueue = useCallback(<T,>(task: () => Promise<T>): Promise<T> => {
    const run = opChainRef.current.then(task, task);
    opChainRef.current = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }, []);

  const stopNow = useCallback(
    async (opts?: { discard?: boolean }) => {
      // A start that is still connecting gives up at once.
      abortStartRef.current?.();
      if (
        ownerTokenRef.current &&
        activeTranscription?.token === ownerTokenRef.current
      ) {
        activeTranscription = null;
        ownerTokenRef.current = null;
      }
      if (opts?.discard) ignoreResultsRef.current = true;
      // Armed before the mic stops so a quick last final is not missed.
      const lastFinal =
        refineRef.current &&
        !opts?.discard &&
        wantListenRef.current &&
        wsRef.current?.readyState === WebSocket.OPEN
          ? new Promise<void>(resolve => {
              finalWaiterRef.current = resolve;
            })
          : null;
      wantListenRef.current = false;
      const pendingLoop = loopPromiseRef.current;
      if (pendingLoop) {
        try {
          await pendingLoop;
        } catch {
          /* ignore */
        }
      }
      loopPromiseRef.current = null;
      const lastUri = await stopCurrentRecording();
      if (lastUri && !opts?.discard && !usedStreamRef.current) {
        try {
          await sendRecordedUri(lastUri, languageRef.current, true);
        } catch {
          /* ignore */
        }
        try {
          await FileSystem.deleteAsync(lastUri, { idempotent: true });
        } catch {
          /* ignore */
        }
      } else if (lastUri) {
        try {
          await FileSystem.deleteAsync(lastUri, { idempotent: true });
        } catch {
          /* ignore */
        }
      }
      if (wsRef.current?.readyState === WebSocket.OPEN) {
        if (lastFinal) {
          sendJson({ type: 'stop' });
          await Promise.race([lastFinal, sleep(REFINED_FINAL_WAIT_MS)]);
        } else {
          sendJson({ type: 'stop' });
          await sleep(FINAL_FLUSH_MS);
        }
      }
      finalWaiterRef.current = null;
      closeSocket();
      setListening(false);
      if (!preserveAudioSession) {
        // Skipped by itself while another transcriber holds the microphone.
        await restoreChatPlaybackAudioMode();
      }
    },
    [
      closeSocket,
      preserveAudioSession,
      sendJson,
      sendRecordedUri,
      stopCurrentRecording,
    ],
  );

  const stop = useCallback(
    (opts?: { discard?: boolean }) => {
      stopCallsRef.current += 1;
      // Do not wait behind a start that is still connecting.
      abortStartRef.current?.();
      return enqueue(() => stopNow(opts));
    },
    [enqueue, stopNow],
  );

  const startNow = useCallback(
    async (langCode?: string, options?: { skipStop?: boolean }) => {
      if (!captureEnabled) return false;
      // Agora owns the microphone during calls. Only call captions
      // explicitly opt into the shared audio session.
      if (isCallBusy() && !preserveAudioSession) return false;
      // Never beside the walkie-talkie: the friend's voice would be typed.
      if (isWalkieActive()) return false;
      // This transcriber is already listening (the caller could not know):
      // end that turn first, or the new one would be torn down with it.
      const alreadyMine =
        ownerTokenRef.current !== null &&
        activeTranscription?.token === ownerTokenRef.current;
      if (!options?.skipStop) await stopNow();
      else if (alreadyMine) await stopNow({ discard: true });
      const ownerToken = {};
      const previous = activeTranscription;
      ownerTokenRef.current = ownerToken;
      activeTranscription = { token: ownerToken, stop: stopNow };
      const stillMine = () => activeTranscription?.token === ownerToken;
      let aborted = false;
      let signalAbort: () => void = () => {};
      const abortSignal = new Promise<null>(resolve => {
        signalAbort = () => resolve(null);
      });
      const abort = () => {
        aborted = true;
        signalAbort();
      };
      /** Gives the microphone up without having started. */
      const leave = async () => {
        if (abortStartRef.current === abort) abortStartRef.current = null;
        if (stillMine()) activeTranscription = null;
        if (ownerTokenRef.current === ownerToken) ownerTokenRef.current = null;
        // The transcriber replaced above could not switch the audio session
        // back while this one held the microphone.
        if (!preserveAudioSession) await restoreChatPlaybackAudioMode();
      };
      if (previous && previous.token !== ownerToken) {
        await previous.stop({ discard: true });
      }
      abortStartRef.current = abort;
      ignoreResultsRef.current = false;
      refineRef.current = false;
      lastPartialRef.current = '';
      lastFinalRef.current = '';
      const granted = await requestChatMicPermission();
      if (!granted || aborted || !stillMine()) {
        await leave();
        return false;
      }

      let earlyRecording: Promise<string | null> | null = null;
      try {
        const [, storedToken] = await Promise.all([
          preserveAudioSession ? Promise.resolve() : setChatRecordingAudioMode(),
          AsyncStorage.getItem('authToken'),
        ]);
        // Start capturing immediately, in parallel with connecting to the
        // speech server, so nothing said right after the tap is lost. The
        // recorded file is streamed from its start once the socket is open.
        wantListenRef.current = true;
        earlyRecording = startFreshRecording().catch(error => {
          if (__DEV__) console.warn('Early recording failed:', error);
          return null;
        });
        setListening(true);
        const opening = openSpeechSocket(
          speechSocketUrl(storedToken || ''),
          handleSocketMessage,
        );
        const ws = await Promise.race([opening, abortSignal]);
        if (!ws || aborted || !stillMine()) {
          // Stopped, or replaced by another transcriber, while connecting.
          if (ws) ws.close();
          else
            opening.then(
              late => late.close(),
              () => {},
            );
          wantListenRef.current = false;
          await earlyRecording;
          await stopCurrentRecording();
          setListening(false);
          await leave();
          return false;
        }
        abortStartRef.current = null;
        wsRef.current = ws;
        ws.onerror = () => {
          wantListenRef.current = false;
        };
        ws.onclose = () => {
          wsRef.current = null;
          wantListenRef.current = false;
          finalWaiterRef.current?.();
          finalWaiterRef.current = null;
        };

        wantListenRef.current = true;
        sessionStartedRef.current = false;
        setListening(true);

        pingTimerRef.current = setInterval(() => {
          sendJson({ type: 'ping' });
        }, PING_INTERVAL_MS);

        const language = toDeepgramLang(
          langCode || (settings.language === 'bn' ? 'bn' : 'en'),
        );
        languageRef.current = language;
        usedStreamRef.current = false;
        startSpeechSession(language);

        const preparedUri = await earlyRecording;
        loopPromiseRef.current = (async () => {
          try {
            const streamed = await streamGrowingFile(language, preparedUri);
            usedStreamRef.current = streamed === true;
            if (wantListenRef.current && streamed === false) {
              await streamPipelinedChunks(language);
            }
          } catch (error) {
            console.error('Live transcription stream failed:', error);
            if (wantListenRef.current && !preserveAudioSession) {
              try {
                await streamPipelinedChunks(language);
              } catch (fallbackError) {
                console.error(
                  'Live transcription fallback failed:',
                  fallbackError,
                );
                wantListenRef.current = false;
              }
            } else if (preserveAudioSession) {
              // Never retry with another recorder while an Agora call owns
              // the microphone/audio session.
              wantListenRef.current = false;
            }
          } finally {
            sendJson({ type: 'stop' });
            setListening(false);
          }
        })();

        return true;
      } catch (error) {
        console.error('Live transcription failed:', error);
        // Let a recording that was still starting finish, so stop() can
        // release it instead of leaving the microphone running.
        if (earlyRecording) await earlyRecording.catch(() => null);
        if (abortStartRef.current === abort) abortStartRef.current = null;
        await stopNow();
        return false;
      }
    },
    [
      captureEnabled,
      handleSocketMessage,
      preserveAudioSession,
      sendJson,
      startSpeechSession,
      settings.language,
      stopNow,
      startFreshRecording,
      stopCurrentRecording,
      streamGrowingFile,
      streamPipelinedChunks,
    ],
  );

  const start = useCallback(
    (langCode?: string, options?: { skipStop?: boolean }) => {
      const stopsSeen = stopCallsRef.current;
      return enqueue(async () => {
        // stop() was asked for after this start: the later wish wins.
        if (stopCallsRef.current !== stopsSeen) return false;
        return startNow(langCode, options);
      });
    },
    [enqueue, startNow],
  );

  useEffect(
    () => () => {
      wantListenRef.current = false;
      abortStartRef.current?.();
      if (
        ownerTokenRef.current &&
        activeTranscription?.token === ownerTokenRef.current
      ) {
        activeTranscription = null;
        ownerTokenRef.current = null;
      }
      stopCurrentRecording();
      closeSocket();
    },
    [closeSocket, stopCurrentRecording],
  );

  useEffect(() => {
    if (preserveAudioSession) return;
    const subscription = DeviceEventEmitter.addListener(
      'communication-session-active',
      (active: boolean) => {
        if (active && wantListenRef.current) {
          void stop({ discard: true });
        }
      },
    );
    return () => subscription.remove();
  }, [preserveAudioSession, stop]);

  return {
    listening,
    start,
    stop,
    supported: true,
  };
}
