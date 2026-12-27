// What can be done with something another app shares to Connect
// (components/ShareTargetSheet.tsx). The rules follow what the server and the
// screens that show the result really take:
//   story  one photo each (stories are shown with <Image>, there is no text)
//   post   text, photos, or one video
//   watch  one video, or a YouTube / Facebook link the server can fetch
//   send   anything; a message has room for one attachment
//   nearby files of any size, with Connect Share
import type { SharedContent, SharedFile } from './shareIntent';
import { extractYouTubeVideoId } from './ytDownload';
import { isFacebookPageUrl } from './fbDownload';
import { canGoNearby } from './connectShare/outbox';

export type ShareChoice = 'story' | 'post' | 'watch' | 'send' | 'nearby';
export type FileKind = 'photo' | 'video' | 'audio' | 'file';
export type ChoiceState = { enabled: boolean; note: string };

/** The server refuses anything above 100 MB, the request around the file included. */
export const MAX_FILE_BYTES = 99_000_000;
export const MAX_STORY_PHOTOS = 10;
export const MAX_PEOPLE = 20;
/** Same limit as editing a message (utils/messageEdit.js on the server). */
export const MAX_MESSAGE_CHARS = 10000;
/** The caption column holds 64 KB; Bangla takes 3 bytes a letter. */
const MAX_CAPTION_BYTES = 60000;

// Pictures <Image> can draw on every phone and browser. Others go as files.
const PHOTO_TYPES = /^image\/(jpe?g|pjpeg|png|gif|webp|bmp|heic|heif)$/i;

export const fileKind = (file: Pick<SharedFile, 'mimeType' | 'name'>): FileKind => {
  const type = (file.mimeType || '').toLowerCase();
  if (PHOTO_TYPES.test(type)) return 'photo';
  if (type.startsWith('video/')) return 'video';
  if (type.startsWith('audio/')) return 'audio';
  return 'file';
};

const LINK = /\b(?:https?:\/\/|www\.)[^\s<>"']+/i;

/** The first link in a text, ready to open; '' when there is none. */
export const firstLink = (text: string): string => {
  const found = LINK.exec(text || '')?.[0].replace(/[.,;:!?)\]}]+$/, '') || '';
  return /^www\./i.test(found) ? `https://${found}` : found;
};

export type VideoLink = { source: 'youtube' | 'facebook'; url: string; videoId: string };

/** A link to one video that the server can put on Watch. */
export const videoLinkIn = (text: string): VideoLink | null => {
  const url = firstLink(text);
  if (!url) return null;
  if (/^https?:\/\/([\w-]+\.)*(youtube\.com|youtu\.be)\//i.test(url)) {
    const videoId = extractYouTubeVideoId(url);
    return videoId ? { source: 'youtube', url, videoId } : null;
  }
  const isVideo = /fb\.watch\/|\/(reels?|videos?|watch)([/?]|$)|\/share\/[rv]\//i.test(url);
  return isFacebookPageUrl(url) && isVideo ? { source: 'facebook', url, videoId: '' } : null;
};

export const utf8Length = (text: string): number => {
  let bytes = 0;
  for (const char of text) {
    const code = char.codePointAt(0) || 0;
    bytes += code < 0x80 ? 1 : code < 0x800 ? 2 : code < 0x10000 ? 3 : 4;
  }
  return bytes;
};

const yes = (note: string): ChoiceState => ({ enabled: true, note });
const no = (note: string): ChoiceState => ({ enabled: false, note });

export const shareChoices = (
  share: Pick<SharedContent, 'text' | 'files'>,
): Record<ShareChoice, ChoiceState> => {
  const { files } = share;
  const text = share.text.trim();
  // Connect Share goes phone to phone (or through the server in parts): no 99 MB limit.
  let nearby = no('Connect Share sends files');
  if (files.some(canGoNearby)) nearby = yes('To a phone nearby or a connect online');
  else if (files.length) nearby = no('Connect Share could not read the file');
  if (files.some(file => file.size > MAX_FILE_BYTES)) {
    const tooBig = no(files.length > 1 ? 'A file is over 99 MB' : 'The file is over 99 MB');
    return { story: tooBig, post: tooBig, watch: tooBig, send: tooBig, nearby };
  }

  const count = (kind: FileKind) => files.filter(file => fileKind(file) === kind).length;
  const photos = count('photo');
  const videos = count('video');
  const onlyPhotos = photos > 0 && photos === files.length;
  const captionFits = utf8Length(text) <= MAX_CAPTION_BYTES;

  let story: ChoiceState;
  if (!photos) story = no('Stories need a photo');
  else if (!onlyPhotos) story = no('Stories take photos only');
  else if (photos > MAX_STORY_PHOTOS) story = no(`Up to ${MAX_STORY_PHOTOS} photos at a time`);
  else if (text) story = yes('The photo only, without the text');
  else story = yes(photos > 1 ? `${photos} stories, shown for 24 hours` : 'Shown for 24 hours');

  let post: ChoiceState;
  if (!captionFits) post = no('The text is too long for a post');
  else if (!files.length) post = yes(firstLink(text) ? 'Share the link on your feed' : 'Share it on your feed');
  else if (onlyPhotos) post = yes('Share it on your feed');
  else if (videos === files.length) {
    post = videos === 1 ? yes('Share it on your feed') : no('Posts take one video at a time');
  } else if (photos + videos === files.length) post = no('Photos or one video, not both');
  else post = no('Posts take photos or a video, not files');

  let watch: ChoiceState;
  if (!files.length) watch = videoLinkIn(text) ? yes('Get this video and put it on Watch') : no('Watch needs a video');
  else if (!videos) watch = no('Watch needs a video');
  else if (videos > 1) watch = no('Watch takes one video at a time');
  else if (files.length > 1) watch = no('Watch takes a video only');
  else if (!captionFits) watch = no('The text is too long for Watch');
  else watch = yes('Add it to Watch');

  return { story, post, watch, send: yes('In a chat, to one or more people'), nearby };
};

/** Splits a long text into messages, at a line or word end where there is one. */
export const splitMessage = (text: string, limit = MAX_MESSAGE_CHARS): string[] => {
  const parts: string[] = [];
  let rest = text.trim();
  while (rest.length > limit) {
    const head = rest.slice(0, limit + 1);
    let cut = Math.max(head.lastIndexOf('\n'), head.lastIndexOf(' '));
    if (cut < limit / 2) {
      cut = limit;
      // Not through the middle of an emoji.
      if (/[\uD800-\uDBFF]/.test(rest[cut - 1])) cut -= 1;
    }
    parts.push(rest.slice(0, cut).trimEnd());
    rest = rest.slice(cut).trimStart();
  }
  if (rest) parts.push(rest);
  return parts;
};

export const formatBytes = (bytes: number): string => {
  if (!(bytes > 0)) return '';
  if (bytes < 1_000_000) return `${Math.max(1, Math.round(bytes / 1000))} KB`;
  return `${(bytes / 1_000_000).toFixed(bytes < 10_000_000 ? 1 : 0)} MB`;
};

/** One line about the share, for the preview. */
export const describeFiles = (files: SharedFile[]): string => {
  if (!files.length) return '';
  const kinds = new Set(files.map(fileKind));
  const kind = kinds.size === 1 ? [...kinds][0] : 'file';
  const word = kind === 'audio' ? 'audio file' : kind;
  const size = formatBytes(files.reduce((sum, file) => sum + (file.size || 0), 0));
  const what = files.length === 1 ? files[0].name || `1 ${word}` : `${files.length} ${word}s`;
  return size ? `${what} · ${size}` : what;
};
