/**
 * The walkie-talkie with no internet: a host and a guest talking over an
 * in-memory stand-in for the phones' TCP sockets (lib/walkieLan).
 */
jest.mock('../src/lib/ludo/lan/network', () => ({ lanAddresses: jest.fn(async () => []) }));

import { hostNearby, joinNearby, WALKIE_LAN_PORT, type NearbyEnd, type NearbyStatus } from '../src/lib/walkieLan/link';
import { createWalkieRoom, FLOOR_MAX_MS } from '../src/lib/walkieLan/room';
import { findByRoomNumber, findNearbyHosts, myRoomNumber } from '../src/lib/walkieLan/find';
import type { WalkieLanNative } from '../src/lib/walkieLan/native';

/** Phones on one network. `cut` makes a phone unreachable without closing anything (Wi-Fi gone). */
const createNetwork = () => {
  const phones = new Map<string, any>();
  const cut = new Set<string>();
  let ids = 0;
  const later = (fn: () => void) => setTimeout(fn, 1);
  const phone = (ip: string) => {
    const listeners = new Set<(e: any) => void>();
    const conns = new Map<string, { other: any; otherConn: string }>();
    let port = 0;
    const emit = (e: any) => listeners.forEach((l) => l(e));
    const lost = () => cut.has(ip);
    const native: WalkieLanNative & { ring(): void; kill(): void } = {
      supported: true,
      async listen(p) {
        port = p;
        return p;
      },
      stopListening() {
        later(() => {
          port = 0;
          conns.forEach((_, id) => native.close(id));
        });
      },
      async connect(to, p) {
        const target = phones.get(to);
        if (!target || target.port() !== p || cut.has(to) || lost()) throw new Error('connect_failed');
        ids += 1;
        const mine = `c${ids}`;
        const theirs = `s${ids}`;
        conns.set(mine, { other: target, otherConn: theirs });
        target.conns.set(theirs, { other: self, otherConn: mine });
        later(() => target.emit({ type: 'open', conn: theirs, ip }));
        return mine;
      },
      async send(conn, text) {
        const c = conns.get(conn);
        if (!c) return false;
        if (lost() || cut.has(c.other.ip)) return true; // goes nowhere
        later(() => c.other.emit({ type: 'line', conn: c.otherConn, text }));
        return true;
      },
      close(conn) {
        const c = conns.get(conn);
        if (!c) return;
        conns.delete(conn);
        later(() => {
          emit({ type: 'close', conn });
          if (!lost() && !cut.has(c.other.ip) && c.other.conns.delete(c.otherConn)) c.other.emit({ type: 'close', conn: c.otherConn });
        });
      },
      async scan(ips, p, hello) {
        const out: { ip: string; reply: string }[] = [];
        for (const to of ips) {
          const target = phones.get(to);
          if (!target || target.port() !== p || cut.has(to)) continue;
          const id = await native.connect(to, p);
          const reply = await new Promise<string>((resolve) => {
            const off = native.onEvent((e: any) => {
              if (e.type === 'line' && e.conn === id) {
                off();
                resolve(e.text);
              }
            });
            native.send(id, hello);
          });
          native.close(id);
          out.push({ ip: to, reply });
        }
        return out;
      },
      watchCalls() {},
      onEvent(l) {
        listeners.add(l);
        return () => listeners.delete(l);
      },
      ring: () => emit({ type: 'call' }),
      kill: () => conns.forEach((_, id) => native.close(id)),
    };
    const self = { ip, emit, conns, port: () => port };
    phones.set(ip, self);
    return native;
  };
  return { phone, cut };
};

const person = (id: string, name: string) => ({ profileId: id, name, pic: '' });

/** What a device's voice page and screen would see. */
const watch = (answer: () => Promise<boolean> = async () => true) => {
  const seen = { events: [] as [string, any][], statuses: [] as NearbyStatus[], ends: [] as NearbyEnd[], asked: [] as string[] };
  return {
    seen,
    last: () => seen.statuses[seen.statuses.length - 1],
    of: (name: string) => seen.events.filter(([e]) => e === name).map(([, p]) => p),
    events: {
      event: (e: string, p: any) => seen.events.push([e, p]),
      status: (s: NearbyStatus) => seen.statuses.push(s),
      end: (r: NearbyEnd) => seen.ends.push(r),
      ask: async (p: any) => {
        seen.asked.push(p.name);
        return answer();
      },
    },
  };
};

