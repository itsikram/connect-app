/**
 * Grouping for the chat list. Messages from one person sent close together
 * form a group: only the last one shows the avatar and the bubble "tail", and
 * the bubbles sit close. A new day starts with a date chip.
 *
 * The chat list is inverted (newest first), so for the item at `index` the
 * NEWER neighbour is index - 1 (drawn below it) and the OLDER one is
 * index + 1 (drawn above it).
 */

export const GROUP_GAP_MS = 5 * 60 * 1000;

type Groupable = {
  senderId?: unknown;
  timestamp?: unknown;
  createdAt?: unknown;
  messageType?: unknown;
};

export const messageTime = (m?: Groupable | null): number => {
  if (!m) return NaN;
  const raw = (m.timestamp ?? m.createdAt) as any;
  const time = raw instanceof Date ? raw.getTime() : new Date(raw).getTime();
  return Number.isFinite(time) ? time : NaN;
};

const dayKey = (time: number) => {
  const d = new Date(time);
  return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
};

export const sameDay = (a: number, b: number) =>
  Number.isFinite(a) && Number.isFinite(b) && dayKey(a) === dayKey(b);

/** Whether two messages belong to the same group. Call notes stand alone. */
export const sameGroup = (a?: Groupable | null, b?: Groupable | null) => {
  if (!a || !b) return false;
  if (a.messageType === 'call' || b.messageType === 'call') return false;
  if (String(a.senderId) !== String(b.senderId)) return false;
  const ta = messageTime(a);
  const tb = messageTime(b);
  if (!Number.isFinite(ta) || !Number.isFinite(tb)) return false;
  return Math.abs(ta - tb) <= GROUP_GAP_MS && sameDay(ta, tb);
};

export type GroupInfo = {
  /** Top of a group: more space above it. */
  first: boolean;
  /** Bottom of a group: avatar, tail and time. */
  last: boolean;
  /** Starts a new day: show the date chip above it. */
  newDay: boolean;
};

export function groupInfo(list: readonly Groupable[], index: number): GroupInfo {
  const item = list[index];
  const newer = index > 0 ? list[index - 1] : null;
  const older = index + 1 < list.length ? list[index + 1] : null;
  const time = messageTime(item);
  return {
    first: !sameGroup(item, older),
    last: !sameGroup(item, newer),
    newDay: !older || !sameDay(time, messageTime(older)),
  };
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

/** "Today", "Yesterday", "Monday" within a week, "21 Dec", "21 Dec 2025". */
export function dayLabel(time: number, now: number = Date.now()): string {
  if (!Number.isFinite(time)) return '';
  const d = new Date(time);
  const startOf = (t: number) => {
    const x = new Date(t);
    x.setHours(0, 0, 0, 0);
    return x.getTime();
  };
  const days = Math.round((startOf(now) - startOf(time)) / 86400000);
  if (days === 0) return 'Today';
  if (days === 1) return 'Yesterday';
  if (days > 1 && days < 7) return DAYS[d.getDay()];
  const base = `${d.getDate()} ${MONTHS[d.getMonth()]}`;
  return d.getFullYear() === new Date(now).getFullYear() ? base : `${base} ${d.getFullYear()}`;
}

/** "6:23 PM". */
export function shortTime(time: number): string {
  if (!Number.isFinite(time)) return '';
  const d = new Date(time);
  const h = d.getHours();
  const m = String(d.getMinutes()).padStart(2, '0');
  return `${h % 12 || 12}:${m} ${h < 12 ? 'AM' : 'PM'}`;
}

const FILE_NAME_RE =
  /^[^\s\\/]{1,200}\.(jpe?g|png|gif|webp|heic|heif|bmp|svg|mp4|mov|m4v|webm|3gp|mkv|mp3|m4a|aac|wav|ogg|opus|pdf|docx?|xlsx?|pptx?|txt|csv|zip|rar|apk)$/i;

/**
 * A message whose text is only the attached file's name
 * ("Screenshot_20261222_010145.jpg") says nothing: the chat hides that text.
 */
export function isFileNameCaption(text: unknown, attachment: unknown): boolean {
  if (typeof text !== 'string' || typeof attachment !== 'string' || !attachment.trim()) return false;
  return FILE_NAME_RE.test(text.trim());
}
