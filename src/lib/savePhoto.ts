import * as FileSystem from 'expo-file-system/legacy';
import { enqueueDownload } from './downloadQueue';
import { saveToDeviceGallery } from './downloads';

/** Saves a photo from the internet in the phone's gallery. Throws when that did not work. */
export const savePhoto = (url: string): Promise<void> =>
  enqueueDownload(url, 'Photo', async () => {
    const extension = /\.(png|webp|gif|heic)(?:$|[?#])/i.exec(url)?.[1].toLowerCase() || 'jpg';
    const file = `${FileSystem.cacheDirectory}connect-photo-${Date.now()}.${extension}`;
    try {
      const { status } = await FileSystem.downloadAsync(url, file);
      if (status !== 200) throw new Error('The photo could not be downloaded.');
      if (!(await saveToDeviceGallery(file))) {
        throw new Error('The photo could not be saved. Check that Connect may save photos.');
      }
    } finally {
      await FileSystem.deleteAsync(file, { idempotent: true }).catch(() => {});
    }
  });
