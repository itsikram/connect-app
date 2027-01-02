import { Platform } from 'react-native';
import * as Speech from 'expo-speech';
import {
  agentSpeechCancelled,
  agentSpeechEnded,
  agentSpeechStarted,
} from './agentEcho';
import { isCallBusy } from '../lib/callSession';
import { quietenVideos, restoreVideos } from '../lib/avCompat';
import { getAssistant } from '../assistant/assistantStore';
import {
  createServerVoice,
  MAX_PIECE,
  serverVoiceReady,
} from '../assistant/serverVoice';

export type AgentSpeechLanguage = 'auto' | 'bn-BD' | 'en-US';
type AgentSpeechControllerOptions = {
  onSpeechStart?: () => void | Promise<void>;
};

const BENGALI_CHAR = /[\u0980-\u09FF]/;
const BENGALI_LETTER = /[\u0980-\u09FF]/gu;
const LATIN_LETTER = /[A-Za-z]/g;

export const detectAgentSpeechLanguage = (
  text: string,
): Exclude<AgentSpeechLanguage, 'auto'> => {
  const value = String(text || '').normalize('NFC');
  if (!BENGALI_CHAR.test(value)) return 'en-US';
  const bengaliLetters = value.match(BENGALI_LETTER)?.length || 0;
  const latinLetters = value.match(LATIN_LETTER)?.length || 0;
  return bengaliLetters >= Math.max(2, latinLetters * 0.2) ? 'bn-BD' : 'en-US';
};

const normalize = (text: string) =>
  String(text || '')
    .replace(/\s+/g, ' ')
    .trim();

const chooseVoice = (voices: Speech.Voice[], language: string) => {
  const wanted = language.toLowerCase().replace('_', '-');
  const prefix = wanted.split('-')[0];
  const candidates = voices.filter(voice => {
    const voiceLanguage = String(voice.language || '')
      .toLowerCase()
      .replace('_', '-');
    return voiceLanguage === wanted || voiceLanguage.startsWith(prefix);
  });
  return candidates.sort((left, right) => {
    const score = (voice: Speech.Voice) => {
      const details = voice as Speech.Voice & { quality?: string };
      const voiceLanguage = String(voice.language || '')
        .toLowerCase()
        .replace('_', '-');
      const name = `${voice.name || ''} ${
        voice.identifier || ''
      }`.toLowerCase();
      return (
        (voiceLanguage === wanted ? 100 : 0) +
        (prefix === 'bn' && voiceLanguage === 'bn-in' ? 25 : 0) +
        (details.quality?.toLowerCase() === 'enhanced' ? 30 : 0) +
        (name.includes('neural') ||
        name.includes('natural') ||
        name.includes('premium')
          ? 20
          : 0)
      );
    };
    return score(right) - score(left);
  })[0];
};

const speak = (
  text: string,
  language: string,
  generation: number,
  current: () => number,
  voice?: string,
  onUtterance?: (delta: 1 | -1) => void,
) =>
  new Promise<void>(resolve => {
    if (generation !== current()) return resolve();
    let settled = false;
    // Tracked so the microphone stays closed while the agent talks and the
    // agent's own words are never taken as a new command.
    agentSpeechStarted(text);
    onUtterance?.(1);
    // Some TTS engines occasionally never report completion.
    const watchdog = setTimeout(() => finish(), 4000 + text.length * 120);
    const finish = () => {
      if (settled) return;
      settled = true;
      clearTimeout(watchdog);
      onUtterance?.(-1);
      agentSpeechEnded();
      resolve();
    };
    try {
      Speech.speak(text, {
        language,
        voice,
        pitch: 0.96,
        rate: language.toLowerCase().startsWith('bn')
          ? Platform.OS === 'ios'
            ? 0.72
            : 1.05
          : Platform.OS === 'ios'
          ? 0.64
          : 0.95,
        onDone: finish,
        onStopped: finish,
        onError: finish,
      });
    } catch {
      finish();
    }
  });

type AgentSpeechController = {
  update: (fullText: string, nextLanguage?: AgentSpeechLanguage) => void;
  finish: () => Promise<void>;
  stop: () => Promise<void>;
  isSpeaking: () => boolean;
};

// Controllers with speech queued or playing. Stopping "the agent" must stop
// every one of them (a reply and a spoken action result can overlap), and
// nothing else: expo-speech is shared with "speak message" playback.
const liveControllers = new Set<AgentSpeechController>();

/** Stops everything the agent is saying or about to say. */
export const stopAllAgentSpeech = async () => {
  await Promise.all(
    Array.from(liveControllers).map(controller =>
      controller.stop().catch(() => {}),
    ),
  );
};

/** The next piece of `text` to say, or '' while its sentence is not complete. */
const nextPiece = (text: string, flush: boolean) => {
  if (!serverVoiceReady()) {
    // While the reply is still streaming, speak whole sentences only (or
    // a long run cut at a space): taking whatever had arrived made the
    // agent say half words ("I'm tak…", "…ing that now").
    return (
      (flush
        ? text
        : text.match(/^.+?[.!?।॥]+(?:\s|$)/u)?.[0] ||
          (text.length > 180 ? text.match(/^.{1,180}\s/u)?.[0] : '')) || ''
    );
  }
  // The server's voice: always one sentence, and never too long for it.
  const sentence =
    text.match(/^.+?[.!?।॥]+(?=\s|$)\s*/u)?.[0] || (flush ? text : '');
  if (sentence.length <= MAX_PIECE && (sentence || text.length <= MAX_PIECE))
    return sentence;
  return text.match(new RegExp(`^.{1,${MAX_PIECE}}(?=\\s)\\s*`, 'u'))?.[0] || text.slice(0, MAX_PIECE);
};

