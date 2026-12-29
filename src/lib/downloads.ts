import { AppState, Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as FileSystem from 'expo-file-system/legacy';
import { DOWNLOAD_CANCELLED } from './downloadQueue';
import { saveThumbnail } from './mediaThumbnails';
import { PLAY_STORE } from '../config/store';

export const GALLERY_ALBUM_NAME = 'Connect';

// Use document directory for downloads on all platforms
export const DOWNLOADS_DIR = `${(FileSystem as any).documentDirectory || ''}downloads/`;
/** Videos picked for the media player with the phone's own picker (playerVideoFiles.ts). */
export const PLAYER_VIDEOS_DIR = `${(FileSystem as any).documentDirectory || ''}player-videos/`;

async function getMediaLibrary() {
  // These helpers use the function-based MediaLibrary API. Expo SDK 57
  // requires the legacy entry point when using these functions.
  return import('expo-media-library/legacy');
}

export type DownloadKind = 'video' | 'audio';

export type DownloadItem = {
  name: string;
  path: string;
  uri: string;
  size: number;
  mtime?: Date;
  kind: DownloadKind;
  /** Address of its picture, which is also on the phone (mediaThumbnails.ts). */
  thumbnail: string;
  /** Its real name. The file name has only plain letters, so it can't hold it. */
  title?: string;
  /** The YouTube video it was made from. */
  youtubeId?: string;
};

/** What a file name can't say about a download. */
export type DownloadDetails = { title?: string; youtubeId?: string };

const THUMBNAILS_KEY = '@download_thumbnails'; // file name -> thumbnail address
const DETAILS_KEY = '@download_details'; // file name -> DownloadDetails

async function readThumbnails(): Promise<Record<string, string>> {
  try {
    const parsed = JSON.parse((await AsyncStorage.getItem(THUMBNAILS_KEY)) || '{}');
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

async function readDetails(): Promise<Record<string, DownloadDetails>> {
  try {
    const parsed = JSON.parse((await AsyncStorage.getItem(DETAILS_KEY)) || '{}');
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

// One change at a time: downloads can finish together.
let thumbnailsChange: Promise<void> = Promise.resolve();

function rememberThumbnail(name: string, url: string | null): Promise<void> {
  thumbnailsChange = thumbnailsChange
    .then(async () => {
      const all = await readThumbnails();
      if ((all[name] || null) === url) return;
      if (url) all[name] = url;
      else delete all[name];
      await AsyncStorage.setItem(THUMBNAILS_KEY, JSON.stringify(all));
    })
    .catch(() => {});
  return thumbnailsChange;
}

function rememberDetails(name: string, details: DownloadDetails | null): Promise<void> {
  thumbnailsChange = thumbnailsChange
    .then(async () => {
      const all = await readDetails();
      const next: DownloadDetails = {};
      if (details?.title) next.title = details.title;
      if (details?.youtubeId) next.youtubeId = details.youtubeId;
      const has = Object.keys(next).length > 0;
      if (!has && !all[name]) return;
      if (has) all[name] = next;
      else delete all[name];
      await AsyncStorage.setItem(DETAILS_KEY, JSON.stringify(all));
    })
    .catch(() => {});
  return thumbnailsChange;
}

export function toFileUri(path: string): string {
  if (!path) return '';
  if (/^(file|content|ph|assets-library|http):/i.test(path)) return path;
  return `file://${path}`;
}

// An iPhone moves the app's folder when the app is updated, so the address of a
// download that was written down earlier can point at the old place. The file
// itself moved along: its name still finds it.
const DOCUMENTS = String((FileSystem as any).documentDirectory || '');
const OWN_FOLDERS = [DOWNLOADS_DIR, PLAYER_VIDEOS_DIR].map((dir) => ({
  dir,
  tail: `/${dir.split('/').filter(Boolean).slice(-2).join('/')}/`,
}));

/** Where a download written down as `uri` is now. Anything else comes back as it is. */
export function currentDownloadUri(uri: string): string {
  if (!DOCUMENTS || !uri || !/^file:/i.test(uri)) return uri;
  for (const { dir, tail } of OWN_FOLDERS) {
    if (uri.startsWith(dir)) return uri;
    const at = uri.lastIndexOf(tail);
    const name = at < 0 ? '' : uri.slice(at + tail.length);
    if (name && !name.includes('/')) return `${dir}${name}`;
  }
  return uri;
}

export function mediaKindFromName(name: string): DownloadKind {
  return /\.(mp3|m4a|aac|wav|ogg)$/i.test(name) ? 'audio' : 'video';
}

export async function ensureDownloadsDir(): Promise<string> {
  try {
    const exists = await FileSystem.getInfoAsync(DOWNLOADS_DIR);
    if (!exists.exists) {
      await FileSystem.makeDirectoryAsync(DOWNLOADS_DIR, { intermediates: true });
    }
  } catch (_) {}
  return DOWNLOADS_DIR;
}

// A file gets its real name only once it is complete. Until then it ends in
// this, so one cut off half-way is never listed or taken for a saved video.
const PART = '.part';
let leftoversRemoved: Promise<void> | null = null;

/** Half files from when the app was closed during a download. */
function removeLeftovers(): Promise<void> {
  leftoversRemoved = leftoversRemoved || (async () => {
    try {
      const names = await FileSystem.readDirectoryAsync(DOWNLOADS_DIR);
      for (const name of names.filter((n) => n.endsWith(PART))) {
        await FileSystem.deleteAsync(`${DOWNLOADS_DIR}${name}`, { idempotent: true });
      }
    } catch (_) {}
  })();
  return leftoversRemoved;
}

// The gallery can ask the user something, which waits until the app is opened.
const GALLERY_TIMEOUT_MS = 60000;

const withTimeout = <T>(work: Promise<T>, ms: number): Promise<T> => {
  let timer: ReturnType<typeof setTimeout>;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error('Timed out')), ms);
  });
  return Promise.race([work, timeout]).finally(() => clearTimeout(timer));
};

export type DownloadSaveOptions = {
  onProgress?: (percent: number, written: number, total: number) => void;
  extension?: 'mp4' | 'mp3' | 'm4a';
  isCancelled?: () => boolean;
  exactName?: boolean;
  /** The video's or song's picture, saved with it. */
  thumbnail?: string;
  /** Its real name and where it came from, kept with it (DownloadDetails). */
  details?: DownloadDetails;
};

export function sanitizeFileName(name: string): string {
  return name.replace(/[^a-zA-Z0-9._-]+/g, '-').replace(/^-+|-+$/g, '').substring(0, 100);
}

function ensureExtension(name: string, ext: string): string {
  const clean = sanitizeFileName(name) || `file-${Date.now()}`;
  if (new RegExp(`\\.${ext}$`, 'i').test(clean)) return clean;
  const withoutExt = clean.replace(/\.[a-z0-9]+$/i, '');
  return `${withoutExt}.${ext}`;
}

async function uniqueFilePath(dir: string, name: string): Promise<string> {
  let candidate = `${dir}${name}`;
  const info = await FileSystem.getInfoAsync(candidate);
  if (!info.exists) return candidate;
  const dot = name.lastIndexOf('.');
  const stem = dot > 0 ? name.slice(0, dot) : name;
  const ext = dot > 0 ? name.slice(dot) : '';
  let i = 1;
  while (true) {
    const next = `${dir}${stem}-${i}${ext}`;
    const nextInfo = await FileSystem.getInfoAsync(next);
    if (!nextInfo.exists) return next;
    i += 1;
  }
}

export async function downloadVideoAndSave(
  url: string,
  suggestedName?: string,
  options: DownloadSaveOptions = {},
): Promise<string> {
  await ensureDownloadsDir();
  await removeLeftovers();
  const ext = options.extension || 'mp4';
  const extRe = new RegExp(`\\.(${ext}|mp4|mp3|m4a)(\\b|$)`, 'i');

  const urlObj = new URL(url);
  let path = urlObj.pathname || '';
  if (path.endsWith('/')) path = path.replace(/\/+$/, '');
  let candidate = path.split('/').pop() || '';
  try { candidate = decodeURIComponent(candidate); } catch (_) {}
  if (!extRe.test(candidate)) {
    const match = decodeURIComponent(path).match(new RegExp(`([^\\/]+\\.(${ext}|mp4|mp3|m4a))(?:$|\\/)`, 'i'));
    if (match && match[1]) candidate = match[1];
  }
  if (!candidate) {
    candidate = `${ext === 'mp3' || ext === 'm4a' ? 'audio' : 'video'}-${Date.now()}.${ext}`;
  }

  const baseName = ensureExtension(suggestedName || candidate, ext);
  const toFile = options.exactName
    ? `${DOWNLOADS_DIR}${baseName}`
    : await uniqueFilePath(DOWNLOADS_DIR, baseName);

  if (options.exactName) {
    const existing = await FileSystem.getInfoAsync(toFile);
    if (existing.exists) {
      options.onProgress?.(100, (existing as any).size || 0, (existing as any).size || 0);
      return toFileUri(toFile);
    }
  }

  if (Platform.OS !== 'web') {
    await requestGalleryPermission();
  }

  // No phone notifications for downloads: progress shows in the app.
  const partFile = `${toFile}${PART}`;

  try {
    let stopped = false;
    const downloadResumable = FileSystem.createDownloadResumable(
      url,
      partFile,
      {},
      (downloadProgressInfo) => {
        if (options.isCancelled?.()) {
          if (!stopped) {
            stopped = true;
            downloadResumable.cancelAsync().catch(() => {});
          }
          return;
        }
        const total = downloadProgressInfo.totalBytesExpectedToWrite || 0;
        const written = downloadProgressInfo.totalBytesWritten || 0;
        const pct = total > 0 ? Math.min(99, Math.round((written / total) * 100)) : 0;
        options.onProgress?.(pct, written, total);
      }
    );

    const result = await downloadResumable.downloadAsync();

    if (options.isCancelled?.()) {
      throw new Error(DOWNLOAD_CANCELLED);
    }

    if (result && result.status === 200) {
      await FileSystem.moveAsync({ from: partFile, to: toFile });
      options.onProgress?.(100, 0, 0);
      const savedUri = toFileUri(toFile);
      // Also without any: an older file of this name may have left its own.
      await rememberDetails(toFile.slice(DOWNLOADS_DIR.length), options.details || null);
      if (options.thumbnail) {
        await rememberThumbnail(toFile.slice(DOWNLOADS_DIR.length), options.thumbnail);
        // The picture is an extra: without it the download is still good.
        await saveThumbnail(options.thumbnail).catch(() => null);
      }
      if (Platform.OS !== 'web') {
        try {
          await withTimeout(saveToDeviceGallery(savedUri), GALLERY_TIMEOUT_MS);
        } catch (galleryError) {
          console.warn('Gallery save failed, file remains in Downloads:', galleryError);
        }
      }

      return savedUri;
    }

    throw new Error(`Download failed with status ${result?.status}`);
  } catch (error) {
    try { await FileSystem.deleteAsync(partFile, { idempotent: true }); } catch (_) {}
    throw error;
  }
}

const ADD_ONLY = PLAY_STORE && Platform.OS === 'android';

async function requestGalleryPermission(): Promise<boolean> {
  try {
    const MediaLibrary = await getMediaLibrary();
    // The Google Play version may add files to the gallery, not read it.
    if (ADD_ONLY) {
      const known = await MediaLibrary.getPermissionsAsync(true);
      if (known.granted || AppState.currentState !== 'active') return known.granted;
      return (await MediaLibrary.requestPermissionsAsync(true)).granted;
    }
    const granular = ['video', 'audio', 'photo'] as any[];
    if (AppState.currentState !== 'active') {
      const known = await MediaLibrary.getPermissionsAsync(false, granular);
      return known.status === 'granted' || known.accessPrivileges === 'limited';
    }
    let permission = await MediaLibrary.requestPermissionsAsync(false, granular);
    if (permission.status !== 'granted') {
      permission = await MediaLibrary.requestPermissionsAsync(true, granular);
    }
    return permission.status === 'granted' || permission.accessPrivileges === 'limited';
  } catch (error) {
    console.warn('Gallery permission request failed:', error);
    return false;
  }
}

/**
 * Creates the file inside the album. Saving first and moving it there makes
 * Android ask "Allow Connect to modify this video?" every time, and nobody can
 * answer that while the app is off the screen.
 */
export async function createInAlbum(uri: string, MediaLibrary: any): Promise<void> {
  const existing = await MediaLibrary.getAlbumAsync(GALLERY_ALBUM_NAME);
  if (existing) {
    await MediaLibrary.createAssetAsync(uri, existing);
    return;
  }
  await MediaLibrary.createAlbumAsync(GALLERY_ALBUM_NAME, undefined, false, uri);
}

export async function saveToDeviceGallery(fileUri: string): Promise<boolean> {
  const uri = toFileUri(fileUri);
  const granted = await requestGalleryPermission();
  if (!granted) {
    console.warn('Photos/Gallery permission was not granted');
    return false;
  }
  const MediaLibrary = await getMediaLibrary();

  // Finding the "Connect" album means reading the gallery.
  if (ADD_ONLY) {
    try {
      await MediaLibrary.saveToLibraryAsync(uri);
      return true;
    } catch (saveError) {
      console.error('Failed to save media to Gallery:', saveError);
      return false;
    }
  }

  try {
    await createInAlbum(uri, MediaLibrary);
    return true;
  } catch (albumError) {
    // Music, for one, is not allowed in the pictures folder the album is in.
    console.warn('Could not save into the album, saving outside it:', albumError);
  }

  try {
    await MediaLibrary.createAssetAsync(uri);
    return true;
  } catch (createError) {
    console.warn('createAssetAsync failed, trying saveToLibraryAsync:', createError);
  }

  try {
    await MediaLibrary.saveToLibraryAsync(uri);
    return true;
  } catch (saveError) {
    console.warn('saveToLibraryAsync failed:', saveError);
  }

  try {
    const name = uri.split('/').pop() || `media-${Date.now()}.mp4`;
    const cacheUri = `${(FileSystem as any).cacheDirectory || ''}${name}`;
    await FileSystem.copyAsync({ from: uri, to: cacheUri });
    await MediaLibrary.createAssetAsync(toFileUri(cacheUri));
    return true;
  } catch (copyError) {
    console.error('Failed to save media to Photos/Gallery:', copyError);
    return false;
  }
}

export async function listDownloads(): Promise<DownloadItem[]> {
  await ensureDownloadsDir();
  try {
    const [files, thumbnails, details] = await Promise.all([
      FileSystem.readDirectoryAsync(DOWNLOADS_DIR),
      readThumbnails(),
      readDetails(),
    ]);
    const mediaFiles = files.filter((name) => /\.(mp4|mp3|m4a|mov|webm)$/i.test(name));

    const fileInfos = await Promise.all(
      mediaFiles.map(async (name) => {
        const path = `${DOWNLOADS_DIR}${name}`;
        const info = await FileSystem.getInfoAsync(path);
        return {
          name,
          path,
          uri: toFileUri(path),
          size: (info as any).size || 0,
          mtime: (info as any).modificationTime ? new Date((info as any).modificationTime) : undefined,
          kind: mediaKindFromName(name),
          thumbnail: thumbnails[name] || '',
          title: details[name]?.title || undefined,
          youtubeId: details[name]?.youtubeId || undefined,
        };
      })
    );

    return fileInfos;
  } catch (error) {
    console.error('Error listing downloads:', error);
    return [];
  }
}

export async function deleteDownload(path: string): Promise<void> {
  try { 
    await FileSystem.deleteAsync(path);
    await rememberThumbnail(path.split('/').pop() || '', null);
    await rememberDetails(path.split('/').pop() || '', null);
  } catch (_) {}
}

