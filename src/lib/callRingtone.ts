import { Audio, InterruptionModeAndroid, InterruptionModeIOS } from './avCompat';
import { Vibration, Platform } from 'react-native';
import {
  RINGTONE_SOURCES,
  getStoredRingtoneId,
  normalizeRingtoneId,
  stopRingtonePreview,
} from './ringtoneAssets';

let ringtoneSound: Audio.Sound | null = null;
let vibrationTimer: ReturnType<typeof setInterval> | null = null;
let ringtoneStopTimer: ReturnType<typeof setTimeout> | null = null;
let ringtoneStartedAt: number | null = null;
let playToken = 0;
let playingRingtoneId: string | null = null;
// How long an incoming call rings at most: the server's ring timeout
// (CALL_RING_TIMEOUT_MS, 60 s), like the native ring (IncomingCallRingService)
// and the web app. Only a backstop: the server's timeout event normally stops
// the ring first.
export const CALL_RING_DURATION_MS = 60 * 1000;

function clearRingStopTimer(): void {
  if (ringtoneStopTimer) {
    clearTimeout(ringtoneStopTimer);
    ringtoneStopTimer = null;
  }
}

// Replaces or stops the sound. It leaves the ring's stop timer alone: playing
// the ringtone again (e.g. back from the background) used to clear the timer
// it had just armed, so the ringtone and its vibration never stopped by
// themselves.
async function unloadCurrentSound(): Promise<void> {
  if (vibrationTimer) {
    clearInterval(vibrationTimer);
    vibrationTimer = null;
  }
  try {
    Vibration.cancel();
  } catch (_) {}

  const sound = ringtoneSound;
  ringtoneSound = null;
  playingRingtoneId = null;
  if (!sound) return;

  try {
    await sound.stopAsync();
  } catch (_) {}
  try {
    await sound.unloadAsync();
  } catch (_) {}
}

async function configurePlayback(): Promise<void> {
  try {
    await Audio.setAudioModeAsync({
      allowsRecordingIOS: false,
      playsInSilentModeIOS: true,
      staysActiveInBackground: true,
      interruptionModeIOS: InterruptionModeIOS.DoNotMix,
      interruptionModeAndroid: InterruptionModeAndroid.DoNotMix,
      shouldDuckAndroid: false,
      playThroughEarpieceAndroid: false,
    });
  } catch (error) {
    console.warn('callRingtone: failed to set audio mode', error);
  }
}

export async function configureInCallAudio(speakerOn: boolean): Promise<void> {
  try {
    await Audio.setAudioModeAsync({
      allowsRecordingIOS: true,
      playsInSilentModeIOS: true,
      staysActiveInBackground: true,
      interruptionModeIOS: InterruptionModeIOS.MixWithOthers,
      interruptionModeAndroid: InterruptionModeAndroid.MixWithOthers,
      shouldDuckAndroid: true,
      playThroughEarpieceAndroid: !speakerOn,
    });
  } catch (error) {
    console.warn('callRingtone: failed to set in-call audio mode', error);
  }
}

/** Two-way live voice needs mic capture and loudspeaker playback at the same time. */
export async function configureLiveVoiceAudio(): Promise<void> {
  try {
    await Audio.setAudioModeAsync({
      allowsRecordingIOS: true,
      playsInSilentModeIOS: true,
      staysActiveInBackground: true,
      interruptionModeIOS: InterruptionModeIOS.MixWithOthers,
      interruptionModeAndroid: InterruptionModeAndroid.MixWithOthers,
      shouldDuckAndroid: true,
      playThroughEarpieceAndroid: false,
    });
  } catch (error) {
    console.warn('callRingtone: failed to set live voice audio mode', error);
  }
}

export function isIncomingRingtonePlaying(): boolean {
  return ringtoneSound != null;
}

export async function playIncomingRingtone(ringtoneId?: string): Promise<void> {
  if (ringtoneStartedAt === null) {
    ringtoneStartedAt = Date.now();
  }
  const remainingMs = CALL_RING_DURATION_MS - (Date.now() - ringtoneStartedAt);
  if (remainingMs <= 0) {
    await stopIncomingRingtone();
    return;
  }
  if (!ringtoneStopTimer) {
    ringtoneStopTimer = setTimeout(() => {
      ringtoneStopTimer = null;
      stopIncomingRingtone().catch(() => {});
    }, remainingMs);
  }
  const id = ringtoneId ? normalizeRingtoneId(ringtoneId) : await getStoredRingtoneId();
  if (ringtoneSound && playingRingtoneId === id) {
    try {
      const status = await ringtoneSound.getStatusAsync();
      if (status.isLoaded && status.isPlaying) {
        return;
      }
    } catch (_) {}
  }

  const token = ++playToken;
  await unloadCurrentSound();
  await stopRingtonePreview();
  await configurePlayback();

  const source = RINGTONE_SOURCES[id] || RINGTONE_SOURCES['1'];

  try {
    const { sound } = await Audio.Sound.createAsync(source, {
      shouldPlay: true,
      isLooping: true,
      volume: 1,
    });
    if (token !== playToken) {
      try {
        await sound.stopAsync();
      } catch (_) {}
      try {
        await sound.unloadAsync();
      } catch (_) {}
      return;
    }
    ringtoneSound = sound;
    playingRingtoneId = id;
  } catch (error) {
    console.warn('callRingtone: audio playback failed, using vibration', error);
    await unloadCurrentSound();
    clearRingStopTimer();
    ringtoneStartedAt = null;
    throw error;
  }

  if (token !== playToken) return;

  if (Platform.OS === 'ios') {
    Vibration.vibrate();
    vibrationTimer = setInterval(() => Vibration.vibrate(), 2000);
  } else {
    Vibration.vibrate([0, 500, 250, 500], true);
  }
}

export async function stopIncomingRingtone(): Promise<void> {
  playToken += 1;
  clearRingStopTimer();
  await unloadCurrentSound();
  ringtoneStartedAt = null;
}