// Music and videos in Connect come back when no speaker talks any more.
const talking = new Set<object>();
const setTalking = (owner: object, on: boolean) => {
  if (!getAssistant().allowed && !talking.size) return;
  if (on) talking.add(owner);
  else talking.delete(owner);
  if (talking.size) quietenVideos();
  else restoreVideos();
};

/**
 * Expo Speech does not expose a PCM stream, but it safely queues sentence-sized
 * chunks. This gives the agent low-latency playback while allowing cancellation.
 *
 * stop() is final: a stopped controller ignores later text, so a reply that
 * keeps streaming after the user hit Stop (or closed the agent) stays silent.
 */
export function createAgentSpeechController(
  initialLanguage: AgentSpeechLanguage = 'auto',
  options: AgentSpeechControllerOptions = {},
): AgentSpeechController {
  let generation = 0;
  let lastText = '';
  let pending = '';
  let language = initialLanguage;
  let draining = false;
  let flushRequested = false;
  let availableVoices: Speech.Voice[] | null = null;
  let voicesPromise: Promise<Speech.Voice[]> | null = null;
  let speechStartNotified = false;
  let stopped = false;
  // The Personal AI's voice; the phone voice below is its safety net.
  const serverVoice = createServerVoice();
  // Utterances this controller handed to the TTS engine that have not ended.
  let utterances = 0;
  const trackUtterance = (delta: 1 | -1) => {
    utterances = Math.max(0, utterances + delta);
  };

  const currentGeneration = () => generation;

  const stop = async () => {
    const wasSpeaking = utterances > 0;
    stopped = true;
    generation += 1;
    pending = '';
    lastText = '';
    flushRequested = false;
    speechStartNotified = false;
    liveControllers.delete(controller);
    serverVoice.stop();
    setTalking(controller, false);
    // Speech.stop() is global: only call it for speech this controller
    // started, so closing an idle agent never cuts off a message being read
    // aloud (speakMessagePlayback) or another app feature using TTS.
    if (!wasSpeaking) return;
    agentSpeechCancelled();
    try {
      await Speech.stop();
    } catch {
      // Speech may not be initialized in Expo web/test environments.
    }
  };

  const drain = async (drainGeneration: number) => {
    if (draining) return;
    draining = true;
    try {
      while (pending && drainGeneration === generation && !stopped) {
        // Never talk over a call (both sides would hear it).
        if (isCallBusy()) {
          pending = '';
          break;
        }
        const rawChunk = nextPiece(pending, flushRequested);
        if (!rawChunk) break;
        const chunk = normalize(rawChunk);
        pending = pending.slice(rawChunk.length).trimStart();
        if (!chunk) continue;
        if (serverVoiceReady()) {
          serverVoice.prepare(chunk);
          if (!speechStartNotified) {
            speechStartNotified = true;
            await options.onSpeechStart?.();
          }
          if (drainGeneration !== generation || stopped || isCallBusy()) break;
          setTalking(controller, true);
          agentSpeechStarted(chunk);
          trackUtterance(1);
          const following = normalize(nextPiece(pending, flushRequested));
          if (following) serverVoice.prepare(following);
          const said = await serverVoice.say(chunk);
          trackUtterance(-1);
          if (drainGeneration !== generation || stopped) break;
          agentSpeechEnded();
          if (said) continue;
          if (isCallBusy()) break;
        }
        const resolvedLanguage =
          language === 'auto' ? detectAgentSpeechLanguage(chunk) : language;
        if (!availableVoices) {
          voicesPromise ||= Speech.getAvailableVoicesAsync().catch(
            () => [] as Speech.Voice[],
          );
          availableVoices = await voicesPromise;
        }
        const voices = availableVoices;
        const voice = chooseVoice(voices, resolvedLanguage);
        // Device TTS engines often expose Bangla as bn-IN rather than bn-BD.
        // Passing the installed voice's locale improves pronunciation and
        // avoids silently falling back to an English voice.
        const spokenLanguage =
          voice?.language && voice.language.toLowerCase().startsWith('bn')
            ? voice.language
            : resolvedLanguage;
        if (!speechStartNotified) {
          speechStartNotified = true;
          await options.onSpeechStart?.();
        }
        if (drainGeneration !== generation || stopped || isCallBusy()) break;
        setTalking(controller, true);
        await speak(
          chunk,
          spokenLanguage as any,
          drainGeneration,
          currentGeneration,
          voice?.identifier,
          trackUtterance,
        );
      }
    } finally {
      draining = false;
      if (stopped || (!pending && utterances === 0)) {
        liveControllers.delete(controller);
      }
      if (stopped || !pending) setTalking(controller, false);
    }
  };

  const update = (fullText: string, nextLanguage?: AgentSpeechLanguage) => {
    if (stopped) return;
    const text = normalize(fullText);
    if (nextLanguage) language = nextLanguage;
    if (!text || text === lastText) return;
    flushRequested = false;
    const suffix = text.startsWith(lastText)
      ? text.slice(lastText.length)
      : text;
    lastText = text;
    pending += suffix;
    liveControllers.add(controller);
    void drain(generation);
  };

  const waitForIdle = () =>
    new Promise<void>(resolve => {
      const check = () => {
        if (stopped || (!draining && !pending)) {
          resolve();
          return;
        }
        setTimeout(check, 50);
      };
      check();
    });

  const finish = () => {
    if (stopped) return Promise.resolve();
    if (pending) {
      flushRequested = true;
      void drain(generation);
    }
    return waitForIdle();
  };

  const controller: AgentSpeechController = {
    update,
    finish,
    stop,
    isSpeaking: () => utterances > 0,
  };
  return controller;
}
