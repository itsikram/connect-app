// What went from phone to phone without the server, kept until the server has
// it as well: messages (both people's), and the reactions, deletions and
// "seen" marks that came after them.
//
// A message is known by its tempId, the name the sending phone gave it. The
// server keeps that name too, so once it has the message, both phones can tell
// that it is the same one and let go of their own copy.
import { idOf } from '../../utils/optimisticMessage';

export interface LanMessage {
  _id: string;
  tempId: string;
  senderId: string;
  receiverId: string;
  message: string;
  attachment?: string;
  messageType: string;
  duration?: number;
  timestamp: string;
  parent?: any;
  reacts: { profile: string; type: string }[];
  isSeen: boolean;
  callType?: string;
  callEvent?: string;
}
interface Item {
  peer: string;
  m: LanMessage;
  /** Written on this phone. */
  mine?: boolean;
  /** The other phone said it has it. */
  got?: boolean;
  /** The server has it. */
  sent?: boolean;
  /** Only ever on the two phones (a call in the chat). */
  local?: boolean;
  tries?: number;
}
/** Something done to a message that the server must still hear. */
export interface LaterAction {
  event: 'reactMessage' | 'removeReactMessage' | 'deleteMessage' | 'seenMessage';
  tempId: string;
  id: string;
  type?: string;
  at: number;
}
export interface MessageRef {
  id?: string;
  tempId?: string;
}
export interface LanStorage {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<unknown>;
}

const KEEP_MS = 30 * 24 * 60 * 60 * 1000;
const MAX_ITEMS = 1500;
const MAX_IDS = 3000;
const SAVE_MS = 150;

export const lanStoreKey = (profileId: string) => `@connect/lan-chat:${profileId}`;
export const isServerId = (id: unknown): id is string => typeof id === 'string' && /^[a-f0-9]{24}$/i.test(id);