const tick = (ms = 50) => jest.advanceTimersByTimeAsync(ms);

beforeEach(() => jest.useFakeTimers());
afterEach(() => {
  jest.clearAllTimers();
  jest.useRealTimers();
});

const setup = async (answer?: () => Promise<boolean>) => {
  const net = createNetwork();
  const hostPhone = net.phone('192.168.43.1');
  const guestPhone = net.phone('192.168.43.20');
  const h = watch(answer);
  const g = watch();
  const host = hostNearby({ native: hostPhone, me: person('p1', 'Rahima'), events: h.events });
  host.send('walkie:join', { peerId: 'nearby-guest' });
  await tick();
  const guest = joinNearby({
    native: guestPhone, me: person('p2', 'Karim'), events: g.events, ip: '192.168.43.1', port: WALKIE_LAN_PORT, dev: 'secret',
  });
  await tick();
  return { net, hostPhone, guestPhone, host, guest, h, g };
};

const joined = async () => {
  const s = await setup();
  s.guest.send('walkie:join', { peerId: 'nearby-host' });
  await tick();
  return s;
};

test('the host asks, and both sides are in the room once it says yes', async () => {
  const { h, g } = await joined();
  expect(h.seen.asked).toEqual(['Karim']);
  expect(h.last()).toMatchObject({ phase: 'linked', peer: { name: 'Karim', profileId: 'p2' } });
  expect(g.last()).toMatchObject({ phase: 'linked', peer: { name: 'Rahima' } });
  expect(g.of('walkie:joined')[0]).toMatchObject({ selfId: 'guest', peerId: 'nearby-host', members: [{ socketId: 'host', profileId: 'p1' }], iceServers: [] });
  expect(h.of('walkie:peer-joined')[0]).toMatchObject({ socketId: 'guest', profileId: 'p2' });
});

test('one talker at a time, and voice goes both ways only from the talker', async () => {
  const { host, guest, h, g } = await joined();
  host.send('walkie:talk', { talking: true });
  await tick();
  expect(g.of('walkie:floor').pop()).toMatchObject({ holder: 'host' });
  guest.send('walkie:talk', { talking: true });
  guest.send('walkie:audio', { to: ['host'], seq: 1, data: 'bm9wZQ==' });
  await tick();
  expect(g.of('walkie:floor-denied')).toHaveLength(1);
  expect(h.of('walkie:audio')).toHaveLength(0);
  host.send('walkie:audio', { to: ['guest'], seq: 1, data: 'aG9zdA==' });
  await tick();
  expect(g.of('walkie:audio')).toEqual([{ from: 'host', profileId: 'p1', seq: 1, data: 'aG9zdA==' }]);
  host.send('walkie:talk', { talking: false });
  await tick();
  guest.send('walkie:talk', { talking: true });
  guest.send('walkie:audio', { to: ['host'], seq: 2, data: 'Z3Vlc3Q=' });
  await tick();
  expect(h.of('walkie:audio')).toEqual([{ from: 'guest', profileId: 'p2', seq: 2, data: 'Z3Vlc3Q=' }]);
});

test('a turn ends by itself after 60 seconds', async () => {
  const { guest, h, g } = await joined();
  guest.send('walkie:talk', { talking: true });
  await tick(FLOOR_MAX_MS - 1000);
  expect(h.of('walkie:floor').pop()).toMatchObject({ holder: 'guest' });
  await tick(1500);
  expect(h.of('walkie:floor').pop()).toMatchObject({ holder: null });
  expect(g.of('walkie:floor').pop()).toMatchObject({ holder: null });
});

test('nothing gets in without the host saying yes', async () => {
  const { g, h } = await setup(async () => false);
  expect(g.seen.ends).toEqual(['declined']);
  expect(h.of('walkie:peer-joined')).toHaveLength(0);
});

test('a third phone is told it is busy, and cannot listen', async () => {
  const s = await joined();
  const third = s.net.phone('192.168.43.30');
  const t = watch();
  joinNearby({ native: third, me: person('p3', 'Third'), events: t.events, ip: '192.168.43.1', port: WALKIE_LAN_PORT });
  await tick(200);
  expect(t.seen.ends).toEqual(['busy']);
  s.host.send('walkie:talk', { talking: true });
  s.host.send('walkie:audio', { to: ['guest'], seq: 1, data: 'c2VjcmV0' });
  await tick();
  expect(t.of('walkie:audio')).toHaveLength(0);
});

