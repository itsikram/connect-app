/**
 * Videos for the media player from the phone's own picker, which needs no
 * permission: for the Google Play version, and for people who do not let
 * Connect see their videos (phoneVideos.ts is the other way).
 *
 * That picker hands over copies in the cache, which the phone may empty at any
 * time. They are moved to a folder of the app, so the playlist still plays
 * tomorrow, and are deleted when the video is removed from the library.
 */
import * as ImagePicker from 'expo-image-picker';
import * as FileSystem from 'expo-file-system/legacy';
import { PLAYER_VIDEOS_DIR } from './downloads';

/** A video chosen for the player: `url` plays it, `name` is its file name. */
export type PickedVideo = { id: string; url: string; name: string };

/** More at once would make Up next slow to draw. */
export const MAX_VIDEOS_AT_ONCE = 100;

/** 'My song.mp4' -> 'My song' */
export const titleFromFileName = (name: string) =>
  name.replace(/\.[a-z0-9]{2,5}$/i, '').trim() || name;

/** 65 -> '1:05', 3725 -> '1:02:05' */
export const lengthOf = (seconds: number) => {
  const two = (value: number) => String(value).padStart(2, '0');
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  return hours
    ? `${hours}:${two(minutes)}:${two(seconds % 60)}`
    : `${minutes}:${two(seconds % 60)}`;
};

/**
 * Android's picker keeps the real name to itself: the file is called after its
 * number on the phone ('1000000041.mp4'), which tells a person nothing.
 */
const pickedName = (asset: ImagePicker.ImagePickerAsset, index: number) => {
  const name = asset.fileName || '';
  if (name && !/^\d+$/.test(titleFromFileName(name))) return name;
  const seconds = Math.round((asset.duration || 0) / 1000);
  return `Video ${index + 1}${seconds > 0 ? ` · ${lengthOf(seconds)}` : ''}`;
};

const extensionOf = (...names: (string | null | undefined)[]) => {
  for (const name of names) {
    const match = /\.([a-z0-9]{2,5})$/i.exec(String(name || '').split(/[?#]/)[0]);
    if (match) return match[1].toLowerCase();
  }
  return 'mp4';
};

async function keep(uri: string, name: string): Promise<string> {
  try {
    await FileSystem.makeDirectoryAsync(PLAYER_VIDEOS_DIR, { intermediates: true }).catch(() => {});
    const to = `${PLAYER_VIDEOS_DIR}${name}`;
    await FileSystem.moveAsync({ from: uri, to });
    return to;
  } catch (error) {
    // It plays from the cache for as long as it is there.
    console.warn('Could not keep a picked video', error);
    return uri;
  }
}

/** Opens the phone's picker. Null when nothing was chosen. */
export async function pickWithPhonePicker(): Promise<PickedVideo[] | null> {
  const result = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: ['videos'],
    allowsMultipleSelection: true,
    orderedSelection: true,
    selectionLimit: MAX_VIDEOS_AT_ONCE,
    allowsEditing: false,
    quality: 1,
    // iPhone: the video as it is, not converted first.
    videoExportPreset: ImagePicker.VideoExportPreset?.Passthrough,
    preferredAssetRepresentationMode:
      ImagePicker.UIImagePickerPreferredAssetRepresentationMode?.Current,
  });
  const assets = result.canceled ? [] : (result.assets || []).filter((asset) => asset?.uri);
  if (!assets.length) return null;
  const now = Date.now();
  const picked: PickedVideo[] = [];
  for (const [index, asset] of assets.entries()) {
    const id = `file-${now}-${index}`;
    const url = await keep(asset.uri, `${now}-${index}.${extensionOf(asset.uri, asset.fileName)}`);
    picked.push({ id, url, name: pickedName(asset, index) });
  }
  return picked;
}

/** Deletes our own copy of a picked video. The person's own video stays. */
export async function deletePlayerVideo(url: string): Promise<void> {
  if (!url.startsWith(PLAYER_VIDEOS_DIR)) return;
  await FileSystem.deleteAsync(url, { idempotent: true }).catch(() => {});
}
