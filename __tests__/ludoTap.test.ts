/**
 * Tap phones to join a nearby Ludo game (NFC): what the phones tell each
 * other (the "cards"), what a tap means for each side, and joining the game
 * a host's card points to over real TCP sockets.
 */
import { createLanSession, LAN_PORT } from '../src/lib/ludo/lan/session';
import {
  TAP_MAX_BYTES,
  guestCard,
  hostCard,
  joinFromCard,
  readCard,
  tapErrorText,
  tapOutcome,
  tapProblem,
  utf8Length,
} from '../src/lib/ludo/lan/tap';

const { createFakeLanNative } = require('./ludo/fakeLanNative');

jest.setTimeout(60000);

const HOSTING = { role: 'host' as const, gameId: 'lan-mxyw8wmva80c5c', port: LAN_PORT, hostIp: '192.168.43.1' };

describe('cards', () => {
  it('a host card holds the room and reads back', () => {
    const text = hostCard({ name: 'Rafi Hasan' }, HOSTING, [{ ip: '192.168.43.1', prefix: 24 }, { ip: '10.20.30.40', prefix: 16 }])!;
    expect(readCard(text)).toEqual({
      role: 'host',
      name: 'Rafi Hasan',
      ips: ['192.168.43.1', '10.20.30.40'],
      port: LAN_PORT,
      gameId: 'lan-mxyw8wmva80c5c',
    });
  });

  it('a guest card only says who it is', () => {
    expect(readCard(guestCard({ name: 'Ana' }))).toEqual({ role: 'guest', name: 'Ana' });
    expect(readCard(guestCard({ name: undefined }))).toEqual({ role: 'guest', name: 'Player' });
  });

  it('always fits one NFC frame, also with a long Bangla name and three addresses', () => {
    const name = 'মোহাম্মদ আব্দুল্লাহ আল মামুন চৌধুরী রাফি হাসান';
    const text = hostCard({ name }, { ...HOSTING, gameId: `lan-${'x'.repeat(40)}`, port: 53339, hostIp: '192.168.100.200' }, [
      { ip: '192.168.100.200', prefix: 24 },
      { ip: '172.168.100.201', prefix: 24 },
      { ip: '100.168.100.202', prefix: 24 },
      { ip: '10.168.100.203', prefix: 24 },
    ])!;
    expect(utf8Length(text)).toBeLessThanOrEqual(TAP_MAX_BYTES);
    // The same count the long way: every byte of the encoded text.
    expect(utf8Length(text)).toBe(encodeURIComponent(text).replace(/%[0-9A-F]{2}/g, 'x').length);
    const card = readCard(text) as any;
    expect(card.ips).toEqual(['192.168.100.200', '172.168.100.201', '100.168.100.202']);
    // The name is cut on a whole letter, never in the middle of one.
    expect(name.startsWith(card.name)).toBe(true);
    expect(card.name.length).toBeGreaterThan(5);
    expect(utf8Length(guestCard({ name }))).toBeLessThanOrEqual(TAP_MAX_BYTES);
  });

  it('a name cannot break the card', () => {
    const card = readCard(hostCard({ name: 'A"\\\n"},{"r":"g' }, HOSTING, [])!) as any;
    expect(card.role).toBe('host');
    expect(card.gameId).toBe(HOSTING.gameId);
  });

  it('there is no host card without a room or an address', () => {
    expect(hostCard({ name: 'R' }, { ...HOSTING, role: 'guest' }, [{ ip: '10.0.0.2', prefix: 24 }])).toBeNull();
    expect(hostCard({ name: 'R' }, { ...HOSTING, gameId: null }, [{ ip: '10.0.0.2', prefix: 24 }])).toBeNull();
    expect(hostCard({ name: 'R' }, { ...HOSTING, hostIp: null }, [])).toBeNull();
    expect(hostCard({ name: 'R' }, { ...HOSTING, hostIp: null }, [{ ip: '10.0.0.2', prefix: 24 }])).not.toBeNull();
  });

  it('refuses what is not a card of this app and version', () => {
    const good = JSON.parse(hostCard({ name: 'R' }, HOSTING, [])!);
    const bad = (change: Record<string, unknown>) => readCard(JSON.stringify({ ...good, ...change }));
    expect(readCard(JSON.stringify(good))).not.toBeNull();
    expect(bad({ a: 'other-app' })).toBeNull();
    expect(bad({ v: 2 })).toBeNull();
    expect(bad({ r: 'x' })).toBeNull();
    expect(bad({ i: [] })).toBeNull();
    expect(bad({ i: ['300.1.1.1'] })).toBeNull();
    expect(bad({ i: ['example.com'] })).toBeNull();
    expect(bad({ p: 80 })).toBeNull();
    expect(bad({ p: 70000 })).toBeNull();
    expect(bad({ g: 'abc123' })).toBeNull(); // an online game id is not a nearby game
    expect(readCard('not json')).toBeNull();
    expect(readCard('')).toBeNull();
    expect(readCard(null)).toBeNull();
    expect(readCard('[1,2]')).toBeNull();
  });
});