test('the joiner leaving puts the host back to waiting', async () => {
  const { guest, h } = await joined();
  guest.close();
  await tick();
  expect(h.last()).toMatchObject({ phase: 'waiting', gone: 'left' });
  expect(h.of('walkie:peer-left')[0]).toMatchObject({ socketId: 'guest' });
});

test('the host leaving ends it for the joiner', async () => {
  const { host, g } = await joined();
  host.send('walkie:leave', {});
  host.close();
  await tick();
  expect(g.seen.ends).toEqual(['host_left']);
});

test('a lost link is noticed on both sides and comes back by itself without asking again', async () => {
  const { net, guest, h, g } = await joined();
  guest.send('walkie:talk', { talking: true });
  net.cut.add('192.168.43.20');
  await tick(12000);
  expect(h.last()).toMatchObject({ phase: 'waiting', gone: 'lost' });
  expect(h.of('walkie:floor').pop()).toMatchObject({ holder: null });
  expect(g.last()).toMatchObject({ phase: 'reconnecting' });
  expect(g.of('walkie:peer-left').pop()).toMatchObject({ socketId: 'host' });
  net.cut.delete('192.168.43.20');
  await tick(3000);
  expect(g.last()).toMatchObject({ phase: 'linked' });
  expect(h.last()).toMatchObject({ phase: 'linked' });
  expect(h.seen.asked).toHaveLength(1);
});

test('a link that stays lost closes, it does not hang', async () => {
  const { net, g } = await joined();
  net.cut.add('192.168.43.1');
  await tick(90000);
  expect(g.seen.ends).toEqual(['lost']);
});

test('a phone that is not there says so', async () => {
  const net = createNetwork();
  const g = watch();
  joinNearby({ native: net.phone('192.168.1.5'), me: person('p2', 'K'), events: g.events, ip: '192.168.1.9', port: WALKIE_LAN_PORT });
  await tick(10000);
  expect(g.seen.ends).toEqual(['unreachable']);
});

test('a call always wins, on either phone', async () => {
  const a = await joined();
  a.hostPhone.ring();
  await tick();
  expect(a.h.seen.ends).toEqual(['call']);
  expect(a.g.seen.ends).toEqual(['host_left']);
  const b = await joined();
  b.guestPhone.ring();
  await tick();
  expect(b.g.seen.ends).toEqual(['call']);
  expect(b.h.last()).toMatchObject({ phase: 'waiting', gone: 'left' });
});

test('the search finds the host, by itself or by room number', async () => {
  const net = createNetwork();
  const hostPhone = net.phone('192.168.43.1');
  hostNearby({ native: hostPhone, me: person('p1', 'Rahima'), events: watch().events });
  await tick();
  const deps = { native: net.phone('192.168.43.20'), addresses: async () => [{ ip: '192.168.43.20', prefix: 24 }] };
  const search = findNearbyHosts(deps);
  await tick(500);
  await expect(search).resolves.toEqual({ onNetwork: true, hosts: [{ ip: '192.168.43.1', port: WALKIE_LAN_PORT, name: 'Rahima', profileId: 'p1', busy: false }] });
  const byNumber = findByRoomNumber('1', deps);
  await tick(200);
  await expect(byNumber).resolves.toMatchObject({ ip: '192.168.43.1' });
  await expect(myRoomNumber(WALKIE_LAN_PORT, async () => [{ ip: '192.168.43.1', prefix: 24, hotspot: true }])).resolves.toBe('1');
});

test('words spoken before the other phone is in are kept for it', () => {
  const got: [string, string, any][] = [];
  const room = createWalkieRoom({ send: (to, e, p) => got.push([to, e, p]) });
  room.handle('host', 'p1', 'walkie:join', {});
  room.handle('host', 'p1', 'walkie:talk', { talking: true });
  room.handle('host', 'p1', 'walkie:audio', { to: [], seq: 1, data: 'ZWFybHk=', early: true });
  room.handle('guest', 'p2', 'walkie:join', {});
  expect(got.filter(([to, e]) => to === 'guest' && e === 'walkie:audio')).toHaveLength(1);
  room.close();
});
