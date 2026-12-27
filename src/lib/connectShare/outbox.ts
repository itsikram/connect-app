import type { Directory as DirectoryType } from 'expo-file-system';
import type { SharedFile } from '../shareIntent';
import type { PickedFile } from './native';

/**
 * Files another app shared to Connect and that go on with Connect Share.
 * The share sheet's copies are deleted when the share is finished
 * (lib/shareIntent.ts finishShare), so they are moved here first. Old ones
 * are removed when Connect Share starts.
 */
const FOLDER = 'connect-share-out';
const KEEP_MS = 24 * 60 * 60 * 1000;

// Loaded when used, like lib/shareIntent.ts: tests and Expo Go start without it.
const fs = () => require('expo-file-system') as typeof import('expo-file-system');
const outbox = () => {
  const { Directory, Paths } = fs();
  return new Directory(Paths.cache, FOLDER);
};

/** Moves the files and returns where they are now (the old place when a move fails). */
export async function takeSharedFiles(uris: string[]): Promise<string[]> {
  if (!uris.length) return [];
  const { Directory, File } = fs();
  let target: DirectoryType;
  try {
    const root = outbox();
    if (!root.exists) root.create({ intermediates: true, idempotent: true });
    target = new Directory(root, String(Date.now()));
    target.create({ idempotent: true });
  } catch {
    return uris;
  }
  const moved: string[] = [];
  for (const uri of uris) {
    try {
      const file = new File(uri);
      await file.move(target);
      moved.push(file.uri);
    } catch {
      moved.push(uri);
    }
  }
  return moved;
}

/** Connect Share can read it: a real file, or the original on Android. */
export const canGoNearby = (file: SharedFile): boolean => !!file.original || /^file:/i.test(file.uri);

/**
 * What Connect Share sends for a share: on Android the originals, which are
 * not deleted with the share; else the copies, moved out of it.
 */
export async function filesForNearby(shared: SharedFile[]): Promise<PickedFile[]> {
  const files = shared.filter(canGoNearby);
  const copies = files.filter((file) => !file.original).map((file) => file.uri);
  const moved = await takeSharedFiles(copies);
  return files.map((file) => ({
    uri: file.original || moved[copies.indexOf(file.uri)],
    name: file.name,
    size: file.size,
    mime: file.mimeType,
  }));
}

/** Deletes batches older than a day. */
export function cleanOutbox(now = Date.now()) {
  try {
    const { Directory } = fs();
    const root = outbox();
    if (!root.exists) return;
    for (const entry of root.list()) {
      const at = Number(entry.name);
      if (entry instanceof Directory && Number.isFinite(at) && now - at > KEEP_MS) {
        try {
          entry.delete();
        } catch {
          /* in use: next time */
        }
      }
    }
  } catch {
    /* nothing to clean */
  }
}
