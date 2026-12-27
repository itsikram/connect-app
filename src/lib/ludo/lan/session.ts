// A game on the local network: one phone hosts the match, the others on the
// same Wi-Fi or hotspot join it. No internet is needed. Ludo's rules for the
// hosting phone are in ./gameHost.ts; chess uses the same session with its own
// (src/lib/chess/lan.ts). What differs between games is in `LanGame`.
//
// The session gives the board the same three calls the online game uses
// (emit with an answer, on, off), so the screen does not care whether the
// game lives on the Connect server or on a phone in the room.
//
// Phones talk over a plain TCP connection, one JSON object per line:
//   guest -> host  {t:'hello', app, v, pid}                 who is hosting here?
//   host  -> guest {t:'room', app, v, room|null}
//   guest -> host  {t:'req', id, pid, event, payload}       same events as online
//   host  -> guest {t:'res', id, result}
//   host  -> guest {t:'ev', event, payload}                 ludo:state and friends
import { createLanGameHost, isLanGameId, type HostResult, type Timings } from './gameHost';
import type { LanEvent, LanNative } from './native';

export const LAN_PORT = 53330;
export const LAN_APP = 'connect-ludo';
export const LAN_VERSION = 1;

const SCAN_TIMEOUT_MS = 550;
const CONNECT_TIMEOUT_MS = 2500;
const RECONNECT_EVERY_MS = 1500;
const REQUEST_STALE_MS = 9000; // an unanswered request this old means the link is dead
const IDLE_CONNECTION_MS = 60000; // a guest that said nothing for this long is dropped
const PORT_RETRIES = 4; // tries to get LAN_PORT back before hosting on another port
const PORT_RETRY_MS = 200;

/** The hosting phone's side of a game: the same actions the server's game host answers. */
export interface LanHost {
  handle(action: string, profileId: string, payload?: any, ctx?: any): HostResult;
  describe(gameId: string, profileId: string): any;
  shutdown(reason?: string): void;
}

export interface LanHostOptions {
  emit: (target: string, event: string, payload: any) => void;
  now: () => number;
  timings?: Partial<Timings>;
  pathLength?: number;
}

/** What the session needs to know about the game it carries. */
export interface LanGame {
  /** Name on the wire: a phone looking for one game never sees another's rooms. */
  app: string;
  /** Events are `<prefix>:state`, the players of a game `<prefix>_<gameId>`. */
  prefix: string;
  /** As people know it. */
  title: string;
  isGameId: (gameId?: string | null) => boolean;
  createHost: (options: LanHostOptions) => LanHost;
  /** Events that open the board (its player gets every state from then on), and the host's action for each. */
  opens: Record<string, string>;
  /** Events that are plain actions of the host. */
  actions: Record<string, string>;
}

/**
 * A phone hosts or joins one match at a time, whichever game it is, and all
 * games share one port and one native module. Whoever starts a match takes
 * the turn; the session that had it ends its own first.
 */
export const createLanTurn = () => {
  let holder: { release: () => void } | null = null;
  return {
    take(next: { release: () => void }) {
      const before = holder;
      holder = next;
      if (before && before !== next) before.release();
    },
    /** False while another game's session is using the phone's network side. */
    has: (one: { release: () => void }) => !holder || holder === one,
  };
};
export type LanTurn = ReturnType<typeof createLanTurn>;

export type LanAddress = { ip: string; prefix: number; hotspot?: boolean };

export interface LanIdentity {
  profileId: string;
  name?: string;
  avatar?: string | null;
  cover?: string | null;
}

export interface LanRoom {
  ip: string;
  port: number;
  gameId: string;
  status: 'lobby' | 'playing' | 'ended';
  playerCount: number;
  joined: number;
  open: number;
  hostName: string;
  hostAvatar: string | null;
  /** This player already has a seat (came back after leaving the screen). */
  member: boolean;
  players: { kind: string; name: string; color: string }[];
}

export interface LanStatus {
  role: 'none' | 'host' | 'guest';
  gameId: string | null;
  connected: boolean;
  /** Short number the host reads out so others can join by hand. */
  code: string | null;
  hostIp: string | null;
  port: number;
  /** The newest `<prefix>:state` of the match. */
  lastState: any;
}

type Ack = (result: any) => void;
type Listener = (...args: any[]) => void;

const str = (value: any) => (value == null ? '' : String(value));

