import { File, Paths } from 'expo-file-system';
import { useSyncExternalStore } from 'react';
import api from '../lib/api';
import { Audio } from '../lib/avCompat';
import { getAssistant, onAssistantChange, onVoiceGone, voiceIsGone } from './assistantState';

/**
 * Says one sentence with the Personal AI's voice from the server.
 *
 * The phone voice is the safety net: say() answers false when no sound came
 * (a failure, no sound in time, a voice taken back), and the caller says the
 * sentence with the phone. Once a sentence was heard it answers true, also
 * when it broke off, so nothing is said twice.
 *
 * The website has the same rules in web/src/assistant/voiceQueue.js.
 */
export const SOUND_WAIT_MS = 2500;
const PAUSE_AFTER_FAILURE_MS = 60 * 1000;
const PAUSE_AFTER_LIMIT_MS = 10 * 60 * 1000;
/** The server takes no longer text in one piece. */
export const MAX_PIECE = 280;

let pausedUntil = 0;
/** Should the server's voice speak right now? */
export const serverVoiceReady = () => {
  const { allowed, voiceEnabled, voice } = getAssistant();
  return allowed && voiceEnabled && voice.choice !== 'device' && Date.now() >= pausedUntil;
};
let lastChoice = '';
onAssistantChange(() => {
  const { choice } = getAssistant().voice;
  // A new voice was chosen: try it at once.
  if (choice !== lastChoice) pausedUntil = 0;
  lastChoice = choice;
});

// ---- Sound files -----------------------------------------------------------
type Sound = { uri: string; remove: () => void };
let counter = 0;
const codeFrom = (error: any): string => {
  try {
    const data = error?.response?.data;
    const text = data instanceof ArrayBuffer ? String.fromCharCode(...new Uint8Array(data).slice(0, 2000)) : data;
    return (typeof text === 'string' ? JSON.parse(text) : text)?.code || 'voice_failed';
  } catch {
    return 'voice_failed';
  }
};
const fetchSound = async (url: string, body: object, signal: AbortSignal): Promise<Sound> => {
  let bytes: Uint8Array;
  try {
    const { data } = await api.post(url, body, { responseType: 'arraybuffer', signal, timeout: 15000 });
    bytes = new Uint8Array(data);
  } catch (error) {
    throw Object.assign(new Error('no sound'), { code: codeFrom(error) });
  }
  counter += 1;
  // The temporary folder: the phone may empty it, and each file goes right after it was heard.
  const file = new File(Paths.cache, `assistant-${Date.now()}-${counter}.mp3`);
  file.write(bytes);
  return {
    uri: file.uri,
    remove: () => {
      try {
        file.delete();
      } catch {
        // Gone already.
      }
    },
  };
};

type Playing = { done: Promise<void>; stop: () => void };
const play = (sound: Sound, onStart: () => void): Playing => {
  let finish: (error?: Error) => void = () => {};
  const done = new Promise<void>((resolve, reject) => {
    let player: any = null;
    let settled = false;
    finish = error => {
      if (settled) return;
      settled = true;
      player?.setOnPlaybackStatusUpdate(null);
      void player?.unloadAsync().catch(() => {});
      sound.remove();
      if (error) reject(error);
      else resolve();
    };
    Audio.Sound.createAsync({ uri: sound.uri }, { shouldPlay: true }, (status: any) => {
      if (status?.isPlaying) onStart();
      if (status?.didJustFinish) finish();
      else if (status?.error) finish(new Error('the sound could not be played'));
    }).then(
      ({ sound: made }: any) => {
        player = made;
        if (settled) void made.unloadAsync().catch(() => {});
      },
      () => finish(new Error('the sound could not be opened')),
    );
  });
  done.catch(() => {});
  return { done, stop: () => finish() };
};

// ---- What is heard -----------------------------------------------------------
let heardAs = '';
const labelListeners = new Set<() => void>();
const setHeardAs = (label: string) => {
  if (label === heardAs) return;
  heardAs = label;
  labelListeners.forEach(listener => listener());
};
const subscribeLabel = (listener: () => void) => {
  labelListeners.add(listener);
  return () => {
    labelListeners.delete(listener);
  };
};
/** The name of the AI voice that is heard right now, "" for the phone voice. */
export const useHeardVoice = () => useSyncExternalStore(subscribeLabel, () => heardAs, () => heardAs);

