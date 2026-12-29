/**
 * The videos that are on the phone, for adding many of them to the media player
 * at once (PhoneVideoPicker.tsx). They play from where they are: nothing is
 * copied, so it is quick and takes no room, however long the videos are.
 *
 * The Google Play version may not look into the gallery and does not have this;
 * it uses the phone's own picker (playerVideoFiles.ts).
 */
import { Platform } from 'react-native';
import type { PickedVideo } from './playerVideoFiles';

export type PhoneVideo = {
  /** Its address in the phone's gallery. */
  id: string;
  /** Its file name. */
  name: string;
  /** Length in seconds; 0 when the phone does not know. */
  seconds: number;
};

/** May Connect see every video, only those the person chose, or none? */
export type VideoAccess = 'all' | 'some' | 'no' | 'never';

// The class-based part of the library. The function-based one ('/legacy') also
// asks for permission to write, which Android 11 and 12 no longer give, and
// then lists nothing there.
// Loaded with the first list, not when the player opens.
const getMediaLibrary = (): typeof import('expo-media-library') => require('expo-media-library');

const accessFrom = (permission: any): VideoAccess => {
  if (permission?.accessPrivileges === 'limited') return 'some';
  if (permission?.granted) return 'all';
  // 'never': the phone does not ask again; only its settings can change it.
  return permission?.canAskAgain === false ? 'never' : 'no';
};

/** Asks only when the person has not answered yet, or when `ask` is on. */
export async function videoAccess(ask: boolean): Promise<VideoAccess> {
  const library = getMediaLibrary();
  const known = accessFrom(await library.getPermissionsAsync(false, ['video']));
  if (!ask || known === 'all' || known === 'some') return known;
  return accessFrom(await library.requestPermissionsAsync(false, ['video']));
}

/** With access to some videos only: lets the person choose which ones. */
export async function chooseMoreVideos(): Promise<void> {
  const library = getMediaLibrary();
  await library.presentPermissionsPicker(['video']);
}

/** Tells when videos come or go. Returns what to call to stop that. */
export async function watchPhoneVideos(onChange: () => void): Promise<() => void> {
  const library = getMediaLibrary();
  const subscription = library.addListener(() => onChange());
  return () => subscription.remove();
}

// The first part is on the screen at once, also with thousands of videos.
const FIRST_PART = 100;
const NEXT_PARTS = 1000;

/**
 * All videos on the phone, newest first. They come in parts: `onVideos` gets
 * everything found so far, and returns false to stop.
 */
export async function listPhoneVideos(onVideos: (videos: PhoneVideo[]) => boolean): Promise<void> {
  const { AssetField, MediaType, Query } = getMediaLibrary();
  // Android has no recording date for a video that was downloaded or received.
  const key = Platform.OS === 'ios' ? AssetField.CREATION_TIME : AssetField.MODIFICATION_TIME;
  const seen = new Set<string>();
  const found: PhoneVideo[] = [];
  let offset = 0;
  for (;;) {
    const size = offset ? NEXT_PARTS : FIRST_PART;
    const part = await new Query()
      .eq(AssetField.MEDIA_TYPE, MediaType.VIDEO)
      .orderBy({ key, ascending: false })
      .limit(size)
      .offset(offset)
      .exeForMetadata();
    part.forEach((video) => {
      // A video that arrives meanwhile moves the others along.
      if (seen.has(video.id)) return;
      seen.add(video.id);
      found.push({
        id: video.id,
        name: video.filename || 'Video',
        seconds: Math.round((video.duration || 0) / 1000),
      });
    });
    if (!onVideos([...found]) || part.length < size) return;
    offset += size;
  }
}

/**
 * What the player needs to play them. A video that is gone by now is left out.
 *
 * On Android that is the file and not its place in the gallery, which is only a
 * number: on another phone (Up next can be saved to the account) the same
 * number is another video.
 */
export async function toPickedVideos(videos: PhoneVideo[]): Promise<PickedVideo[]> {
  const { Asset } = getMediaLibrary();
  const picked = await Promise.all(
    videos.map(async ({ id, name }) => {
      if (Platform.OS === 'ios') return { id: `phone-${id}`, url: id, name };
      try {
        const url = await new Asset(id).getUri();
        return url ? { id: `phone-${id}`, url, name } : null;
      } catch (error) {
        console.warn('Could not find a video of this phone', error);
        return null;
      }
    }),
  );
  return picked.filter((video): video is PickedVideo => !!video);
}
