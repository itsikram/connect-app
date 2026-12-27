import AsyncStorage from '@react-native-async-storage/async-storage';
import { Audio, InterruptionModeAndroid, InterruptionModeIOS } from './avCompat';
import { accountDataVersion } from './accountDataVersion';
import { RINGTONE_SOURCES, normalizeRingtoneId, stopRingtonePreview } from './ringtoneAssets';
import {
  NotificationSoundId,
  SILENT_MESSAGE_CHANNEL_ID,
  messageSoundChannelId,
  normalizeConnectNotificationSound,
  normalizeConnectRingtone,
} from '../utils/connectSoundIds';

export * from '../utils/connectSoundIds';

/**
 * Per-connection sounds: a calling ringtone and a message sound picked for
 * one connection (chat → User info → Sounds). Saved with the chat theme in
 * Setting.connectChatSettings[connectId] as `ringtone` (1-5 | null) and
 * `notificationSound` (id | null); null = my default. Ids match the server
 * (server/utils/connectSounds.js) and the web.
 */

export const NOTIFICATION_SOUND_SOURCES: Partial<Record<NotificationSoundId, number>> = {
  chime: require('../assets/audio/msg_chime.wav'),
  ping: require('../assets/audio/msg_ping.wav'),
  pop: require('../assets/audio/msg_pop.wav'),
  bell: require('../assets/audio/msg_bell.wav'),
  bubble: require('../assets/audio/msg_bubble.wav'),
};

// A device-wide copy of { connectId: { ringtone, notificationSound } } for
// code that runs outside React (incoming-call alerts, background pushes).
const CONNECT_SOUNDS_STORAGE_KEY = '@connect_sounds_map';

type SoundsEntry = { ringtone?: number | null; notificationSound?: string | null };

let memoryMap: Record<string, SoundsEntry> | null = null;
let memoryMapVersion = 0; // the account it was read for (accountDataVersion)

function rememberMap(map: Record<string, SoundsEntry>): Record<string, SoundsEntry> {
  memoryMap = map;
  memoryMapVersion = accountDataVersion();
  return map;
}

function compactSoundsMap(connectChatSettings: unknown): Record<string, SoundsEntry> {
  const out: Record<string, SoundsEntry> = {};
  if (!connectChatSettings || typeof connectChatSettings !== 'object') return out;
  for (const [connectId, entry] of Object.entries(connectChatSettings as Record<string, any>)) {
    if (!entry || typeof entry !== 'object') continue;
    const ringtone = normalizeConnectRingtone(entry.ringtone);
    const notificationSound = normalizeConnectNotificationSound(entry.notificationSound);
    if (ringtone || notificationSound) out[connectId] = { ringtone, notificationSound };
  }
  return out;
}

/** Save the sounds from a full connectChatSettings map (the server copy). */
export async function persistConnectSoundsMap(connectChatSettings: unknown): Promise<void> {
  if (!connectChatSettings || typeof connectChatSettings !== 'object') return;
  const map = rememberMap(compactSoundsMap(connectChatSettings));
  try {
    await AsyncStorage.setItem(CONNECT_SOUNDS_STORAGE_KEY, JSON.stringify(map));
  } catch (_) {}
}

/** Update one connection right away (before the server save comes back). */
export async function persistConnectSounds(connectId: string, entry: SoundsEntry): Promise<void> {
  if (!connectId) return;
  const map = { ...(await readConnectSoundsMap()) };
  const ringtone = normalizeConnectRingtone(entry?.ringtone);
  const notificationSound = normalizeConnectNotificationSound(entry?.notificationSound);
  if (ringtone || notificationSound) map[connectId] = { ringtone, notificationSound };
  else delete map[connectId];
  rememberMap(map);
  try {
    await AsyncStorage.setItem(CONNECT_SOUNDS_STORAGE_KEY, JSON.stringify(map));
  } catch (_) {}
}

