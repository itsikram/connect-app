// The two ends of a walkie-talkie with no internet. The person who starts it
// is the host: their phone runs the room (room.ts). The other one joins it.
//
// Plain TCP, one JSON object per line:
//   looking -> host  {t:'hello', app, v}                       who is here?
//   host    -> them  {t:'room', app, v, name, pid, busy}
//   guest   -> host  {t:'join', app, v, pid, name, pic, dev}
//   host    -> guest {t:'wait'} | {t:'ok', name, pid, pic} | {t:'no', reason}
//   either way       {t:'ev', event, payload}   the walkie:* events of the online mode
//                    {t:'ping'} {t:'pong'} {t:'bye'}
//
// Anyone on the same Wi-Fi can reach the port, so nobody gets in without the
// host saying yes. `dev` is a secret the guest makes up: with it, the same
// phone gets back in by itself after a lost link.
import type { LanEvent } from '../ludo/lan/native';
import { createWalkieRoom } from './room';
import type { WalkieLanNative } from './native';

export const WALKIE_LAN_PORT = 53350;
export const WALKIE_LAN_APP = 'connect-walkie';
const VERSION = 1;
const PING_MS = 2000;
const SILENT_MS = 9000; // nothing heard for this long: the link is gone
const RETRY_MS = 1500;
const MAX_TRIES = 20;
const ANSWER_MS = 4000; // the host must at least say "wait" within this
const ACCEPT_MS = 60000; // and the person must answer within this

export type NearbyPerson = { profileId: string; name: string; pic: string };

export type NearbyPhase =
  | 'starting'
  | 'waiting' // host: open, nobody in
  | 'asking' // guest: the host is deciding
  | 'connecting' // guest: reaching the host
  | 'linked'
  | 'reconnecting';

export type NearbyStatus = {
  phase: NearbyPhase;
  /** The other person, once known. */
  peer: NearbyPerson | null;
  /** host: what a guest can type when the search finds nothing */
  port: number;
  /** why the other one is not there any more: 'left' | 'lost' */
  gone?: 'left' | 'lost';
};

export type NearbyEnd = 'host_left' | 'lost' | 'declined' | 'busy' | 'unreachable' | 'call' | 'failed';

export type NearbyEvents = {
  /** A walkie:* event for the voice page. */
  event: (event: string, payload: any) => void;
  status: (status: NearbyStatus) => void;
  /** It is over; close() has been done. */
  end: (reason: NearbyEnd) => void;
  /** host only: may this person join? */
  ask?: (person: NearbyPerson) => Promise<boolean>;
};

export type NearbyLink = {
  role: 'host' | 'guest';
  /** An event from the voice page. */
  send(event: string, payload: any): void;
  /** Leaves and tells the other phone. Safe to call twice. */
  close(): void;
};

type Options = {
  native: WalkieLanNative;
  me: NearbyPerson;
  events: NearbyEvents;
  now?: () => number;
};

const parse = (text: string): any => {
  try {
    const value = JSON.parse(text);
    return value && typeof value === 'object' ? value : null;
  } catch {
    return null;
  }
};

const clip = (value: unknown, max: number) => String(value ?? '').slice(0, max);
const personOf = (m: any): NearbyPerson => ({
  profileId: clip(m?.pid, 64),
  name: clip(m?.name, 80).trim() || 'Someone nearby',
  pic: clip(m?.pic, 600),
});

/** Pings, and says when nothing has been heard for too long. */
const heartbeat = (now: () => number, ping: () => void, silent: () => void) => {
  let heard = now();
  let ticked = now();
  const timer = setInterval(() => {
    const at = now();
    // The app was off screen and its timers stood still: that is not silence.
    if (at - ticked > PING_MS * 2.5) heard = at;
    ticked = at;
    if (at - heard > SILENT_MS) silent();
    else ping();
  }, PING_MS);
  return {
    heard: () => {
      heard = now();
    },
    stop: () => clearInterval(timer),
  };
};

