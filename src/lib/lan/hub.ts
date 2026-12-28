// Phones that run Connect on the same Wi-Fi or hotspot, linked to each other
// with no internet. Each phone listens while the app is open; a phone without
// the Connect server looks for the others and calls them. Every connection is a
// private line (secureLink.ts).
//
// Two phones that know each other's key are linked by themselves. Others only
// see that somebody is there, with a name while that phone has no internet or
// its nearby list is open. They become known to each other once: both people
// compare a four digit code and say it is the same (secureLink.ts).
//
// Inside the private line:
//   {t:'hi', known, net, inst, me?}  who I am (me only for somebody I know, or while visible)
//   {t:'pair', step, ...}            'ask' {c: promise}, 'num' {n}, 'open' {n}, then 'yes' | 'no'
//   {t:'ping'} {t:'pong'} {t:'bye'}
//   {t:'m', ...}                     a message between linked phones (relay.ts)
import type { LanEvent, LanNative } from '../ludo/lan/native';
import { neighbourIps, type LanAddress } from '../ludo/lan/session';
import { fromBase64, same, toBase64 } from './crypto';
import { answerSecurely, callSecurely, HALF, LAN_LINK_APP, LAN_LINK_VERSION, pairingCode, promiseOf, type KeyPair, type RandomBytes, type SecureChannel } from './secureLink';

export const LAN_LINK_PORT = 53360;
const HELLO = JSON.stringify({ t: 'hello', app: LAN_LINK_APP, v: LAN_LINK_VERSION });
const SCAN_WAIT_MS = 600;
const PING_MS = 4000;
const SILENT_MS = 13000;
const SHAKE_MS = 10000; // to become a private line
const BOTH_CALLED_MS = 5000; // two lines within this time: both phones called at once
const PAIR_MS = 2 * 60 * 1000;
const MAX_ASKED = 5; // questions from others within that time, whoever they say they are
const LOOK_FIRST_MS = 1200; // a server that is gone for a second is no reason to search
const LOOK_ALONE_MS = 12000;
const LOOK_LINKED_MS = 45000;
const MAX_CONNS = 24;
const MAX_SHAKING = 6;
const REFUSED_MS = 15000; // a phone whose line failed is left alone for this long

export interface LanPerson {
  profileId: string;
  name: string;
  pic: string;
}
export interface LanRemote {
  /** Their lasting key: what this phone knows them by. */
  key: string;
  /** Null while they do not show who they are. */
  person: LanPerson | null;
  /** I know this key, and they know mine: chat, calls and the rest work. */
  linked: boolean;
  /** They have the Connect server. */
  online: boolean;
  /** Becoming known to each other: they asked, I asked, or I said the codes are the same. */
  pairing: 'asked' | 'asking' | 'confirmed' | null;
  /** The four digits, once both phones made them; '' before. */
  code: string;
}
export interface LanHubStatus {
  on: boolean;
  /** This phone is on a Wi-Fi or hotspot. */
  network: boolean;
  searching: boolean;
  remotes: LanRemote[];
}
export interface HubAccount {
  me: LanPerson;
  keys: KeyPair;
  /** People whose key is known: key -> who. */
  known: Map<string, LanPerson>;
}
export interface HubOptions {
  native: LanNative;
  addresses: () => Promise<LanAddress[]>;
  random: RandomBytes;
  /** A new person was confirmed by both sides: keep them. */
  onKnown: (key: string, person: LanPerson) => void;
  onMessage: (from: LanPerson, message: any) => void;
  onLink?: (person: LanPerson, linked: boolean) => void;
  now?: () => number;
}