const parseLine = (text: string): any => {
  try {
    const value = JSON.parse(text);
    return value && typeof value === 'object' ? value : null;
  } catch {
    return null;
  }
};

const octets = (ip: string) => {
  const parts = str(ip).split('.').map((part) => Number(part));
  return parts.length === 4 && parts.every((n) => Number.isInteger(n) && n >= 0 && n <= 255) ? parts : null;
};

/** The room number for a host address: its last number on ordinary home Wi-Fi. */
export const roomCodeFor = (address: LanAddress | null | undefined) => {
  const parts = address ? octets(address.ip) : null;
  if (!parts) return null;
  return Number(address!.prefix) >= 24 ? String(parts[3]) : `${parts[2]}.${parts[3]}`;
};

/** Addresses a typed room number can mean, given this phone's own addresses. */
export const ipsFromRoomCode = (code: string, own: LanAddress[]) => {
  const groups = str(code)
    .split(/[^0-9]+/)
    .filter(Boolean)
    .map((part) => Number(part));
  if (!groups.length || groups.some((n) => n > 255)) return [];
  if (groups.length >= 4) return [groups.slice(0, 4).join('.')];
  const out: string[] = [];
  own.forEach((address) => {
    const parts = octets(address.ip);
    if (!parts) return;
    const ip =
      groups.length === 1
        ? `${parts[0]}.${parts[1]}.${parts[2]}.${groups[0]}`
        : `${parts[0]}.${parts[1]}.${groups[0]}.${groups[1]}`;
    if (ip !== address.ip && !out.includes(ip)) out.push(ip);
  });
  return out;
};

/** Every other address on this phone's part of the network (the router or hotspot owner first). */
export const neighbourIps = (own: LanAddress[]) => {
  const out: string[] = [];
  const mine = new Set(own.map((address) => address.ip));
  own.forEach((address) => {
    const parts = octets(address.ip);
    if (!parts) return;
    const base = `${parts[0]}.${parts[1]}.${parts[2]}.`;
    for (const last of [1, ...Array.from({ length: 253 }, (_, i) => i + 2)]) {
      const ip = `${base}${last}`;
      if (!mine.has(ip) && !out.includes(ip)) out.push(ip);
    }
  });
  return out;
};

export const LUDO_LAN: LanGame = {
  app: LAN_APP,
  prefix: 'ludo',
  title: 'Ludo',
  isGameId: isLanGameId,
  createHost: (options) => createLanGameHost(options),
  opens: { join: 'join', accept: 'accept', 'state:get': 'state', 'players:get': 'state' },
  actions: {
    'invites:dismiss': 'decline',
    decline: 'decline',
    start: 'start',
    roll: 'roll',
    move: 'move',
    pause: 'pause',
    resume: 'resume',
    'replace:bot': 'replaceBot',
    'seat:update': 'updateSeat',
  },
};

export interface LanSessionOptions {
  native: LanNative;
  /** This phone's addresses on Wi-Fi or its own hotspot. */
  addresses: () => Promise<LanAddress[]>;
  game?: LanGame;
  /** Shared by the sessions of every game on this phone. */
  turn?: LanTurn;
  timings?: Partial<Timings>;
  pathLength?: number;
  now?: () => number;
}