export function hostNearby({ native, me, events, now = Date.now }: Options): NearbyLink {
  let closed = false;
  let port = WALKIE_LAN_PORT;
  let guest: { conn: string; person: NearbyPerson; dev: string; beat: ReturnType<typeof heartbeat> } | null = null;
  let asking: { conn: string; dev: string } | null = null;
  const allowed = new Set<string>();
  let last: NearbyStatus = { phase: 'starting', peer: null, port };

  const status = (patch: Partial<NearbyStatus>) => {
    last = { ...last, gone: undefined, ...patch };
    if (!closed) events.status(last);
  };
  const line = (conn: string, message: object) => {
    native.send(conn, JSON.stringify(message)).catch(() => {});
  };

  const room = createWalkieRoom({
    now,
    send: (to, event, payload) => {
      if (closed) return;
      if (to === 'host') events.event(event, payload);
      else if (guest) line(guest.conn, { t: 'ev', event, payload });
    },
  });

  const dropGuest = (gone: 'left' | 'lost') => {
    if (!guest) return;
    const old = guest;
    guest = null;
    old.beat.stop();
    native.close(old.conn);
    room.leave('guest');
    status({ phase: 'waiting', peer: old.person, gone });
  };

  const admit = (conn: string, person: NearbyPerson, dev: string) => {
    if (guest) {
      // The same phone again, on a new connection.
      guest.beat.stop();
      native.close(guest.conn);
      guest = null;
    }
    allowed.add(dev);
    guest = {
      conn,
      person,
      dev,
      beat: heartbeat(now, () => line(conn, { t: 'ping' }), () => dropGuest('lost')),
    };
    line(conn, { t: 'ok', name: me.name, pid: me.profileId, pic: me.pic });
    status({ phase: 'linked', peer: person });
  };

  const onJoin = async (conn: string, message: any) => {
    const dev = clip(message.dev, 64);
    if (message.app !== WALKIE_LAN_APP || !dev) return native.close(conn);
    const person = personOf(message);
    if ((guest && guest.dev !== dev) || (asking && asking.dev !== dev)) {
      line(conn, { t: 'no', reason: 'busy' });
      return;
    }
    if (allowed.has(dev)) return admit(conn, person, dev);
    line(conn, { t: 'wait' });
    if (asking) {
      asking.conn = conn; // it connected again while the question is open
      return;
    }
    const question = { conn, dev };
    asking = question;
    const yes = await (events.ask ? events.ask(person) : Promise.resolve(false)).catch(() => false);
    if (closed || asking !== question) return;
    asking = null;
    if (yes) admit(question.conn, person, dev);
    else line(question.conn, { t: 'no', reason: 'declined' });
  };

  const off = native.onEvent((event: LanEvent | { type: 'call' }) => {
    if (closed) return;
    if (event.type === 'call') return end('call');
    if (event.type === 'close') {
      if (guest?.conn === event.conn) dropGuest('lost');
      return;
    }
    if (event.type !== 'line') return;
    const message = parse(event.text);
    if (!message) return;
    if (message.t === 'hello') {
      if (message.app === WALKIE_LAN_APP) {
        line(event.conn, { t: 'room', app: WALKIE_LAN_APP, v: VERSION, name: me.name, pid: me.profileId, busy: !!guest });
      }
    } else if (message.t === 'join') {
      onJoin(event.conn, message);
    } else if (message.t === 'bye' && asking?.conn === event.conn) {
      asking = null; // gave up before the answer
    } else if (guest && guest.conn === event.conn) {
      guest.beat.heard();
      if (message.t === 'ping') line(event.conn, { t: 'pong' });
      else if (message.t === 'bye') dropGuest('left');
      else if (message.t === 'ev' && typeof message.event === 'string') {
        room.handle('guest', guest.person.profileId, message.event, message.payload);
      }
    }
  });

  const close = () => {
    if (closed) return;
    closed = true;
    native.watchCalls(false);
    if (guest) {
      guest.beat.stop();
      line(guest.conn, { t: 'bye' });
      guest = null;
    }
    room.close();
    off();
    // Lines already given to send() still go out first.
    native.stopListening();
  };
  const end = (reason: NearbyEnd) => {
    if (closed) return;
    close();
    events.end(reason);
  };

  native.watchCalls(true);
  native.listen(WALKIE_LAN_PORT).then(
    (bound) => {
      if (closed) return native.stopListening();
      if (!bound) return end('failed');
      port = bound;
      status({ phase: 'waiting', port });
    },
    () => end('failed'),
  );

  return {
    role: 'host',
    send: (event, payload) => {
      if (!closed) room.handle('host', me.profileId, event, payload);
    },
    close,
  };
}

