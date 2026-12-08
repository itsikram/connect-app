// Ids and normalizers for per-connection sounds (no audio or storage code, so
// chatThemes can use them). Ids match the server (server/utils/connectSounds.js)
// and the web (web/src/config/notificationSounds.js).

export type NotificationSoundId = 'default' | 'chime' | 'ping' | 'pop' | 'bell' | 'bubble' | 'none';

export const NOTIFICATION_SOUND_OPTIONS: { id: NotificationSoundId; name: string }[] = [
  { id: 'default', name: 'Default' },
  { id: 'chime', name: 'Chime' },
  { id: 'ping', name: 'Ping' },
  { id: 'pop', name: 'Pop' },
  { id: 'bell', name: 'Bell' },
  { id: 'bubble', name: 'Bubble' },
  { id: 'none', name: 'Silent' },
];

/** Sounds with their own Android channel and res/raw/msg_<id>.wav. */
export const CUSTOM_MESSAGE_SOUND_IDS = ['chime', 'ping', 'pop', 'bell', 'bubble'] as const;
export const SILENT_MESSAGE_CHANNEL_ID = 'messages_silent_v1';
export const messageSoundChannelId = (id: string) => `messages_snd_${id}_v1`;

/** 1-5, or null = use my default ringtone. */
export function normalizeConnectRingtone(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed >= 1 && parsed <= 5 ? parsed : null;
}

/** A sound id, or null = default. */
export function normalizeConnectNotificationSound(value: unknown): NotificationSoundId | null {
  const id = String(value || '').trim().toLowerCase();
  if (!id || id === 'default') return null;
  return NOTIFICATION_SOUND_OPTIONS.some((sound) => sound.id === id) ? (id as NotificationSoundId) : null;
}
