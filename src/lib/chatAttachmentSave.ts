// Saving a chat attachment to the phone (long-press menu and photo viewer).
// Photos, videos and voice messages go into the gallery's "Connect" album;
// other files open the share sheet, where "Save to Files" or Drive keeps them.
// Like every download in the app it waits its turn in the download queue.
import { Platform } from 'react-native';
import * as FileSystem from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';
import { enqueueDownload } from './downloadQueue';
import { saveToDeviceGallery } from './downloads';
import { driveChatFile, loadDriveChatFile } from './privateChatFiles';
import { allowOwnFile } from './shareIntent';
import { isAudioAttachmentUrl } from './voiceMessageAudio';

export type ChatSaveKind = 'photo' | 'video' | 'audio' | 'file';
export type ChatSaveResult = 'gallery' | 'shared';

const IMAGE_RE = /\.(jpe?g|png|gif|bmp|webp|heic|heif|svg)(?:[?#]|$)/i;
const VIDEO_RE = /\.(mp4|mov|m4v|webm|3gp|mkv)(?:[?#]|$)/i;

/** What a message's attachment is, or null when there is nothing to save. */
export function chatSaveKind(attachment: unknown, messageType?: unknown): ChatSaveKind | null {
  if (typeof attachment !== 'string' || !attachment.trim()) return null;
  const drive = driveChatFile(attachment);
  if (drive) return drive[2] === 'image' ? 'photo' : drive[2] === 'voice' ? 'audio' : 'file';
  // file: came straight from their phone, over the same Wi-Fi (lib/lan).
  if (!/^(https?|file):\/\//i.test(attachment)) return null;
  if (messageType === 'audio') return 'audio';
  if (IMAGE_RE.test(attachment)) return 'photo';
  if (VIDEO_RE.test(attachment)) return 'video';
  if (isAudioAttachmentUrl(attachment)) return 'audio';
  return 'file';
}

export const chatSaveLabel = (kind: ChatSaveKind) =>
  kind === 'photo'
    ? 'Save photo'
    : kind === 'video'
    ? 'Save video'
    : kind === 'audio'
    ? 'Save voice message'
    : 'Download file';

const DEFAULT_EXT: Record<ChatSaveKind, string> = { photo: 'jpg', video: 'mp4', audio: 'mp3', file: 'bin' };

/** A safe file name taken from the link, with an extension. */
export function chatSaveFileName(url: string, kind: ChatSaveKind, now: number = Date.now()): string {
  let last = '';
  try {
    last = decodeURIComponent(new URL(url).pathname.split('/').filter(Boolean).pop() || '');
  } catch {
    last = '';
  }
  let name = last.replace(/[\\/:*?"<>|\x00-\x1f\x7f]/g, '_').trim();
  if (!name || name === '.' || name === '..') name = `connect-${kind}-${now}`;
  if (!/\.[a-z0-9]{2,5}$/i.test(name)) name = `${name}.${DEFAULT_EXT[kind]}`;
  return name.length > 120 ? name.slice(name.length - 120) : name;
}

async function keep(uri: string, name: string, kind: ChatSaveKind): Promise<ChatSaveResult> {
  if (kind !== 'file' && (await saveToDeviceGallery(uri))) return 'gallery';
  // Files, or no gallery permission: the share sheet lets them keep it.
  await allowOwnFile(uri);
  await Sharing.shareAsync(uri, { dialogTitle: name });
  return 'shared';
}

/**
 * Saves a chat attachment. Resolves 'gallery' when it is in the gallery,
 * 'shared' when the share sheet was opened for it.
 */
export function saveChatAttachment(
  attachment: string,
  messageType?: unknown,
  id?: string,
): Promise<ChatSaveResult> {
  const kind = chatSaveKind(attachment, messageType);
  if (!kind) return Promise.reject(new Error('This message has nothing to save'));

  if (Platform.OS === 'web') {
    const link = document.createElement('a');
    link.href = attachment;
    link.download = chatSaveFileName(attachment, kind);
    link.rel = 'noopener';
    link.click();
    return Promise.resolve('shared');
  }

  return enqueueDownload(`chat-save-${id || attachment}`, async () => {
    if (driveChatFile(attachment)) {
      const file = await loadDriveChatFile(attachment);
      try {
        return await keep(file.uri, file.name, kind);
      } finally {
        // The share sheet may still be reading it.
        setTimeout(file.dispose, 60000);
      }
    }

    if (/^file:/i.test(attachment)) return keep(attachment, chatSaveFileName(attachment, kind), kind);

    const dir = `${(FileSystem as any).cacheDirectory || ''}chat-saves/`;
    try {
      await FileSystem.makeDirectoryAsync(dir, { intermediates: true });
    } catch {
      // Already there.
    }
    const name = chatSaveFileName(attachment, kind);
    const target = `${dir}${Date.now()}-${name}`;
    const result = await FileSystem.downloadAsync(attachment, target);
    if (result.status >= 400) {
      FileSystem.deleteAsync(target, { idempotent: true }).catch(() => {});
      throw new Error(`Download failed (${result.status})`);
    }
    return keep(result.uri, name, kind);
  });
}
