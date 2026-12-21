import * as FileSystem from 'expo-file-system/legacy';
import { enqueueDownload } from './downloadQueue';
import { saveToDeviceGallery } from './downloads';
import { driveChatFile, loadDriveChatFile } from './privateChatFiles';

const EXTENSIONS: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/gif': 'gif',
  'image/webp': 'webp',
  'image/heic': 'heic',
};

/** A name the phone's gallery understands: the photo's own, with an extension. */
export const photoFileName = (url: string, type?: string) => {
  const last = url.split(/[?#]/)[0].split('/').pop() || '';
  let name = last;
  try {
    name = decodeURIComponent(last);
  } catch {
    // Keep it as it is written in the address.
  }
  name = name.replace(/[^\w.-]+/g, '_');
  if (/\.(jpe?g|png|gif|webp|heic|bmp)$/i.test(name)) return name;
  const extension = EXTENSIONS[(type || '').split(';')[0].trim().toLowerCase()] || 'jpg';
  return `connect-photo-${Date.now()}.${extension}`;
};

/**
 * Saves a photo from a chat in the phone's gallery, after the downloads that
 * were asked for before it. Throws when it could not.
 */
export const savePhoto = (url: string): Promise<void> => enqueueDownload(url, 'Photo', () => save(url));

async function save(url: string): Promise<void> {
  const folder = `${FileSystem.cacheDirectory}save-photo-${Date.now()}/`;
  await FileSystem.makeDirectoryAsync(folder, { intermediates: true });
  try {
    let file: string;
    if (driveChatFile(url)) {
      const loaded = await loadDriveChatFile(url);
      file = folder + photoFileName(loaded.name);
      try {
        await FileSystem.copyAsync({ from: loaded.uri, to: file });
      } finally {
        loaded.dispose();
      }
    } else {
      const { status, headers } = await FileSystem.downloadAsync(url, `${folder}photo`);
      if (status !== 200) throw new Error(`The photo could not be downloaded (${status})`);
      const type = Object.entries(headers || {}).find(([key]) => key.toLowerCase() === 'content-type')?.[1];
      file = folder + photoFileName(url, type);
      await FileSystem.moveAsync({ from: `${folder}photo`, to: file });
    }
    if (!(await saveToDeviceGallery(file))) throw new Error('The gallery did not take the photo');
  } finally {
    FileSystem.deleteAsync(folder, { idempotent: true }).catch(() => {});
  }
}