export const createLanSession = ({
  native,
  addresses,
  game = LUDO_LAN,
  turn = createLanTurn(),
  timings,
  pathLength,
  now = () => Date.now(),
}: LanSessionOptions) => {
  const named = (event: string) => `${game.prefix}:${event}`;
  const STATE = named('state');
  const REMOVED = named('game:removed');
  const self = {
    release: () => {
      leave();
      if (closeTimer) closeListenerNow();
    },
  };

  let role: LanStatus['role'] = 'none';
  let gameId: string | null = null;
  let connected = false;
  let code: string | null = null;
  let hostIp: string | null = null;
  let port = 0;
  let lastState: any = null;
  let identity: LanIdentity | null = null;

  const listeners = new Map<string, Set<Listener>>();
  const watchers = new Set<() => void>();
  let status: LanStatus = { role, gameId, connected, code, hostIp, port, lastState };

  const changed = () => {
    status = { role, gameId, connected, code, hostIp, port, lastState };
    watchers.forEach((fn) => {
      try {
        fn();
      } catch {}
    });
  };

  // Events and answers reach the screen after the current call returns, in
  // order, the way socket messages do.
  const defer = (fn: () => void) => {
    Promise.resolve().then(() => {
      try {
        fn();
      } catch {}
    });
  };

  const deliver = (event: string, payload: any) => {
    if (event === STATE && payload?.gameId === gameId) lastState = payload;
    const set = listeners.get(event);
    if (!set) return;
    [...set].forEach((fn) => {
      try {
        fn(payload);
      } catch {}
    });
  };

  // ------------------------------------------------------------------ host

  let host: LanHost | null = null;
  // Guests' connections: who they say they are and the games they follow.
  const conns = new Map<string, { ip: string; pid: string; rooms: Set<string>; seen: number }>();
  const localRooms = new Set<string>();
  let sweeper: ReturnType<typeof setInterval> | null = null;

  const sendTo = (conn: string, message: any) => {
    native.send(conn, JSON.stringify(message)).catch(() => false);
  };

  // gameHost -> players: a game's room or one player's own channel.
  const route = (target: string, event: string, payload: any) => {
    if (target.startsWith(`${game.prefix}_`)) {
      const id = target.slice(game.prefix.length + 1);
      conns.forEach((info, conn) => {
        if (info.rooms.has(id)) sendTo(conn, { t: 'ev', event, payload });
      });
      if (localRooms.has(id)) defer(() => deliver(event, payload));
      if (event === STATE && id === gameId) {
        lastState = payload;
        defer(changed);
      }
      return;
    }
    if (target.startsWith('user_')) {
      const pid = target.slice(5);
      conns.forEach((info, conn) => {
        if (info.pid === pid) sendTo(conn, { t: 'ev', event, payload });
      });
      if (identity && pid === identity.profileId) defer(() => deliver(event, payload));
    }
  };

  /** One request from a player (this phone's own or a guest's), like the server's socket handlers. */
  const dispatch = (
    connKey: string,
    pid: string,
    event: string,
    payload: any,
    rooms: Set<string>,
    emitToCaller: (event: string, payload: any) => void,
  ): HostResult | { serverTs: number } => {
    if (!host) return { ok: false, error: 'not_found', message: 'This game no longer exists.' };
    const id = str(payload?.gameId);
    const name = event.startsWith(`${game.prefix}:`) ? event.slice(game.prefix.length + 1) : '';
    const ctx = { socketId: connKey };
    const call = (action: string) => host!.handle(action, pid, { ...(payload || {}), gameId: id }, ctx);

    if (name === 'ping') {
      if (pid && id) {
        rooms.add(id);
        host.handle('presence', pid, { gameId: id }, ctx);
      }
      return { serverTs: now() };
    }
    if (name === 'games:get') return host.handle('games', pid, {}, ctx);
    if (!pid) return { ok: false, error: 'auth', message: 'Sign in to play.' };
    if (name === 'invite' || name === 'reinvite') {
      return { ok: false, error: 'unsupported', message: `Players nearby join from ${game.title} on their own phone.` };
    }
    if (!id) return { ok: false, error: 'bad_request' };

    if (game.opens[name]) {
      rooms.add(id);
      const result = call(game.opens[name]);
      if (!result.ok) {
        if (result.error === 'not_found') {
          rooms.delete(id);
          emitToCaller(REMOVED, { gameId: id, reason: 'not_found', serverTs: now() });
        }
      } else if (result.state) {
        emitToCaller(STATE, result.state);
      }
      return result;
    }
    if (game.actions[name]) return call(game.actions[name]);
    if (name === 'leave') {
      const result = call('leave');
      rooms.delete(id);
      return result;
    }
    if (name === 'board:closed') {
      rooms.delete(id);
      return host.handle('away', pid, { gameId: id }, ctx);
    }
    return { ok: false, error: 'unknown_action' };
  };

  const onGuestLine = (conn: string, text: string) => {
    const info = conns.get(conn);
    const message = parseLine(text);
    if (!info || !message) return;
    info.seen = now();
    if (message.t === 'hello') {
      const room = host && gameId && message.app === game.app ? host.describe(gameId, str(message.pid)) : null;
      sendTo(conn, { t: 'room', app: game.app, v: LAN_VERSION, room: room && room.status !== 'ended' ? room : null });
      return;
    }
    if (message.t !== 'req') return;
    // A connection speaks for one player: the first id it gives.
    if (!info.pid) info.pid = str(message.pid);
    const event = str(message.event);
    const result =
      event === named('create')
        ? { ok: false, error: 'host_only', message: 'Only the host starts the game.' }
        : dispatch(conn, info.pid, event, message.payload, info.rooms, (ev, payload) =>
            sendTo(conn, { t: 'ev', event: ev, payload }),
          );
    sendTo(conn, { t: 'res', id: message.id, result });
  };

  const dropGuest = (conn: string) => {
    const info = conns.get(conn);
    if (!info) return;
    conns.delete(conn);
    if (host && info.pid) {
      info.rooms.forEach((id) => host!.handle('away', info.pid, { gameId: id }, { socketId: conn }));
    }
  };

  // Closing the listener also closes every guest's connection, so guests get a
  // moment to receive "the host ended the game" first.
  let closeTimer: ReturnType<typeof setTimeout> | null = null;
  const closeListenerNow = () => {
    if (closeTimer) clearTimeout(closeTimer);
    closeTimer = null;
    native.stopListening();
  };

  const stopHosting = () => {
    if (sweeper) clearInterval(sweeper);
    sweeper = null;
    const hadGuests = conns.size > 0;
    host?.shutdown('host_left');
    host = null;
    conns.clear();
    localRooms.clear();
    if (!hadGuests) closeListenerNow();
    else if (!closeTimer) closeTimer = setTimeout(closeListenerNow, 400);
  };

  // ----------------------------------------------------------------- guest

  let guestConn: string | null = null;
  let requestSeq = 0;
  const pending = new Map<number, { ack?: Ack; at: number }>();
  let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  let watchdog: ReturnType<typeof setInterval> | null = null;
  let connecting = false;

  const failPending = () => {
    const waiting = [...pending.values()];
    pending.clear();
    waiting.forEach(({ ack }) =>
      ack?.({ ok: false, error: 'offline', message: "Lost the connection to the host's phone." }),
    );
  };

  const scheduleReconnect = () => {
    if (reconnectTimer || role !== 'guest') return;
    reconnectTimer = setTimeout(() => {
      reconnectTimer = null;
      openGuestLink();
    }, RECONNECT_EVERY_MS);
  };

  const openGuestLink = async () => {
    if (role !== 'guest' || !hostIp || connecting || guestConn) return false;
    connecting = true;
    let conn: string | null = null;
    try {
      conn = await native.connect(hostIp, port, CONNECT_TIMEOUT_MS);
    } catch {
      conn = null;
    }
    connecting = false;
    if (role !== 'guest') {
      if (conn) native.close(conn);
      return false;
    }
    if (!conn) {
      scheduleReconnect();
      return false;
    }
    guestConn = conn;
    connected = true;
    changed();
    return true;
  };

  const onGuestLinkClosed = () => {
    guestConn = null;
    if (role !== 'guest') return;
    connected = false;
    failPending();
    changed();
    scheduleReconnect();
  };

  const onHostLine = (text: string) => {
    const message = parseLine(text);
    if (!message) return;
    if (message.t === 'res') {
      const waiting = pending.get(Number(message.id));
      pending.delete(Number(message.id));
      waiting?.ack?.(message.result);
      return;
    }
    if (message.t === 'ev') {
      const event = str(message.event);
      deliver(event, message.payload);
      if (event === STATE && message.payload?.gameId === gameId) changed();
      // The host closed the game: nothing left to come back to.
      if (event === REMOVED && message.payload?.gameId === gameId) leave({ tellHost: false });
    }
  };

  const stopGuest = () => {
    if (reconnectTimer) clearTimeout(reconnectTimer);
    reconnectTimer = null;
    if (watchdog) clearInterval(watchdog);
    watchdog = null;
    if (guestConn) native.close(guestConn);
    guestConn = null;
    failPending();
  };

  // ---------------------------------------------------------- native events

  let unsubscribe: (() => void) | null = null;
  const listen = () => {
    if (unsubscribe) return;
    unsubscribe = native.onEvent((event: LanEvent) => {
      if (!turn.has(self)) return;
      if (event.type === 'open') {
        if (role === 'host') conns.set(event.conn, { ip: event.ip, pid: '', rooms: new Set(), seen: now() });
        else native.close(event.conn);
        return;
      }
      if (event.type === 'line') {
        if (event.conn === guestConn) onHostLine(event.text);
        else if (role === 'host') onGuestLine(event.conn, event.text);
        return;
      }
      if (event.type === 'close') {
        if (event.conn === guestConn) onGuestLinkClosed();
        else dropGuest(event.conn);
      }
    });
  };

  // ---------------------------------------------------------------- public

  const leave = ({ tellHost = true }: { tellHost?: boolean } = {}) => {
    if (role === 'host') stopHosting();
    if (role === 'guest') {
      if (tellHost && guestConn && gameId && identity) {
        native
          .send(guestConn, JSON.stringify({ t: 'req', id: 0, pid: identity.profileId, event: named('board:closed'), payload: { gameId } }))
          .catch(() => false);
      }
      stopGuest();
    }
    role = 'none';
    gameId = null;
    connected = false;
    code = null;
    hostIp = null;
    port = 0;
    lastState = null;
    changed();
  };

  /**
   * Host a new match on this phone. `setup` is what the game's `create` takes:
   * `{ playerCount, seats }` for Ludo, where seats not listed stay open for
   * nearby players.
   */
  const hostGame = async (me: LanIdentity, setup: Record<string, any>): Promise<{ ok: boolean; gameId?: string; message?: string }> => {
    if (!native.supported) return { ok: false, message: 'Playing nearby needs the Connect app on a phone.' };
    leave();
    if (closeTimer) closeListenerNow();
    turn.take(self);
    listen();
    const open = async () => {
      try {
        return await native.listen(LAN_PORT);
      } catch {
        return 0;
      }
    };
    let bound = await open();
    // The port of a room this phone hosted a moment ago can still be closing,
    // and the native side then takes the next one. Phones only look for rooms
    // on LAN_PORT, so wait for it before settling for another port.
    for (let attempt = 0; attempt < PORT_RETRIES && bound && bound !== LAN_PORT; attempt += 1) {
      native.stopListening();
      await new Promise((resolve) => setTimeout(resolve, PORT_RETRY_MS));
      bound = await open();
    }
    if (!bound) return { ok: false, message: "Couldn't open this phone for nearby players. Check Wi-Fi or hotspot." };
    identity = me;
    role = 'host';
    port = bound;
    connected = true;
    host = game.createHost({ emit: route, timings, pathLength, now });
    const result = host.handle(
      'create',
      me.profileId,
      { ...setup, host: { name: me.name, avatar: me.avatar, cover: me.cover } },
      { socketId: 'local' },
    );
    if (!result.ok || !result.gameId) {
      stopHosting();
      role = 'none';
      connected = false;
      changed();
      return { ok: false, message: result.message || "Couldn't start the game." };
    }
    gameId = result.gameId;
    lastState = result.state || null;
    const own = await addresses().catch(() => [] as LanAddress[]);
    code = roomCodeFor(own[0]);
    if (code && bound !== LAN_PORT) code = `${code}:${bound}`;
    hostIp = own[0]?.ip || null;
    sweeper = setInterval(() => {
      const cutoff = now() - IDLE_CONNECTION_MS;
      conns.forEach((info, conn) => {
        if (info.seen < cutoff) native.close(conn);
      });
    }, 15000);
    (sweeper as any)?.unref?.();
    changed();
    return { ok: true, gameId };
  };

  /** Join a match found by `findRooms` (or by its room number). */
  const joinRoom = async (me: LanIdentity, room: Pick<LanRoom, 'ip' | 'port' | 'gameId'>) => {
    if (!native.supported) return { ok: false, message: 'Playing nearby needs the Connect app on a phone.' };
    leave();
    turn.take(self);
    listen();
    identity = me;
    role = 'guest';
    gameId = room.gameId;
    hostIp = room.ip;
    port = room.port || LAN_PORT;
    connected = false;
    changed();
    const opened = await openGuestLink();
    if (!opened) {
      leave({ tellHost: false });
      return { ok: false, message: "Couldn't reach that phone. Are you both on the same Wi-Fi?" };
    }
    watchdog = setInterval(() => {
      const cutoff = now() - REQUEST_STALE_MS;
      const stale = [...pending.values()].some((entry) => entry.at < cutoff);
      if (stale && guestConn) native.close(guestConn);
    }, 2000);
    (watchdog as any)?.unref?.();
    return { ok: true, gameId: room.gameId };
  };

  const probe = async (ips: string[], probePort: number, me: LanIdentity | null, every = false): Promise<LanRoom[]> => {
    if (!native.supported || !ips.length) return [];
    const hello = JSON.stringify({ t: 'hello', app: game.app, v: LAN_VERSION, pid: me?.profileId || '' });
    const answers = await native.scan(ips, probePort, hello, SCAN_TIMEOUT_MS).catch(() => []);
    const rooms: LanRoom[] = [];
    answers.forEach(({ ip, reply }) => {
      const message = parseLine(reply);
      const room = message?.t === 'room' && message.app === game.app ? message.room : null;
      if (!room?.gameId || !game.isGameId(room.gameId)) return;
      rooms.push({
        ip,
        port: probePort,
        gameId: str(room.gameId),
        status: room.status,
        playerCount: Number(room.playerCount) || 2,
        joined: Number(room.joined) || 0,
        open: Number(room.open) || 0,
        hostName: str(room.hostName).slice(0, 80) || 'Player',
        hostAvatar: room.hostAvatar ? str(room.hostAvatar) : null,
        member: Boolean(room.member),
        players: Array.isArray(room.players) ? room.players.slice(0, 4) : [],
      });
    });
    if (every) return rooms;
    // Games you can enter first: your own seat, then open lobbies.
    return rooms
      .filter((room) => room.member || (room.status === 'lobby' && room.open > 0))
      .sort((a, b) => Number(b.member) - Number(a.member) || b.open - a.open);
  };

  /** Looks for matches hosted on this Wi-Fi or hotspot (takes two to three seconds). */
  const findRooms = async (me: LanIdentity | null) => {
    const own = await addresses().catch(() => [] as LanAddress[]);
    return { rooms: await probe(neighbourIps(own), LAN_PORT, me), onNetwork: own.length > 0 };
  };

  /** The match behind a room number the host read out, or null. */
  const findByCode = async (me: LanIdentity | null, typed: string) => {
    const own = await addresses().catch(() => [] as LanAddress[]);
    const [ipPart, portPart] = str(typed).trim().split(':');
    const customPort = Number(portPart);
    const rooms = await probe(
      ipsFromRoomCode(ipPart, own),
      Number.isInteger(customPort) && customPort > 1023 ? customPort : LAN_PORT,
      me,
    );
    return rooms[0] || null;
  };

  /**
   * The matches hosted at these addresses, also full and running ones (a tap
   * names one phone, so the caller says why it cannot be joined).
   */
  const findAt = async (me: LanIdentity | null, ips: string[], atPort: number) => {
    const wanted = ips.filter((ip) => octets(ip)).slice(0, 4);
    return probe(wanted, Number.isInteger(atPort) && atPort > 1023 && atPort < 65536 ? atPort : LAN_PORT, me, true);
  };

  // The board's link: same shape as the online socket.
  const emit = (event: string, payload: any, ack?: Ack) => {
    if (role === 'host' && identity) {
      const result = dispatch('local', identity.profileId, event, payload, localRooms, (ev, data) =>
        defer(() => deliver(ev, data)),
      );
      const hostLeft = event === named('leave') && (result as HostResult)?.removed;
      defer(() => {
        ack?.(result);
        if (hostLeft) leave();
      });
      return;
    }
    if (role === 'guest' && guestConn && identity) {
      const id = (requestSeq += 1);
      pending.set(id, { ack, at: now() });
      const body =
        event === named('accept')
          ? { ...(payload || {}), connect: { name: identity.name, avatar: identity.avatar, cover: identity.cover } }
          : payload || {};
      native
        .send(guestConn, JSON.stringify({ t: 'req', id, pid: identity.profileId, event, payload: body }))
        .then((sent) => {
          if (sent || !pending.has(id)) return;
          pending.delete(id);
          ack?.({ ok: false, error: 'offline', message: "Lost the connection to the host's phone." });
        })
        .catch(() => {});
      if (event === named('leave')) defer(() => leave({ tellHost: false }));
      return;
    }
    defer(() => ack?.({ ok: false, error: 'offline', message: "Lost the connection to the host's phone." }));
  };

  const on = (event: string, callback: Listener) => {
    if (!listeners.has(event)) listeners.set(event, new Set());
    listeners.get(event)!.add(callback);
  };
  const off = (event: string, callback?: Listener) => {
    if (!callback) listeners.delete(event);
    else listeners.get(event)?.delete(callback);
  };

  const subscribe = (fn: () => void) => {
    watchers.add(fn);
    return () => {
      watchers.delete(fn);
    };
  };

  return {
    game,
    supported: native.supported,
    emit,
    on,
    off,
    subscribe,
    getStatus: () => status,
    hostGame,
    joinRoom,
    findRooms,
    findByCode,
    findAt,
    leave,
    /** For tests: how many guests are connected to this host. */
    _guests: () => conns.size,
  };
};

export type LanSession = ReturnType<typeof createLanSession>;