describe('what a tap means', () => {
  const host = readCard(hostCard({ name: 'Rafi' }, HOSTING, []));
  const guest = readCard(guestCard({ name: 'Ana' }));

  it('guest meets host: join', () => {
    expect(tapOutcome('guest', host)).toEqual({ kind: 'join', card: host });
  });
  it('host meets guest: the room was handed over', () => {
    expect(tapOutcome('host', guest)).toEqual({ kind: 'sent', name: 'Ana' });
  });
  it('two guests, two hosts, or an unknown card: say why', () => {
    expect(tapProblem(tapOutcome('guest', guest))).toMatch(/Ana isn't hosting/);
    expect(tapProblem(tapOutcome('host', host))).toMatch(/Rafi is hosting a game too/);
    expect(tapProblem(tapOutcome('guest', null))).toMatch(/different version/);
    expect(tapProblem(tapOutcome('guest', host))).toBe('');
  });
  it('closing the iPhone sheet is not an error to show', () => {
    expect(tapErrorText('cancelled')).toBe('');
    expect(tapErrorText('timeout')).toBe('');
    expect(tapErrorText('not_ready')).toMatch(/Nearby/);
    expect(tapErrorText('unavailable')).toMatch(/room number/);
    expect(tapErrorText('whatever')).toMatch(/Try again/);
  });
});

describe('joining from a card', () => {
  const TIMINGS = { stepMs: 10, moveSettleMs: 20, captureMs: 20, winMs: 20, passMs: 40, autoMoveMs: 30, botRollMs: 20, botMoveMs: 20, offlineGraceMs: 400, presenceTtlMs: 600, sweepMs: 100 };
  const phones: any[] = [];
  const phone = (id: string, name: string) => {
    const native = createFakeLanNative({ only: ['127.0.0.1'] });
    const session = createLanSession({ native, addresses: async () => [{ ip: '127.0.0.1', prefix: 24 }], timings: TIMINGS, pathLength: 8 });
    const me = { profileId: id, name };
    const ask = (event: string, payload: any = {}) => new Promise<any>((resolve) => session.emit(event, payload, resolve));
    const p = { native, session, me, ask };
    phones.push(p);
    return p;
  };
  const cardOf = async (p: ReturnType<typeof phone>) =>
    readCard(hostCard(p.me, p.session.getStatus(), [{ ip: '127.0.0.1', prefix: 24 }])) as Extract<ReturnType<typeof readCard>, { role: 'host' }>;

  afterEach(() => {
    phones.splice(0).forEach((p) => {
      p.session.leave();
      p.native.stopListening();
    });
  });

  it('the phone that read the host card joins that game and gets a seat', async () => {
    const host = phone('h1', 'Rafi');
    const guest = phone('g1', 'Ana');
    const hosted = await host.session.hostGame(host.me, { playerCount: 2, seats: [] });
    expect(hosted.ok).toBe(true);
    const card = await cardOf(host);
    expect(card.gameId).toBe(hosted.gameId);

    const joined = await joinFromCard(guest.session, guest.me, card);
    expect(joined).toEqual({ ok: true, gameId: hosted.gameId, take: true });
    expect(guest.session.getStatus().role).toBe('guest');

    const seat = await guest.ask('ludo:accept', { gameId: hosted.gameId });
    expect(seat.ok).toBe(true);
    expect(seat.state.status).toBe('playing');
    expect(seat.state.players.map((player: any) => player.name)).toEqual(['Rafi', 'Ana']);
  });

  it('says so when the host cannot be reached (another Wi-Fi)', async () => {
    const guest = phone('g2', 'Ana');
    const card = { role: 'host' as const, name: 'Rafi', ips: ['127.0.0.1'], port: 53999, gameId: 'lan-nobody' };
    const result = await joinFromCard(guest.session, guest.me, card, { tries: 2, gapMs: 20 });
    expect(result.ok).toBe(false);
    expect((result as any).message).toMatch(/can't reach it/);
    expect((result as any).message).toMatch(/same Wi-Fi as Rafi/);
    expect(guest.session.getStatus().role).toBe('none');
  });

  it('does not join another game that happens to be at the same address', async () => {
    const host = phone('h3', 'Rafi');
    const guest = phone('g3', 'Ana');
    await host.session.hostGame(host.me, { playerCount: 2, seats: [] });
    const card = { ...(await cardOf(host)), gameId: 'lan-an-older-game' };
    const result = await joinFromCard(guest.session, guest.me, card, { tries: 1 });
    expect(result.ok).toBe(false);
    expect(guest.session.getStatus().role).toBe('none');
  });

  it('a game that already started is not joined, but the player who has a seat gets back in', async () => {
    const host = phone('h4', 'Rafi');
    const first = phone('g4', 'Ana');
    const late = phone('g5', 'Bela');
    const hosted = await host.session.hostGame(host.me, { playerCount: 2, seats: [] });
    const card = await cardOf(host);
    expect((await joinFromCard(first.session, first.me, card)).ok).toBe(true);
    expect((await first.ask('ludo:accept', { gameId: hosted.gameId })).ok).toBe(true);

    const refused = await joinFromCard(late.session, late.me, card, { tries: 1 });
    expect(refused).toEqual({ ok: false, message: "Rafi's game has already started." });

    // Ana's app was closed and opened again: a tap brings her back to her seat.
    first.session.leave({ tellHost: false });
    const back = await joinFromCard(first.session, first.me, card, { tries: 1 });
    expect(back).toEqual({ ok: true, gameId: hosted.gameId, take: false });
  });

  it('a full waiting room says full', async () => {
    const room = { ip: '127.0.0.1', port: LAN_PORT, gameId: 'lan-full', status: 'lobby', playerCount: 2, joined: 2, open: 0, hostName: 'Rafi', hostAvatar: null, member: false, players: [] };
    const lan = { findAt: jest.fn(async () => [room as any]), joinRoom: jest.fn() };
    const result = await joinFromCard(lan as any, { profileId: 'x', name: 'X' }, { role: 'host', name: 'Rafi', ips: ['127.0.0.1'], port: LAN_PORT, gameId: 'lan-full' });
    expect(result).toEqual({ ok: false, message: "Rafi's game is full." });
    expect(lan.joinRoom).not.toHaveBeenCalled();
    expect(lan.findAt).toHaveBeenCalledWith({ profileId: 'x', name: 'X' }, ['127.0.0.1'], LAN_PORT);
  });
});

describe('hosting again right after leaving a room', () => {
  // A phone whose port is still closing for the first `busy` tries (what Android does right after stopListening).
  const sticky = (busy: number) => {
    const calls = { listen: 0, stop: 0 };
    const native: any = {
      supported: true,
      listen: async (port: number) => {
        calls.listen += 1;
        return calls.listen <= busy ? port + 1 : port;
      },
      stopListening: () => {
        calls.stop += 1;
      },
      connect: async () => {
        throw new Error('connect_failed');
      },
      send: async () => false,
      close: () => {},
      scan: async () => [],
      onEvent: () => () => {},
    };
    const session = createLanSession({ native, addresses: async () => [{ ip: '192.168.1.16', prefix: 24 }] });
    return { calls, session };
  };

  it('waits for the usual port, so other phones still find the room', async () => {
    const { calls, session } = sticky(2);
    const hosted = await session.hostGame({ profileId: 'h', name: 'Rafi' }, { playerCount: 2, seats: [] });
    expect(hosted.ok).toBe(true);
    expect(session.getStatus().port).toBe(LAN_PORT);
    expect(session.getStatus().code).toBe('16');
    expect(calls.listen).toBe(3);
    session.leave();
  });

  it('settles for another port when the usual one stays taken', async () => {
    const { calls, session } = sticky(99);
    const hosted = await session.hostGame({ profileId: 'h', name: 'Rafi' }, { playerCount: 2, seats: [] });
    expect(hosted.ok).toBe(true);
    expect(session.getStatus().port).toBe(LAN_PORT + 1);
    expect(session.getStatus().code).toBe(`16:${LAN_PORT + 1}`);
    expect(calls.listen).toBe(5);
    session.leave();
  });
});