async function readConnectSoundsMap(): Promise<Record<string, SoundsEntry>> {
  if (memoryMap && memoryMapVersion === accountDataVersion()) return memoryMap;
  try {
    const raw = await AsyncStorage.getItem(CONNECT_SOUNDS_STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : {};
    return rememberMap(parsed && typeof parsed === 'object' ? parsed : {});
  } catch (_) {
    return rememberMap({});
  }
}

/** The ringtone picked for calls from `connectId`, or null. */
export async function getConnectRingtoneId(connectId?: string | null): Promise<string | null> {
  if (!connectId) return null;
  const entry = (await readConnectSoundsMap())[String(connectId)];
  const ringtone = normalizeConnectRingtone(entry?.ringtone);
  return ringtone ? String(ringtone) : null;
}

/**
 * Ringtone for an incoming call: the push's ringtoneId (the server already
 * chose the caller's one), else the one picked for this caller, else my default.
 */
export async function resolveIncomingRingtoneId(
  payloadRingtoneId: unknown,
  callerId?: string | null,
  fallback?: () => Promise<string>,
): Promise<string> {
  if (payloadRingtoneId) return normalizeRingtoneId(payloadRingtoneId);
  const perConnect = await getConnectRingtoneId(callerId);
  if (perConnect) return perConnect;
  return fallback ? fallback() : '1';
}

/**
 * iPhone notification sound for a chat message from `connectId`: their own
 * sound (chat → User info → Sounds), 'none' for Silent, or 'default'.
 */
export async function getMessageSoundFileFor(connectId?: string | null): Promise<string> {
  if (!connectId) return 'default';
  const id = normalizeConnectNotificationSound((await readConnectSoundsMap())[String(connectId)]?.notificationSound);
  if (!id) return 'default';
  return id === 'none' ? 'none' : `msg_${id}.wav`;
}

/** Android channel for a chat notification from `connectId`. */
export async function getMessageChannelIdFor(connectId?: string | null): Promise<string | null> {
  if (!connectId) return null;
  const id = normalizeConnectNotificationSound((await readConnectSoundsMap())[String(connectId)]?.notificationSound);
  if (!id) return null;
  return id === 'none' ? SILENT_MESSAGE_CHANNEL_ID : messageSoundChannelId(id);
}

// ---- previews ----

const PREVIEW_MS = 4000;
let previewSound: Audio.Sound | null = null;
let previewTimer: ReturnType<typeof setTimeout> | null = null;
let previewToken = 0;

export async function stopSoundPreview() {
  previewToken += 1;
  if (previewTimer) {
    clearTimeout(previewTimer);
    previewTimer = null;
  }
  const sound = previewSound;
  previewSound = null;
  if (sound) {
    try {
      await sound.stopAsync();
    } catch (_) {}
    try {
      await sound.unloadAsync();
    } catch (_) {}
  }
  await stopRingtonePreview().catch(() => {});
}

/** Play a ringtone ('1'-'5') or message sound id for a few seconds. */
export async function playSoundPreview(kind: 'ringtone' | 'message', id: string, onEnd?: () => void) {
  await stopSoundPreview();
  const token = previewToken;
  let source: number | null = null;
  if (kind === 'ringtone') {
    source = RINGTONE_SOURCES[normalizeRingtoneId(id)] || RINGTONE_SOURCES['1'];
  } else {
    source = NOTIFICATION_SOUND_SOURCES[id as NotificationSoundId] ?? null;
  }
  if (!source) {
    onEnd?.();
    return;
  }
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
    const { sound } = await Audio.Sound.createAsync(source, { shouldPlay: true, isLooping: false, volume: 1 });
    if (token !== previewToken) {
      sound.unloadAsync().catch(() => {});
      return;
    }
    previewSound = sound;
    const finish = () => {
      if (previewSound !== sound) return;
      stopSoundPreview().catch(() => {});
      onEnd?.();
    };
    sound.setOnPlaybackStatusUpdate((status: any) => {
      if (status?.didJustFinish) finish();
    });
    previewTimer = setTimeout(finish, PREVIEW_MS);
  } catch (error) {
    console.warn('Sound preview failed:', error);
    onEnd?.();
  }
}