/** One speaker of the agent: keeps the next sentence ready while one plays. */
export const createServerVoice = () => {
  const ahead = new Map<string, { sound: Promise<Sound>; abort: AbortController }>();
  let playing: Playing | null = null;
  let stopWaiting: (() => void) | null = null;
  let turn = 0;

  const drop = (text: string) => {
    const item = ahead.get(text);
    if (!item) return;
    ahead.delete(text);
    item.abort.abort();
    item.sound.then(sound => sound.remove()).catch(() => {});
  };
  const prepare = (text: string) => {
    if (!text || ahead.has(text) || !serverVoiceReady()) return;
    const abort = new AbortController();
    const sound = fetchSound('/assistant/speech', { text }, abort.signal);
    sound.catch(() => {});
    ahead.set(text, { sound, abort });
  };
  const dropAll = () => [...ahead.keys()].forEach(drop);

  const say = async (text: string): Promise<boolean> => {
    if (!serverVoiceReady()) {
      dropAll();
      return false;
    }
    const mine = ++turn;
    prepare(text);
    const item = ahead.get(text)!;
    let heard = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let current: Playing | null = null;
    // Taken back meanwhile: a sentence that is heard ends, what was fetched is not used.
    const stopListening = onVoiceGone(() => {
      if (heard) [...ahead.keys()].filter(key => key !== text).forEach(drop);
      else {
        stopWaiting?.();
        dropAll();
      }
    });
    try {
      const late = new Promise<never>((_, reject) => {
        const giveUp = (code: string) => reject(Object.assign(new Error(code), { code }));
        stopWaiting = () => giveUp('stopped');
        timer = setTimeout(() => giveUp('slow'), SOUND_WAIT_MS);
      });
      late.catch(() => {});
      const sound = await Promise.race([item.sound, late]);
      if (mine !== turn || ahead.get(text) !== item) return false;
      // It deletes its file itself from here on.
      ahead.delete(text);
      current = play(sound, () => {
        if (heard || mine !== turn) return;
        heard = true;
        clearTimeout(timer);
        setHeardAs(getAssistant().voice.label || 'AI');
      });
      playing = current;
      await Promise.race([current.done, late.catch(error => (heard ? current!.done : Promise.reject(error)))]);
      return true;
    } catch (error: any) {
      if (heard) return true;
      current?.stop();
      const code = error?.code || 'voice_failed';
      if (code === 'stopped') return false;
      if (code === 'voice_gone') voiceIsGone();
      else pausedUntil = Date.now() + (/_limit$/.test(code) ? PAUSE_AFTER_LIMIT_MS : PAUSE_AFTER_FAILURE_MS);
      dropAll();
      return false;
    } finally {
      clearTimeout(timer);
      stopListening();
      stopWaiting = null;
      drop(text);
      if (playing === current) playing = null;
      if (mine === turn) setHeardAs('');
    }
  };

  return {
    prepare,
    say,
    /** Ends everything at once. */
    stop: () => {
      turn += 1;
      dropAll();
      stopWaiting?.();
      playing?.stop();
      playing = null;
      setHeardAs('');
    },
  };
};

/** A sample for the voice list; `stop` ends it, `done` rejects when it cannot be played. */
export const playSample = (voice: string, language: 'bn' | 'en'): Playing => {
  const abort = new AbortController();
  let playingNow: Playing | null = null;
  let stopped = false;
  const done = (async () => {
    try {
      const sound = await fetchSound('/assistant/speech/sample', { voice, language }, abort.signal);
      if (stopped) {
        sound.remove();
        return;
      }
      playingNow = play(sound, () => {});
      await playingNow.done;
    } catch (error) {
      if (!stopped) throw error;
    }
  })();
  return {
    done,
    stop: () => {
      stopped = true;
      abort.abort();
      playingNow?.stop();
    },
  };
};
