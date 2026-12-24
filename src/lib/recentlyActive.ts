// Who to show in the Messages screen's people row after the connects who are
// online now: the connects who were online most recently, newest first.

type LastSeenMap = Record<string, string | number | undefined | null>;

/** How many people the row holds at most (online ones included). */
export const PEOPLE_ROW_LIMIT = 20;

const toMs = (value: unknown): number => {
  if (!value) return 0;
  const ms = value instanceof Date ? value.getTime() : new Date(value as any).getTime();
  return Number.isFinite(ms) && ms > 0 ? ms : 0;
};

/**
 * When a connect was last online, in ms (0 when not known). The live presence
 * map is newer than what came with the profile, so it wins.
 */
export const lastSeenMs = (connect: any, lastSeen?: LastSeenMap | null): number => {
  const id = connect?._id != null ? String(connect._id) : '';
  return toMs(id && lastSeen ? lastSeen[id] : null) || toMs(connect?.lastActive);
};

/**
 * Connects who are not online now and whose last time online is known,
 * newest first. Same time: by name, so the order does not jump about.
 */
export const recentlyActiveConnects = <T extends { _id?: string; fullName?: string }>(
  connects: T[] | null | undefined,
  onlineIds: Set<string>,
  lastSeen?: LastSeenMap | null,
  limit: number = PEOPLE_ROW_LIMIT,
): T[] => {
  if (!Array.isArray(connects) || limit <= 0) return [];
  const seen = new Set<string>();
  const rows: { connect: T; at: number }[] = [];
  connects.forEach(connect => {
    const id = connect?._id != null ? String(connect._id) : '';
    if (!id || seen.has(id) || onlineIds.has(id)) return;
    seen.add(id);
    const at = lastSeenMs(connect, lastSeen);
    if (at) rows.push({ connect, at });
  });
  rows.sort(
    (a, b) =>
      b.at - a.at ||
      String(a.connect.fullName || '').localeCompare(String(b.connect.fullName || '')),
  );
  return rows.slice(0, limit).map(row => row.connect);
};

/** "3m", "2h", "5d", "3w", "4mo", "2y": small enough for a mark on a picture. */
export const shortAgo = (at: number, now: number = Date.now()): string => {
  if (!at) return '';
  const minutes = Math.max(1, Math.floor((now - at) / 60000));
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `${days}d`;
  if (days < 30) return `${Math.floor(days / 7)}w`;
  if (days < 365) return `${Math.floor(days / 30)}mo`;
  return `${Math.floor(days / 365)}y`;
};

/** The same, in words, for screen readers: "active 3 minutes ago". */
export const spokenAgo = (at: number, now: number = Date.now()): string => {
  if (!at) return '';
  const minutes = Math.max(1, Math.floor((now - at) / 60000));
  const say = (count: number, unit: string) =>
    `active ${count} ${unit}${count === 1 ? '' : 's'} ago`;
  if (minutes < 60) return say(minutes, 'minute');
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return say(hours, 'hour');
  const days = Math.floor(hours / 24);
  if (days < 7) return say(days, 'day');
  if (days < 30) return say(Math.floor(days / 7), 'week');
  if (days < 365) return say(Math.floor(days / 30), 'month');
  return say(Math.floor(days / 365), 'year');
};
