// Tap two phones together to join a nearby game (NFC), Ludo or chess.
//
// In a tap each phone gives the other a small "card": the host's card holds
// its room (addresses, port, game id), a joining phone's card only says who
// it is. Android phones can answer as a card and read; an iPhone can only
// read. Every reader writes its own card back, so whichever of the two
// phones hosts, the other one ends up with the room:
//
//   Android host  + Android guest: the guest reads the host
//   Android host  + iPhone guest:  the iPhone reads the host
//   iPhone host   + Android guest: the iPhone reads the guest and writes its room to it
//   iPhone        + iPhone:        not possible, neither can answer
//
// The tap only hands over where the game is. The two phones still have to be
// on the same Wi-Fi or hotspot to play.
import { LAN_PORT, LAN_VERSION, LUDO_LAN, type LanAddress, type LanGame, type LanIdentity, type LanRoom, type LanStatus } from './session';

/** A card is one NFC frame; the native side refuses more than this many bytes. */
export const TAP_MAX_BYTES = 240;
const NAME_BYTES = 36;

export type TapCard =
  | { role: 'host'; name: string; ips: string[]; port: number; gameId: string }
  | { role: 'guest'; name: string };

export const utf8Length = (text: string) => {
  let bytes = 0;
  for (const char of text) {
    const code = char.codePointAt(0) || 0;
    bytes += code < 0x80 ? 1 : code < 0x800 ? 2 : code < 0x10000 ? 3 : 4;
  }
  return bytes;
};

