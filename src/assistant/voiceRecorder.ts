import { File } from 'expo-file-system';
import { RecordingPresets } from 'expo-audio';
import { Platform } from 'react-native';
import { requestChatMicPermission, restoreChatPlaybackAudioMode, setChatRecordingAudioMode, stopLiveTranscription } from '../hooks/useComposerLiveTranscribe';
import { Audio } from '../lib/avCompat';
import { stopAllAgentSpeech } from '../services/agentSpeechService';

/**
 * Records the reading for a person's own voice, with a level for the meter
 * and a judgement of how well it can be heard.
 */
export type VoiceRecorder = { cancel: () => Promise<void>; stop: () => Promise<string> };
type Trouble = '' | 'quiet' | 'noisy';

const OPTIONS = {
  ...RecordingPresets.HIGH_QUALITY,
  // The recorder itself reads the phone's own options only at this level.
  ...(Platform.OS === 'ios' ? RecordingPresets.HIGH_QUALITY.ios : RecordingPresets.HIGH_QUALITY.android),
  extension: '.m4a',
  sampleRate: 44100,
  numberOfChannels: 1,
  bitRate: 96000,
  isMeteringEnabled: true,
};
const TICK_MS = 100;

/** The loudness in dB (0 is the loudest) as 0..1. */
export const loudnessOf = (decibels: number) => (Number.isFinite(decibels) ? Math.min(1, 10 ** (decibels / 20)) : 0);

/**
 * "" (good), "quiet" or "noisy", from the loudness of many short moments: the
 * pauses tell how loud the room is, the loud moments how loud the voice is.
 */
export const judgeLevels = (levels: number[]): Trouble => {
  if (levels.length < 20) return '';
  const sorted = [...levels].sort((a, b) => a - b);
  const room = sorted[Math.floor(sorted.length * 0.1)];
  const voice = sorted[Math.floor(sorted.length * 0.85)];
  if (voice < 0.012) return 'quiet';
  return voice / Math.max(room, 0.0005) < 4 ? 'noisy' : '';
};

export const deleteRecording = (uri: string) => {
  if (!uri) return;
  try {
    new File(uri).delete();
  } catch {
    // Gone already.
  }
};

export const startVoiceRecorder = async ({
  onLevel,
  onEnded,
}: {
  onLevel: (level: number, seconds: number, problem: Trouble) => void;
  onEnded: () => void;
}): Promise<VoiceRecorder> => {
  if (!(await requestChatMicPermission())) throw new Error('no microphone');
  // The agent may be listening or talking, minimized.
  await stopLiveTranscription();
  await stopAllAgentSpeech();
  await setChatRecordingAudioMode();
  const { recording } = await Audio.Recording.createAsync(OPTIONS);
  const began = Date.now();
  const levels: number[] = [];
  let open = true;
  const timer = setInterval(() => {
    const status: any = recording.getStatus();
    if (!status.isRecording) {
      // Another app, or the phone itself, took the microphone.
      if (open && Date.now() - began > 1000) {
        clearInterval(timer);
        onEnded();
      }
      return;
    }
    const level = loudnessOf(status.metering);
    levels.push(level);
    onLevel(Math.min(1, level * 4), (Date.now() - began) / 1000, judgeLevels(levels.slice(-60)));
  }, TICK_MS);
  const close = async () => {
    if (!open) return '';
    open = false;
    clearInterval(timer);
    await recording.stopAndUnloadAsync().catch(() => {});
    await restoreChatPlaybackAudioMode();
    return String(recording.getURI() || '');
  };
  return {
    cancel: async () => deleteRecording(await close()),
    stop: async () => {
      const uri = await close();
      if (!uri) throw new Error('no recording');
      return uri;
    },
  };
};
