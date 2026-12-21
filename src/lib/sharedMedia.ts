// The photos, files and links two people sent each other in a chat.
// The website has the same rules in web/src/utils/sharedMedia.js.
import { messageLinks } from './messageLinks';
import { driveChatFile } from './privateChatFiles';

export type SharedKind = 'images' | 'files' | 'links';
export type SharedFileType = 'voice' | 'music' | 'video' | 'pdf' | 'archive' | 'file';

export type SharedItem = {
  key: string;
  kind: SharedKind;
  url: string;
  name: string;
  /** What sort of file it is; only files have one. */
  type?: SharedFileType;
  /** A file in the sender's own Drive: it needs the signed-in request. */
  isPrivate?: boolean;
  text: string;
  timestamp?: string;
  senderId?: string;
};

// Anything else (including a name without an extension) is an uploaded picture,
// the same way the chat bubble treats it.
const FILE_RE =
  /\.(mp4|m4v|mov|webm|mkv|avi|m3u8|mp3|m4a|aac|wav|ogg|oga|opus|flac|pdf|zip|rar|7z|apk|docx?|xlsx?|pptx?|csv|txt|json)$/i;
const AUDIO_RE = /\.(mp3|m4a|aac|wav|ogg|oga|opus|flac)$/i;
const VIDEO_RE = /\.(mp4|m4v|mov|webm|mkv|avi|m3u8)$/i;

const decoded = (value: string) => {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
};

const fileName = (url: string) => decoded(url.split(/[?#]/)[0].split('/').pop() || '');

const fileType = (name: string): SharedFileType => {
  if (AUDIO_RE.test(name)) return 'music';
  if (VIDEO_RE.test(name)) return 'video';
  if (/\.pdf$/i.test(name)) return 'pdf';
  if (/\.(zip|rar|7z|apk)$/i.test(name)) return 'archive';
  return 'file';
};

type Found = Pick<SharedItem, 'kind' | 'url' | 'name' | 'type' | 'isPrivate'>;

const attachmentItem = (message: any): Found | null => {
  const url = typeof message?.attachment === 'string' ? message.attachment : '';
  const privateKind = driveChatFile(url)?.[2];
  const isPrivate = !!privateKind;
  if (!isPrivate && !/^https?:\/\//i.test(url)) return null;

  if (message.messageType === 'audio' || privateKind === 'voice') {
    return { kind: 'files', url, isPrivate, name: 'Voice message', type: 'voice' };
  }
  if (privateKind === 'file') {
    return { kind: 'files', url, isPrivate, name: 'Drive file', type: 'file' };
  }
  const name = isPrivate ? 'Drive photo' : fileName(url);
  return !isPrivate && FILE_RE.test(name)
    ? { kind: 'files', url, isPrivate, name, type: fileType(name) }
    : { kind: 'images', url, isPrivate, name };
};

// Not `new URL(...)`: React Native's own version of it cannot read the host.
const linkItem = (url: string): Found => ({
  kind: 'links',
  url,
  name:
    /^https?:\/\/(?:[^/?#@]*@)?([^/?#:]+)/i.exec(url)?.[1].toLowerCase().replace(/^www\./, '') || url,
});

/** Chat messages (newest first) -> the photos, files and links in them. */
export const sharedMediaItems = (messages: any): SharedItem[] => {
  const items: SharedItem[] = [];
  const seenLinks = new Set<string>();
  (Array.isArray(messages) ? messages : []).forEach((message, index) => {
    const id = message?._id || message?.id || index;
    const add = (found: Found) =>
      items.push({
        ...found,
        key: `${id}:${items.length}`,
        text: message.message || '',
        timestamp: message.timestamp,
        senderId: message.senderId,
      });

    const attachment = attachmentItem(message);
    if (attachment) add(attachment);
    messageLinks({ message: message?.message }).forEach(url => {
      if (seenLinks.has(url)) return;
      seenLinks.add(url);
      add(linkItem(url));
    });
  });
  return items;
};

export const searchSharedMedia = (items: SharedItem[], term: string) => {
  const needle = term.trim().toLowerCase();
  if (!needle) return items;
  return items.filter(item =>
    `${item.name} ${item.url} ${item.text}`.toLowerCase().includes(needle),
  );
};

/** How many photos, files and links there are, for the tabs. */
export const countByKind = (items: SharedItem[]) => {
  const counts: Record<SharedKind, number> = { images: 0, files: 0, links: 0 };
  items.forEach(item => {
    counts[item.kind] += 1;
  });
  return counts;
};

/** "PDF" for report.pdf; nothing for a voice message or a private Drive file. */
export const fileTypeLabel = (item: SharedItem) =>
  /\.([a-z0-9]{2,5})$/i.exec(item.name)?.[1].toUpperCase() || '';

export const isPlayable = (item: SharedItem) => item.type === 'voice' || item.type === 'music';

/** What comes after the site's name in a link, in letters people can read. */
export const linkPath = (url: string) => decoded(url.replace(/^https?:\/\/[^/]+\/?/i, ''));

const validDate = (timestamp?: string) => {
  const date = timestamp ? new Date(timestamp) : null;
  return date && !Number.isNaN(date.getTime()) ? date : null;
};

const monthLabel = (date: Date | null, now: Date) => {
  if (!date) return 'Earlier';
  const months = (now.getFullYear() - date.getFullYear()) * 12 + now.getMonth() - date.getMonth();
  if (months === 0) return 'This month';
  if (months === 1) return 'Last month';
  return date.toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
};

/** "Dec 20", with the year when it is not this one. */
export const shortDate = (timestamp?: string, now = new Date()) => {
  const date = validDate(timestamp);
  if (!date) return '';
  return date.toLocaleDateString(undefined, {
    day: 'numeric',
    month: 'short',
    year: date.getFullYear() === now.getFullYear() ? undefined : 'numeric',
  });
};

export type MonthGroup = { label: string; items: { item: SharedItem; index: number }[] };

/** Items (newest first) in month groups, each item with its place in the whole list. */
export const groupByMonth = (items: SharedItem[], now = new Date()): MonthGroup[] => {
  const groups: MonthGroup[] = [];
  items.forEach((item, index) => {
    const label = monthLabel(validDate(item.timestamp), now);
    const last = groups[groups.length - 1];
    if (last?.label === label) last.items.push({ item, index });
    else groups.push({ label, items: [{ item, index }] });
  });
  return groups;
};
