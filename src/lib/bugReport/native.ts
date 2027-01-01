import { DeviceEventEmitter, NativeModules, Platform } from 'react-native';
import type { Box } from './reportText';
import type { ScreenElement } from './marks';

/*
 * Pictures and videos of the screen.
 *   Android: android/app/src/main/java/com/connect/app/bugreport
 *   iPhone:  modules/connect-bug-report (only Connect's own screens)
 * Missing in Expo Go: there only written notes and chosen pictures work, and
 * the marks are not drawn on them.
 */

export type Picture = { uri: string; w: number; h: number; elements: ScreenElement[] };
export type Video = { uri?: string; durationMs?: number; error?: string };
export type MarkedPicture = { uri: string; marks: Array<Box & { text: string }> };

type NativeAnswer = { uri: string; width: number; height: number; elements?: string };
type NativePart = {
  takePicture(): Promise<NativeAnswer>;
  startRecording(): Promise<void>;
  stopRecording(): void | Promise<void>;
  frameAt(uri: string, timeMs: number): Promise<NativeAnswer>;
  importPicture(uri: string): Promise<NativeAnswer>;
  drawMarks(pictures: string): Promise<NativeAnswer>;
  isCovered?(): Promise<boolean>;
  addListener?(name: string, listener: (video: Video) => void): { remove(): void };
};

const VIDEO_EVENT = 'ConnectBugVideo';

let part: NativePart | null | undefined;
const native = (): NativePart | null => {
  if (part === undefined) {
    try {
      part =
        Platform.OS === 'android'
          ? NativeModules.ConnectBugReport || null
          : require('expo-modules-core').requireOptionalNativeModule('ConnectBugReport') || null;
    } catch {
      part = null;
    }
  }
  return part ?? null;
};
const needed = (): NativePart => {
  const found = native();
  if (!found) throw new Error('This needs the installed app.');
  return found;
};

export const canCapture = () => native() !== null;

const elementsOf = (json?: string): ScreenElement[] => {
  try {
    const list = JSON.parse(json || '[]');
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
};
const pictureOf = (answer: NativeAnswer): Picture => ({
  uri: answer.uri,
  w: answer.width,
  h: answer.height,
  elements: elementsOf(answer.elements),
});

export const takePicture = async () => pictureOf(await needed().takePicture());
export const frameAt = async (uri: string, timeMs: number) => pictureOf(await needed().frameAt(uri, timeMs));

/** A chosen picture, upright and not too big. */
export const importPicture = async (asset: { uri: string; width: number; height: number }): Promise<Picture> =>
  native() ? pictureOf(await needed().importPicture(asset.uri)) : { uri: asset.uri, w: asset.width || 1, h: asset.height || 1, elements: [] };

/** One picture with the numbered marks on it; several come under each other. */
export const drawMarks = async (pictures: MarkedPicture[]): Promise<string> =>
  native() ? (await needed().drawMarks(JSON.stringify(pictures))).uri : pictures[0].uri;

/** Resolves once it runs; rejects with code "cancelled" when the person says no. */
export const startRecording = async () => {
  await needed().startRecording();
};
export const stopRecording = () => {
  Promise.resolve(native()?.stopRecording()).catch(() => {});
};

/** The end of every recording, whoever stopped it. */
export const onVideo = (listener: (video: Video) => void): (() => void) => {
  const found = native();
  if (!found) return () => {};
  const sub =
    Platform.OS === 'android' ? DeviceEventEmitter.addListener(VIDEO_EVENT, listener) : found.addListener?.(VIDEO_EVENT, listener);
  return () => sub?.remove();
};

/** iPhone can't show the editor while another sheet is open. */
export const isCovered = async () => {
  try {
    return Boolean(await native()?.isCovered?.());
  } catch {
    return false;
  }
};