interface Conn {
  id: string;
  ip: string;
  called: boolean; // by this phone
  since: number;
  readyAt: number; // a private line since
  heard: number;
  call: ReturnType<typeof callSecurely>;
  answer: ReturnType<typeof answerSecurely>;
  line: SecureChannel | null;
  inst: string;
  theirs: { person: LanPerson | null; known: boolean; net: boolean } | null;
  linkedAs: LanPerson | null;
  /** It took the place of a line that may have died with messages in it. */
  tookOver: boolean;
  asked: boolean;
  asking: boolean;
  yes: { mine: boolean; theirs: boolean };
  pairSince: number;
  /** Who they said they were when it began; that is who gets known, whatever they say later. */
  pairAs: LanPerson | null;
  half: Uint8Array | null; // mine
  promise: Uint8Array | null; // of theirs
  code: string;
}

const clip = (value: unknown, max: number) => (typeof value === 'string' ? value.slice(0, max).trim() : '');
const personOf = (value: any): LanPerson | null => {
  const profileId = clip(value?.profileId, 64);
  if (!/^[\w-]{3,64}$/.test(profileId)) return null;
  const pic = clip(value?.pic, 600);
  return { profileId, name: clip(value?.name, 80) || 'Someone nearby', pic: /^https:\/\//i.test(pic) ? pic : '' };
};
const bytes = (value: unknown, length: number) => {
  const out = typeof value === 'string' && value.length < 100 ? fromBase64(value) : null;
  return out?.length === length ? out : null;
};
const parse = (text: string): any => {
  try {
    const value = JSON.parse(text);
    return value && typeof value === 'object' ? value : null;
  } catch {
    return null;
  }
};

export const createLanHub = ({ native, addresses, random, onKnown, onMessage, onLink, now = Date.now }: HubOptions) => {
  const conns = new Map<string, Conn>();
  const listeners = new Set<() => void>();
  const refused = new Map<string, number>();
  let askedAt: number[] = [];
  let account: HubAccount | null = null;
  let inst = '';
  let serverOnline = false;
  let browsing = false;
  let shown = true; // the app is on screen
  let keptAlive = false; // off the screen it goes on working (Android)
  let network = false;
  let searching = false;
  let lookTimer: ReturnType<typeof setTimeout> | null = null;
  let ticker: ReturnType<typeof setInterval> | null = null;
  let ticked = 0;
  let off: (() => void) | null = null;
  let run = 0;
  let status: LanHubStatus = { on: false, network: false, searching: false, remotes: [] };

  const visible = () => browsing || !serverOnline;

  const remoteOf = (conn: Conn): LanRemote => ({
    key: conn.line!.peerKey,
    person: conn.linkedAs || conn.pairAs || conn.theirs?.person || null,
    linked: Boolean(conn.linkedAs),
    online: Boolean(conn.theirs?.net),
    pairing: conn.yes.mine ? 'confirmed' : conn.asking ? 'asking' : conn.asked ? 'asked' : null,
    code: conn.code,
  });
  const changed = () => {
    const remotes = [...conns.values()].filter((conn) => conn.line && conn.theirs).map(remoteOf);
    status = { on: Boolean(account), network, searching, remotes };
    listeners.forEach((fn) => fn());
  };

  const raw = (conn: Conn, text: string) => native.send(conn.id, text).catch(() => false);
  const say = (conn: Conn, message: object) => (conn.line ? raw(conn, conn.line.seal(message)) : Promise.resolve(false));

  const drop = (conn: Conn, { bye = false, refuse = false } = {}) => {
    if (!conns.delete(conn.id)) return;
    if (refuse) refused.set(conn.ip, now());
    if (bye && conn.line) void say(conn, { t: 'bye' });
    native.close(conn.id);
    const person = conn.linkedAs;
    if (person && !linkTo(person.profileId)) onLink?.(person, false);
    changed();
  };

  const linkTo = (profileId: string) => [...conns.values()].find((conn) => conn.linkedAs?.profileId === profileId);

  const greet = (conn: Conn) => {
    if (!account || !conn.line) return;
    const known = account.known.has(conn.line.peerKey);
    void say(conn, { t: 'hi', known, net: serverOnline, inst, ...(known || visible() ? { me: account.me } : {}) });
  };
  const greetAll = () => conns.forEach(greet);

  /** Of two lines to one phone, both phones keep the same one. */
  const settleDouble = (fresh: Conn) => {
    const mine = toBase64(account!.keys.open);
    const theirs = fresh.line!.peerKey;
    const other = [...conns.values()].find((conn) => conn !== fresh && conn.line?.peerKey === theirs);
    if (!other) return true;
    // A phone that has a line does not call again: theirs is gone, also when mine looks alive.
    const stale = now() - other.readyAt > BOTH_CALLED_MS || now() - other.heard > PING_MS * 2;
    const callerIs = (conn: Conn) => (conn.called ? mine : theirs);
    const keepFresh = stale || other.called === fresh.called || callerIs(fresh) < callerIs(other);
    const gone = keepFresh ? other : fresh;
    if (keepFresh && other.linkedAs) {
      fresh.linkedAs = other.linkedAs; // the link itself never went away
      fresh.tookOver = true;
    }
    if (keepFresh && !fresh.theirs) fresh.theirs = other.theirs;
    other.linkedAs = keepFresh ? null : other.linkedAs;
    conns.delete(gone.id);
    native.close(gone.id);
    changed();
    return keepFresh;
  };

  const ready = (conn: Conn, line: SecureChannel) => {
    if (line.peerKey === toBase64(account!.keys.open)) return drop(conn, { refuse: true }); // myself, or a copy of me
    conn.line = line;
    conn.readyAt = now();
    if (settleDouble(conn)) greet(conn);
  };

  const checkLink = (conn: Conn) => {
    if (!account || !conn.line || !conn.theirs) return;
    const person = account.known.get(conn.line.peerKey);
    // The person this key belongs to; what they say about themselves only updates the name and picture.
    const linked = person && conn.theirs.known && conn.theirs.person?.profileId === person.profileId ? conn.theirs.person : null;
    const before = conn.linkedAs;
    conn.linkedAs = linked;
    if (linked) endPairing(conn);
    // Also when this line took over: what the old one swallowed goes again.
    if (linked && (!before || conn.tookOver)) onLink?.(linked, true);
    else if (!linked && before) onLink?.(before, false);
    conn.tookOver = false;
  };

  const endPairing = (conn: Conn) => {
    conn.asked = false;
    conn.asking = false;
    conn.yes = { mine: false, theirs: false };
    conn.pairAs = conn.half = conn.promise = null;
    conn.code = '';
  };
  const beginPairing = (conn: Conn, how: 'asked' | 'asking') => {
    endPairing(conn);
    conn.half = random(HALF);
    if (!conn.half || !conn.theirs?.person) return false;
    conn[how] = true;
    conn.pairAs = conn.theirs.person;
    conn.pairSince = now();
    return true;
  };
  const pairStep = (conn: Conn, message: any) => {
    const no = () => void say(conn, { t: 'pair', step: 'no' });
    if (message.step === 'ask') {
      const promise = bytes(message.c, 32);
      if (!promise || !conn.theirs?.person || conn.asked || conn.code) return;
      // Both tapped Connect at the same moment: one question is enough.
      if (conn.asking && toBase64(account!.keys.open) < conn.line!.peerKey) return;
      askedAt = askedAt.filter((at) => now() - at < PAIR_MS);
      if (askedAt.length >= MAX_ASKED || !beginPairing(conn, 'asked')) return no();
      askedAt.push(now());
      conn.promise = promise;
      void say(conn, { t: 'pair', step: 'num', n: toBase64(conn.half!) });
    } else if (message.step === 'num' && conn.asking && !conn.code) {
      const theirs = bytes(message.n, HALF);
      if (!theirs) return;
      conn.code = pairingCode(conn.line!.binding, conn.half!, theirs);
      void say(conn, { t: 'pair', step: 'open', n: toBase64(conn.half!) });
    } else if (message.step === 'open' && conn.asked && !conn.code) {
      const theirs = bytes(message.n, HALF);
      if (!theirs || !same(promiseOf(theirs), conn.promise!)) return drop(conn, { refuse: true });
      conn.code = pairingCode(conn.line!.binding, theirs, conn.half!);
    } else if (message.step === 'yes' && conn.code) {
      conn.yes.theirs = true;
      finishPairing(conn);
    } else if (message.step === 'no') endPairing(conn);
  };
  const finishPairing = (conn: Conn) => {
    const person = conn.pairAs;
    if (!account || !person || !conn.line || !conn.code || !conn.yes.mine || !conn.yes.theirs) return;
    account.known.set(conn.line.peerKey, person);
    onKnown(conn.line.peerKey, person);
    greet(conn);
    checkLink(conn);
  };

  const onPrivate = (conn: Conn, message: any) => {
    if (message.t === 'ping') return void say(conn, { t: 'pong' });
    if (message.t === 'pong') return undefined;
    if (message.t === 'bye') return drop(conn);
    if (message.t === 'hi') {
      const first = !conn.theirs;
      conn.inst = clip(message.inst, 40);
      const person = personOf(message.me);
      // My own account on another phone is not somebody to talk to.
      conn.theirs = { person: person?.profileId === account!.me.profileId ? null : person, known: message.known === true, net: message.net === true };
      if (conn.pairAs && conn.theirs.person?.profileId !== conn.pairAs.profileId) {
        void say(conn, { t: 'pair', step: 'no' });
        endPairing(conn);
      }
      checkLink(conn);
      // They know me but had not told who they are, or the other way round.
      if (first && !conn.linkedAs && account?.known.has(conn.line!.peerKey)) greet(conn);
      return changed();
    }
    if (message.t === 'pair' && !conn.linkedAs) {
      pairStep(conn, message);
      return changed();
    }
    if (message.t === 'm' && conn.linkedAs) onMessage(conn.linkedAs, message);
    return undefined;
  };

  const onLine = (conn: Conn, text: string) => {
    const message = parse(text);
    if (!message || !account) return;
    if (message.t === 'x') {
      const open = conn.line?.open(message);
      if (!open || typeof open !== 'object') return drop(conn, { refuse: true });
      conn.heard = now();
      onPrivate(conn, open);
      return;
    }
    if (conn.line) return; // everything after the greeting is private
    if (message.t === 'hello') {
      if (message.app === LAN_LINK_APP) void raw(conn, JSON.stringify({ t: 'here', app: LAN_LINK_APP, v: LAN_LINK_VERSION, inst }));
      return;
    }
    try {
      if (message.t === 'k1' && !conn.called && !conn.answer) {
        const shaking = [...conns.values()].filter((one) => one.answer && !one.line).length;
        if (shaking >= MAX_SHAKING || now() - (refused.get(conn.ip) ?? -REFUSED_MS) < REFUSED_MS) return drop(conn);
        conn.answer = answerSecurely(account.keys, random, message);
        if (!conn.answer) return drop(conn);
        void raw(conn, conn.answer.reply);
      } else if (message.t === 'k2' && conn.call) {
        const { reply, channel } = conn.call.next(message);
        conn.call = null;
        void raw(conn, reply);
        ready(conn, channel);
      } else if (message.t === 'k3' && conn.answer) {
        const line = conn.answer.finish(message);
        ready(conn, line);
      }
    } catch {
      drop(conn, { refuse: true });
    }
  };

  const newConn = (id: string, ip: string, called: boolean): Conn => ({
    id,
    ip,
    called,
    since: now(),
    readyAt: 0,
    heard: now(),
    call: null,
    answer: null,
    line: null,
    inst: '',
    theirs: null,
    linkedAs: null,
    tookOver: false,
    asked: false,
    asking: false,
    yes: { mine: false, theirs: false },
    pairSince: 0,
    pairAs: null,
    half: null,
    promise: null,
    code: '',
  });

  const onEvent = (event: LanEvent) => {
    if (!account) return;
    if (event.type === 'open') {
      if (conns.size >= MAX_CONNS) return native.close(event.conn);
      conns.set(event.conn, newConn(event.conn, event.ip, false));
      return;
    }
    const conn = conns.get(event.conn);
    if (!conn) return;
    if (event.type === 'close') drop(conn);
    else onLine(conn, event.text);
  };

  // --------------------------------------------------------------- looking

  const callPhone = async (ip: string, port: number) => {
    const mine = run;
    const calling = account && callSecurely(account.keys, random);
    if (!calling) return;
    try {
      const id = await native.connect(ip, port, 3000);
      if (mine !== run) return native.close(id);
      const conn = newConn(id, ip, true);
      conn.call = calling;
      conns.set(id, conn);
      await raw(conn, calling.first);
    } catch {
      /* it left the network in this moment */
    }
  };

  const look = async () => {
    if (!account || searching) return;
    const mine = run;
    searching = true;
    changed();
    let own: LanAddress[] = [];
    try {
      own = await addresses();
      network = own.length > 0;
      const talking = new Set([...conns.values()].map((conn) => conn.ip));
      const ips = neighbourIps(own).filter((ip) => !talking.has(ip) && now() - (refused.get(ip) ?? -REFUSED_MS) >= REFUSED_MS);
      const answers = ips.length ? await native.scan(ips, LAN_LINK_PORT, HELLO, SCAN_WAIT_MS) : [];
      if (mine !== run) return;
      const seen = new Set([inst, ...[...conns.values()].map((conn) => conn.inst)]);
      await Promise.all(
        answers.map(({ ip, reply }) => {
          const here = parse(reply);
          const theirs = clip(here?.inst, 40);
          if (here?.t !== 'here' || here.app !== LAN_LINK_APP || here.v !== LAN_LINK_VERSION || !theirs || seen.has(theirs)) return undefined;
          seen.add(theirs);
          return callPhone(ip, LAN_LINK_PORT);
        }),
      );
    } catch {
      /* no network in this moment */
    } finally {
      if (mine === run) {
        searching = false;
        changed();
      }
    }
  };

  /** Looks again and again while there is a reason to. */
  const plan = (soon = false) => {
    if (lookTimer) clearTimeout(lookTimer);
    lookTimer = null;
    if (!account || !(shown || keptAlive) || !visible()) return;
    const alone = ![...conns.values()].some((conn) => conn.linkedAs);
    lookTimer = setTimeout(async () => {
      await look();
      plan();
    }, soon ? LOOK_FIRST_MS : browsing && shown ? 5000 : alone && shown ? LOOK_ALONE_MS : LOOK_LINKED_MS);
  };

  const tick = () => {
    const at = now();
    // The app was off screen and its timers stood still: that is not silence.
    const slept = at - ticked > PING_MS * 2.5;
    ticked = at;
    [...conns.values()].forEach((conn) => {
      if (slept) conn.heard = at;
      if (!conn.line) {
        if (at - conn.since > SHAKE_MS) drop(conn);
      } else if (at - conn.heard > SILENT_MS) drop(conn);
      else {
        if ((conn.asked || conn.asking) && at - conn.pairSince > PAIR_MS) {
          endPairing(conn);
          changed();
        }
        void say(conn, { t: 'ping' });
      }
    });
    refused.forEach((when, ip) => at - when > REFUSED_MS && refused.delete(ip));
  };

  const stop = () => {
    if (!account) return;
    run += 1;
    [...conns.values()].forEach((conn) => drop(conn, { bye: true }));
    account = null;
    searching = false;
    if (lookTimer) clearTimeout(lookTimer);
    if (ticker) clearInterval(ticker);
    lookTimer = null;
    ticker = null;
    off?.();
    off = null;
    native.stopListening();
    changed();
  };

  const byKey = (key: string) => [...conns.values()].find((conn) => conn.line?.peerKey === key && conn.theirs);

  return {
    getStatus: () => status,
    subscribe: (fn: () => void) => {
      listeners.add(fn);
      return () => void listeners.delete(fn);
    },
    /** Opens the phone to others, as this person. */
    async start(next: HubAccount) {
      stop();
      const secret = random(9);
      if (!native.supported || !secret) return;
      account = next;
      inst = toBase64(secret);
      const mine = run;
      off = native.onEvent(onEvent);
      ticked = now();
      ticker = setInterval(tick, PING_MS);
      (ticker as any)?.unref?.();
      changed();
      try {
        await native.listen(LAN_LINK_PORT);
      } catch {
        /* this phone can still call others */
      }
      network = (await addresses().catch(() => [])).length > 0;
      if (mine !== run) return;
      changed();
      plan(true);
    },
    stop,
    /** Whether this phone has the Connect server. Without it, it looks for others. */
    setServerOnline(online: boolean) {
      if (serverOnline === online) return;
      serverOnline = online;
      greetAll();
      plan(true);
    },
    /** The list of nearby phones is open: search, and be seen. */
    setBrowsing(on: boolean) {
      if (browsing === on) return;
      browsing = on;
      greetAll();
      if (on) void look().then(() => plan());
      else plan();
    },
    /** The app came to the front, or left it. */
    setShown(on: boolean) {
      if (shown === on) return;
      shown = on;
      if (on) tick();
      plan(on);
    },
    setKeptAlive(on: boolean) {
      keptAlive = on;
    },
    /** The network changed. */
    networkChanged() {
      void addresses()
        .catch(() => [] as LanAddress[])
        .then((own) => {
          if (network === own.length > 0) return;
          network = own.length > 0;
          changed();
        });
      plan(true);
    },
    look,
    /** Keys learnt another way (from the server, for connects). */
    knownChanged() {
      greetAll();
      conns.forEach(checkLink);
      changed();
    },
    updateMe(me: LanPerson) {
      if (!account) return;
      account.me = me;
      greetAll();
    },
    ask(key: string) {
      const conn = byKey(key);
      if (!conn || conn.linkedAs || !conn.theirs?.person) return false;
      if (conn.asked || conn.asking) return true;
      if (!beginPairing(conn, 'asking')) return false;
      void say(conn, { t: 'pair', step: 'ask', c: toBase64(promiseOf(conn.half!)) });
      changed();
      return true;
    },
    /** This person says whether both phones show the same code. */
    answer(key: string, equal: boolean) {
      const conn = byKey(key);
      if (!conn || conn.linkedAs || !(conn.asked || conn.asking) || (equal && !conn.code)) return;
      void say(conn, { t: 'pair', step: equal ? 'yes' : 'no' });
      if (equal) {
        conn.yes.mine = true;
        finishPairing(conn);
      } else endPairing(conn);
      changed();
    },
    isLinked: (profileId: string) => Boolean(linkTo(String(profileId))),
    /** Where their phone is on this network. */
    addressOf: (profileId: string) => linkTo(String(profileId))?.ip || '',
    /** Linked, and without the server: only this phone can reach them. */
    needsLan: (profileId: string) => linkTo(String(profileId))?.theirs?.net === false,
    people: () => [...conns.values()].flatMap((conn) => (conn.linkedAs ? [conn.linkedAs] : [])),
    /** Written to the other phone's connection; false when there is none. */
    send(profileId: string, message: object): Promise<boolean> {
      const conn = linkTo(String(profileId));
      return conn ? say(conn, { ...message, t: 'm' }) : Promise.resolve(false);
    },
  };
};
export type LanHub = ReturnType<typeof createLanHub>;
