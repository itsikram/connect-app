/**
 * Thumbnails of videos and songs, kept on the phone so they also show without a
 * connection: those of saved videos, and of the Media player's tracks. Their
 * notification covers (mediaCover.ts) are kept in the same folder.
 */
import { useCallback, useMemo, useState } from 'react';
import { Platform } from 'react-native';
import { Directory, File, Paths } from 'expo-file-system';
import * as LegacyFileSystem from 'expo-file-system/legacy';
import { keyFor } from './urlKey';

const FOLDER = 'thumbnails';
const MAX_FILES = 1500; // about 40 KB each
const MAX_BYTES = 5 * 1024 ** 2; // more than this is no thumbnail

let files: Map<string, string> | null = null; // file name -> URI
const pending = new Map<string, Promise<string | null>>();

const folder = () => new Directory(Paths.document, FOLDER);
const thumbnailName = (url: string) => `${keyFor(url)}.jpg`;
const isRemote = (url: string) => /^https?:/i.test(url);
// Some old Watch posts have their video in the field of the picture, and a video
// of the phone itself is its own picture: the phone draws that from the video.
// Never read one as a picture, which takes the whole film into memory.
export const isVideo = (url: string) =>
  /^(ph|content):/i.test(url) ||
  /\.(mp4|m4v|mov|webm|m3u8|mkv|avi|3gpp?|3g2|ts|m2ts|mts|mpe?g|m2v|wmv|asf|flv|f4v|ogv|vob|divx)([?#]|$)/i.test(url);

/** What is on the phone, read once (also drops half-done and surplus files). */
function saved(): Map<string, string> {
  if (files) return files;
  files = new Map();
  if (Platform.OS === 'web') return files;
  try {
    const dir = folder();
    if (!dir.exists) return files;
    const entries = dir.list().filter((entry): entry is File => entry instanceof File);
    const good = entries.filter(entry => entry.name.endsWith('.jpg'));
    const surplus = good.length > MAX_FILES
      ? good
          .sort((a, b) => (a.lastModified || 0) - (b.lastModified || 0))
          .splice(0, good.length - MAX_FILES)
      : [];
    [...entries.filter(entry => !entry.name.endsWith('.jpg')), ...surplus].forEach(entry => {
      try { entry.delete(); } catch (_) {}
    });
    good.forEach(entry => files!.set(entry.name, entry.uri));
  } catch (error) {
    console.warn('Could not read saved thumbnails', error);
  }
  return files;
}

/** A picture saved under this name, or null. */
export const pictureOnPhone = (name: string): string | null => saved().get(name) || null;

/** Saves a picture: `write` puts it at the URI it is given, or returns false. */
export function savePicture(
  name: string,
  write: (to: string) => Promise<boolean>,
): Promise<string | null> {
  const ready = pictureOnPhone(name);
  if (ready || Platform.OS === 'web') return Promise.resolve(ready);
  const running = pending.get(name);
  if (running) return running;

  const job = (async () => {
    const dir = folder();
    if (!dir.exists) dir.create({ intermediates: true, idempotent: true });
    const uri = new File(dir, name).uri;
    const part = `${uri}.part`;
    try {
      if (!(await write(part))) return null;
      await LegacyFileSystem.moveAsync({ from: part, to: uri });
      saved().set(name, uri);
      return uri;
    } finally {
      LegacyFileSystem.deleteAsync(part, { idempotent: true }).catch(() => {});
    }
  })()
    .catch(() => null)
    .finally(() => pending.delete(name));
  pending.set(name, job);
  return job;
}

/** The copy of a thumbnail that is on the phone (or a file that always was). */
export function thumbnailOnPhone(url?: string): string | null {
  if (!url) return null;
  if (isRemote(url)) return pictureOnPhone(thumbnailName(url));
  return isVideo(url) ? null : url;
}

/** Keeps a thumbnail on the phone. Resolves to its file, or null. */
export function saveThumbnail(url?: string): Promise<string | null> {
  if (!url || isVideo(url)) return Promise.resolve(null);
  if (!isRemote(url)) return Promise.resolve(url);
  return savePicture(thumbnailName(url), async to => {
    const task = LegacyFileSystem.createDownloadResumable(url, to, {}, progress => {
      if (progress.totalBytesWritten > MAX_BYTES) task.cancelAsync().catch(() => {});
    });
    const result = await task.downloadAsync();
    const type = Object.entries(result?.headers || {}).find(
      ([name]) => name.toLowerCase() === 'content-type',
    )?.[1];
    return result?.status === 200 && (!type || /^image\//i.test(type));
  });
}

/** Keeps several, one after another. */
export async function saveThumbnails(urls: (string | undefined)[]) {
  for (const url of new Set(urls)) await saveThumbnail(url);
}

/**
 * What to show for a thumbnail: the copy on the phone, else its own address.
 * Decided once per thumbnail, so a copy saved meanwhile doesn't make it blink.
 */
export function useThumbnail(url = '') {
  const sources = useMemo(
    () => [...new Set([thumbnailOnPhone(url), url])].filter((uri): uri is string => !!uri),
    [url],
  );
  const [failed, setFailed] = useState({ url, count: 0 });
  const count = failed.url === url ? failed.count : 0;
  const onError = useCallback(() => setFailed({ url, count: count + 1 }), [url, count]);
  return { uri: sources[count] || '', onError };
}