interface StoreOptions {
  storage: LanStorage;
  profileId: string;
  /** Where a kept file is now: an iPhone moves the app's folder with every update. */
  placeOf?: (uri: string) => string;
  now?: () => number;
}
export const createLanStore = ({ storage, profileId, placeOf = (uri) => uri, now = Date.now }: StoreOptions) => {
  const key = lanStoreKey(profileId);
  let items: Item[] = [];
  let ids: Record<string, string> = {}; // tempId -> the server's id
  let later: LaterAction[] = [];
  let auto: Record<string, boolean> = {}; // walkie-talkie: joins by itself with this person
  const read = new Set<string>(); // let go of after it was read, this time the app is open
  let timer: ReturnType<typeof setTimeout> | null = null;
  let writing: Promise<unknown> = Promise.resolve();

  const write = () => {
    if (timer) clearTimeout(timer);
    timer = null;
    const text = JSON.stringify({ v: 1, items, ids, later, auto });
    writing = writing.then(() => storage.setItem(key, text)).catch(() => {});
    return writing;
  };
  const save = () => {
    if (!timer) timer = setTimeout(() => void write(), SAVE_MS);
  };

  const loaded = storage
    .getItem(key)
    .then((text) => {
      const kept = text ? JSON.parse(text) : null;
      if (kept?.v !== 1) return;
      const old = now() - KEEP_MS;
      const known = new Set(items.map((item) => item.m.tempId));
      items = [
        ...(Array.isArray(kept.items) ? kept.items : [])
          .filter((item: Item) => item?.m?.tempId && item.peer && !known.has(item.m.tempId) && new Date(item.m.timestamp).getTime() > old)
          .map((item: Item) => (item.m.attachment ? { ...item, m: { ...item.m, attachment: placeOf(item.m.attachment) } } : item)),
        ...items,
      ];
      ids = { ...kept.ids, ...ids };
      later = [...(Array.isArray(kept.later) ? kept.later : []).filter((one: LaterAction) => one?.at > old), ...later];
      auto = { ...kept.auto, ...auto };
    })
    .catch(() => {});

  const is = (ref: MessageRef) => (item: Item) =>
    Boolean((ref.tempId && item.m.tempId === ref.tempId) || (ref.id && (item.m._id === ref.id || ids[item.m.tempId] === ref.id)));
  const find = (ref: MessageRef) => items.find(is(ref));

  /** Both phones are done with it: the chat has the server's copy. */
  const tidy = () => {
    items = items.filter((item) => !(item.sent && (!item.mine || item.got)));
    if (items.length > MAX_ITEMS) items = items.slice(-MAX_ITEMS);
    const names = Object.keys(ids);
    if (names.length > MAX_IDS) names.slice(0, names.length - MAX_IDS).forEach((name) => delete ids[name]);
  };

  return {
    loaded,
    /** False when it is here already. */
    add(peer: string, m: LanMessage, how: { mine?: boolean; local?: boolean } = {}) {
      if (find({ tempId: m.tempId }) || (ids[m.tempId] && !how.mine)) return false;
      items.push({ peer, m, ...how, ...(how.local ? { got: true } : {}) });
      tidy();
      save();
      return true;
    },
    get: (ref: MessageRef) => find(ref)?.m,
    has: (tempId: string) => Boolean(tempId && (find({ tempId }) || ids[tempId])),
    /** I read it (or they read mine) while it was only on the phones. */
    wasRead: (tempId: string) => read.has(tempId) || Boolean(find({ tempId })?.m.isSeen),
    patch(ref: MessageRef, change: Partial<LanMessage>) {
      const item = find(ref);
      if (!item) return false;
      item.m = { ...item.m, ...change };
      save();
      return true;
    },
    remove(ref: MessageRef) {
      const item = find(ref);
      if (!item) return undefined;
      items = items.filter((one) => one !== item);
      save();
      return item;
    },
    clear(peer: string) {
      items = items.filter((item) => item.peer !== peer);
      save();
    },
    /** Marks my messages up to this one as seen, like the server's event does in the chat. */
    seen(ref: MessageRef) {
      const target = find(ref);
      if (!target) return;
      const until = new Date(target.m.timestamp).getTime();
      items.forEach((item) => {
        if (item.peer === target.peer && item.m.senderId === target.m.senderId && new Date(item.m.timestamp).getTime() <= until) {
          item.m = { ...item.m, isSeen: true };
        }
      });
      save();
    },
    of: (peer: string) => items.filter((item) => item.peer === peer).map((item) => item.m),
    /** My messages the other phone has not confirmed yet. */
    waitingFor: (peer: string) => items.filter((item) => item.peer === peer && item.mine && !item.got && !item.local).map((item) => item.m),
    /** My messages the server does not have yet, oldest first. */
    forServer: () => items.filter((item) => item.mine && !item.sent && !item.local).map((item) => item.m),
    got(tempId: string) {
      const item = find({ tempId });
      if (!item || item.got) return;
      item.got = true;
      tidy();
      save();
    },
    /** The other phone has it. */
    isThere: (tempId: string) => Boolean(find({ tempId })?.got),
    /** The server has this message, under this id. True when that is news. */
    learn(tempId: string | undefined, id: unknown) {
      if (!tempId || !isServerId(id)) return false;
      const item = find({ tempId });
      if (!item && ids[tempId] === undefined) return false; // never went over the local network
      if (item) item.sent = true;
      if (item?.m.isSeen) read.add(tempId);
      const news = ids[tempId] !== id;
      ids[tempId] = id;
      tidy();
      save();
      return news;
    },
    /** The server turned it down: true once it is not worth trying again. */
    refused(tempId: string, forGood: boolean) {
      const item = find({ tempId });
      if (!item) return true;
      item.tries = (item.tries || 0) + 1;
      if (forGood || item.tries >= 8) item.sent = true;
      save();
      return Boolean(item.sent);
    },
    serverIdOf: (tempId?: string) => (tempId ? ids[tempId] : undefined),
    addLater(action: LaterAction) {
      const same = (one: LaterAction) =>
        (one.tempId === action.tempId && one.id === action.id) &&
        (one.event === action.event || (/React|react/.test(one.event) && /React|react/.test(action.event)));
      later = [...later.filter((one) => !same(one)), action];
      save();
    },
    laters: () => [...later],
    doneLater(action: LaterAction) {
      later = later.filter((one) => one !== action);
      save();
    },
    autoJoin: (peer: string) => auto[peer],
    setAutoJoin(peer: string, on: boolean) {
      if (auto[peer] === on) return;
      auto[peer] = on;
      save();
    },
    flush: () => (timer ? write() : writing),
  };
};
export type LanStore = ReturnType<typeof createLanStore>;

/**
 * The chat's messages with the ones that only the two phones have. The
 * server's copy wins. `more`: older messages are not loaded yet, so nothing
 * older than the page is put above it.
 */
export const mergeLanMessages = <T extends { _id?: any; tempId?: string; timestamp?: any }>(messages: T[], mine: LanMessage[], more = false): T[] => {
  if (!mine.length) return messages;
  const at = (message: { timestamp?: any }) => new Date(message.timestamp as any).getTime() || 0;
  const from = more && messages.length ? Math.min(...messages.map(at)) : 0;
  const names = new Set(messages.flatMap((message) => [idOf(message?._id), String(message?.tempId || '')]).filter(Boolean));
  const extra = mine
    .filter((m) => !names.has(m.tempId) && !names.has(m._id) && at(m) >= from)
    .map((m) => ({ ...m, timestamp: new Date(m.timestamp), isOptimistic: false }) as unknown as T);
  if (!extra.length) return messages;
  return [...messages, ...extra].map((message, index) => ({ message, index })).sort((a, b) => at(a.message) - at(b.message) || a.index - b.index).map(({ message }) => message);
};