/** As much of a name as fits `maxBytes` (a Bangla letter takes three). */
const clip = (name: string | null | undefined, maxBytes: number) => {
  let out = '';
  let used = 0;
  // Quotes and backslashes would grow when written as JSON; names do not need them.
  for (const char of String(name || '').replace(/["\\\u0000-\u001f]/g, '').trim()) {
    const size = utf8Length(char);
    if (used + size > maxBytes) break;
    out += char;
    used += size;
  }
  return out.trim();
};

const isIp = (value: unknown): value is string => {
  if (typeof value !== 'string') return false;
  const parts = value.split('.');
  return parts.length === 4 && parts.every((part) => /^\d{1,3}$/.test(part) && Number(part) <= 255);
};

/** The part of a game its cards need. */
export type TapGame = Pick<LanGame, 'app' | 'title' | 'isGameId'>;

/** The card a hosting phone gives out, or null while it has no room or no address. */
export const hostCard = (
  me: Pick<LanIdentity, 'name'>,
  status: Pick<LanStatus, 'role' | 'gameId' | 'port' | 'hostIp'>,
  own: LanAddress[],
  game: TapGame = LUDO_LAN,
): string | null => {
  if (status.role !== 'host' || !status.gameId) return null;
  const ips: string[] = [];
  [status.hostIp, ...own.map((address) => address.ip)].forEach((ip) => {
    if (isIp(ip) && !ips.includes(ip) && ips.length < 3) ips.push(ip);
  });
  if (!ips.length) return null;
  const write = (count: number) =>
    JSON.stringify({ a: game.app, v: LAN_VERSION, r: 'h', n: clip(me.name, NAME_BYTES), i: ips.slice(0, count), p: status.port || LAN_PORT, g: status.gameId });
  for (let count = ips.length; count >= 1; count -= 1) {
    const text = write(count);
    if (utf8Length(text) <= TAP_MAX_BYTES) return text;
  }
  return null;
};

/** The card of a phone that wants to join. */
export const guestCard = (me: Pick<LanIdentity, 'name'>, game: TapGame = LUDO_LAN) =>
  JSON.stringify({ a: game.app, v: LAN_VERSION, r: 'g', n: clip(me.name, NAME_BYTES) });

/** What the other phone's card says, or null when it is not a card this version understands. */
export const readCard = (text: unknown, game: TapGame = LUDO_LAN): TapCard | null => {
  let raw: any = null;
  try {
    raw = typeof text === 'string' ? JSON.parse(text) : null;
  } catch {
    return null;
  }
  if (!raw || typeof raw !== 'object' || raw.a !== game.app || raw.v !== LAN_VERSION) return null;
  const name = clip(typeof raw.n === 'string' ? raw.n : '', 80) || 'Player';
  if (raw.r === 'g') return { role: 'guest', name };
  if (raw.r !== 'h') return null;
  const ips = Array.isArray(raw.i) ? raw.i.filter(isIp).slice(0, 4) : [];
  const port = Number(raw.p);
  const gameId = typeof raw.g === 'string' ? raw.g : '';
  if (!ips.length || !Number.isInteger(port) || port < 1024 || port > 65535 || !game.isGameId(gameId) || gameId.length > 64) return null;
  return { role: 'host', name, ips, port, gameId };
};

export type TapOutcome =
  /** The other phone hosts: join its game. */
  | { kind: 'join'; card: Extract<TapCard, { role: 'host' }> }
  /** This phone hosts and the other one now has the room. */
  | { kind: 'sent'; name: string }
  | { kind: 'both_host'; name: string }
  | { kind: 'no_host'; name: string }
  | { kind: 'unknown' };

/** What a tap means for a phone that is hosting (`mine` = 'host') or looking for a game. */
export const tapOutcome = (mine: 'host' | 'guest', theirs: TapCard | null): TapOutcome => {
  if (!theirs) return { kind: 'unknown' };
  if (mine === 'guest') return theirs.role === 'host' ? { kind: 'join', card: theirs } : { kind: 'no_host', name: theirs.name };
  return theirs.role === 'guest' ? { kind: 'sent', name: theirs.name } : { kind: 'both_host', name: theirs.name };
};

/** Words for the person when a tap did not lead to a game. */
export const tapProblem = (outcome: TapOutcome, title = 'Ludo'): string => {
  if (outcome.kind === 'no_host') return `${outcome.name} isn't hosting a game. One of you taps Host a game first, then tap the phones again.`;
  if (outcome.kind === 'both_host') return `${outcome.name} is hosting a game too. One of you leaves their room and joins the other.`;
  if (outcome.kind === 'unknown') return `That phone has another game or a different version of Connect open. Open ${title} on both, update Connect if it still fails, and try again.`;
  return '';
};

/** Words for an error code from the native side (TapEvent 'error', TapScan.error); '' for nothing to say. */
export const tapErrorText = (code: string | undefined, title = 'Ludo'): string => {
  switch (code) {
    case 'cancelled':
    case 'timeout':
    case undefined:
      return '';
    case 'not_ready':
      return `Open ${title} on the other phone, tap Nearby, and try again.`;
    case 'not_connect':
    case 'not_a_phone':
      return `That isn't a phone with Connect ${title} open. On the other phone open ${title} and tap Nearby.`;
    case 'lost':
      return 'The phones moved apart too soon. Hold them back to back for a second.';
    case 'busy':
      return 'NFC is busy. Close the other NFC window and try again.';
    case 'unavailable':
      return "NFC isn't available in this copy of Connect. Use the list or the room number.";
    default:
      return "The tap didn't work. Try again, or use the room number.";
  }
};

type Finder = {
  findAt(me: LanIdentity | null, ips: string[], port: number): Promise<LanRoom[]>;
  joinRoom(me: LanIdentity, room: Pick<LanRoom, 'ip' | 'port' | 'gameId'>): Promise<{ ok: boolean; gameId?: string; message?: string }>;
};

export type TapJoin = { ok: true; gameId: string; take: boolean } | { ok: false; message: string };

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * Joins the game a host's card points to. The tap works across networks, the
 * game does not: when the host cannot be reached, the message says to join
 * its Wi-Fi or hotspot.
 */
export const joinFromCard = async (
  lan: Finder,
  me: LanIdentity,
  card: Extract<TapCard, { role: 'host' }>,
  { tries = 2, gapMs = 600 }: { tries?: number; gapMs?: number } = {},
): Promise<TapJoin> => {
  let room: LanRoom | null = null;
  for (let attempt = 0; attempt < tries && !room; attempt += 1) {
    if (attempt) await wait(gapMs);
    const rooms = await lan.findAt(me, card.ips, card.port).catch(() => [] as LanRoom[]);
    room = rooms.find((found) => found.gameId === card.gameId) || null;
  }
  if (!room) {
    return {
      ok: false,
      message: `Found ${card.name}'s game, but this phone can't reach it. Join the same Wi-Fi as ${card.name} (or their hotspot), then tap again.`,
    };
  }
  if (!room.member) {
    if (room.status !== 'lobby') return { ok: false, message: `${card.name}'s game has already started.` };
    if (room.open < 1) return { ok: false, message: `${card.name}'s game is full.` };
  }
  const joined = await lan.joinRoom(me, room);
  if (!joined.ok || !joined.gameId) return { ok: false, message: joined.message || "Couldn't join that game." };
  return { ok: true, gameId: joined.gameId, take: !room.member };
};