export function joinNearby({
  native,
  me,
  events,
  now = Date.now,
  ip,
  port,
  dev = Math.random().toString(36).slice(2) + Math.random().toString(36).slice(2),
}: Options & { ip: string; port: number; dev?: string }): NearbyLink {
  let closed = false;
  let conn = ''; // the connection being used or tried
  let linked = false;
  let everLinked = false;
  let tries = 0;
  let host: NearbyPerson | null = null;
  let beat: ReturnType<typeof heartbeat> | null = null;
  let answer: ReturnType<typeof setTimeout> | null = null;
  let retry: ReturnType<typeof setTimeout> | null = null;
  let attempt = 0;

  const status = (phase: NearbyPhase) => {
    if (!closed) events.status({ phase, peer: host, port });
  };
  const line = (message: object) => {
    if (conn) native.send(conn, JSON.stringify(message)).catch(() => {});
  };
  const clearTimers = () => {
    if (answer) clearTimeout(answer);
    if (retry) clearTimeout(retry);
    answer = null;
    retry = null;
    beat?.stop();
    beat = null;
  };

  const close = () => {
    if (closed) return;
    closed = true;
    attempt += 1;
    native.watchCalls(false);
    clearTimers();
    if (conn) {
      line({ t: 'bye' });
      native.close(conn);
      conn = '';
    }
    off();
  };
  const end = (reason: NearbyEnd) => {
    if (closed) return;
    close();
    events.end(reason);
  };

  /** The link to the host is gone or never came up: try again, or give up. */
  const lost = () => {
    if (closed) return;
    attempt += 1;
    clearTimers();
    if (conn) native.close(conn);
    conn = '';
    if (linked) {
      linked = false;
      tries = 0;
      // The voice page drops its links to the host.
      events.event('walkie:floor', { holder: null });
      events.event('walkie:peer-left', { socketId: 'host' });
    }
    tries += 1;
    if (tries > (everLinked ? MAX_TRIES : 2)) return end(everLinked ? 'lost' : 'unreachable');
    status(everLinked ? 'reconnecting' : 'connecting');
    retry = setTimeout(open, RETRY_MS);
  };

  const open = () => {
    if (closed) return;
    const mine = (attempt += 1);
    native.connect(ip, port, 3000).then(
      (id) => {
        if (closed || mine !== attempt) return native.close(id);
        conn = id;
        line({ t: 'join', app: WALKIE_LAN_APP, v: VERSION, pid: me.profileId, name: me.name, pic: me.pic, dev });
        answer = setTimeout(lost, ANSWER_MS);
      },
      () => {
        if (!closed && mine === attempt) lost();
      },
    );
  };

  const off = native.onEvent((event: LanEvent | { type: 'call' }) => {
    if (closed) return;
    if (event.type === 'call') return end('call');
    if (event.type === 'open' || event.conn !== conn) return;
    if (event.type === 'close') return lost();
    const message = parse(event.text);
    if (!message) return;
    beat?.heard();
    if (message.t === 'wait') {
      if (answer) clearTimeout(answer);
      answer = setTimeout(() => end('declined'), ACCEPT_MS);
      status('asking');
    } else if (message.t === 'ok') {
      if (answer) clearTimeout(answer);
      answer = null;
      host = personOf(message);
      linked = true;
      everLinked = true;
      tries = 0;
      beat?.stop();
      beat = heartbeat(now, () => line({ t: 'ping' }), lost);
      status('linked');
    } else if (message.t === 'no') {
      end(message.reason === 'busy' ? 'busy' : 'declined');
    } else if (message.t === 'bye') {
      end('host_left');
    } else if (message.t === 'ping') {
      line({ t: 'pong' });
    } else if (message.t === 'ev' && linked && typeof message.event === 'string') {
      events.event(message.event, message.payload);
    }
  });

  native.watchCalls(true);
  status('connecting');
  open();

  return {
    role: 'guest',
    // Until the link is up nothing goes out: the page joins again when it is.
    send: (event, payload) => {
      if (!closed && linked && event !== 'walkie:leave') line({ t: 'ev', event, payload });
    },
    close,
  };
}
