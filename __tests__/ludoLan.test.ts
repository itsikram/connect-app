/**
 * Ludo on the local network: one "phone" hosts the match, others find it,
 * join and play it to the end over real TCP sockets (a stand-in for the
 * native module). Also checks the phone's rule book against the server's.
 */
import path from 'path';
import { createLanSession, ipsFromRoomCode, neighbourIps, roomCodeFor, LAN_PORT } from '../src/lib/ludo/lan/session';
import { rulesFor, turnOrderFor } from '../src/lib/ludo/lan/rules';
import { createLanGameHost, isLanGameId } from '../src/lib/ludo/lan/gameHost';
import { isLudoState } from '../src/lib/ludo/lan/checkState';

const { createFakeLanNative } = require('./ludo/fakeLanNative');

jest.setTimeout(120000);

// Short paths and quick pacing keep a whole match to a few seconds.
const TIMINGS = {
  stepMs: 10,
  moveSettleMs: 20,
  captureMs: 20,
  winMs: 20,
  passMs: 40,
  autoMoveMs: 30,
  botRollMs: 20,
  botMoveMs: 20,
  offlineGraceMs: 400,
  presenceTtlMs: 600,
  sweepMs: 100,
};

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const until = async (check: () => boolean, label: string, ms = 15000) => {
  const end = Date.now() + ms;
  while (!check()) {
    if (Date.now() > end) throw new Error(`timed out: ${label}`);
    await sleep(20);
  }
};

const phone = (id: string, name: string, ip: string) => {
  const native = createFakeLanNative({ only: ['127.0.0.1'] });
  const session = createLanSession({
    native,
    addresses: async () => [{ ip, prefix: 24 }],
    timings: TIMINGS,
    pathLength: 8,
  });
  const me = { profileId: id, name };
  const states: any[] = [];
  const removed: any[] = [];
  session.on('ludo:state', (state: any) => states.push(state));
  session.on('ludo:game:removed', (payload: any) => removed.push(payload));
  const ask = (event: string, payload: any = {}) =>
    new Promise<any>((resolve) => session.emit(event, payload, resolve));
  const last = () => states[states.length - 1];
  return { native, session, me, states, removed, ask, last };
};

// Plays this phone's seat: rolls and moves whenever the state says it may.
const autoplay = (p: ReturnType<typeof phone>, gameId: string) => {
  let busy = false;
  const act = async (state: any) => {
    if (busy || !state || state.gameId !== gameId || state.status !== 'playing' || state.paused) return;
    const seat = state.players[state.currentPlayer];
    if (!seat || seat.kind !== 'human' || seat.profileId !== p.me.profileId) return;
    busy = true;
    if (state.phase === 'roll') await p.ask('ludo:roll', { gameId });
    else if (state.phase === 'move' && state.movable.length) await p.ask('ludo:move', { gameId, pieceIndex: state.movable[0] });
    busy = false;
  };
  p.session.on('ludo:state', act);
  const timer = setInterval(() => act(p.last()), 60);
  return () => clearInterval(timer);
};

describe('Ludo on the local network', () => {
  const phones: ReturnType<typeof phone>[] = [];
  const stops: (() => void)[] = [];
  const make = (id: string, name: string, ip: string) => {
    const p = phone(id, name, ip);
    phones.push(p);
    return p;
  };

  afterEach(async () => {
    stops.splice(0).forEach((stop) => stop());
    phones.splice(0).forEach((p) => p.session.leave());
    await sleep(600);
  });

  test('room numbers and the addresses they stand for', () => {
    expect(roomCodeFor({ ip: '192.168.1.37', prefix: 24 })).toBe('37');
    expect(roomCodeFor({ ip: '10.4.12.9', prefix: 16 })).toBe('12.9');
    expect(ipsFromRoomCode('37', [{ ip: '192.168.1.20', prefix: 24 }])).toEqual(['192.168.1.37']);
    expect(ipsFromRoomCode('12 9', [{ ip: '10.4.3.2', prefix: 16 }])).toEqual(['10.4.12.9']);
    expect(ipsFromRoomCode('192.168.43.1', [])).toEqual(['192.168.43.1']);
    expect(ipsFromRoomCode('abc', [{ ip: '192.168.1.20', prefix: 24 }])).toEqual([]);
    const near = neighbourIps([{ ip: '192.168.43.57', prefix: 24 }]);
    expect(near[0]).toBe('192.168.43.1');
    expect(near).toHaveLength(253);
    expect(near).not.toContain('192.168.43.57');
  });

  test('two phones: host, find, join, play to the end', async () => {
    const host = make('host-1', 'Asha', '127.0.0.1');
    const guest = make('guest-1', 'Bilal', '127.0.0.2');

    const hosted = await host.session.hostGame(host.me, { playerCount: 2 });
    expect(hosted.ok).toBe(true);
    const gameId = hosted.gameId!;
    expect(isLanGameId(gameId)).toBe(true);
    expect(host.session.getStatus()).toMatchObject({ role: 'host', connected: true, code: '1', port: LAN_PORT });
    expect((await host.ask('ludo:join', { gameId })).state.status).toBe('lobby');

    // The guest's phone looks around the network and finds the open game.
    const found = await guest.session.findRooms(guest.me);
    expect(found.onNetwork).toBe(true);
    expect(found.rooms).toHaveLength(1);
    expect(found.rooms[0]).toMatchObject({ gameId, hostName: 'Asha', open: 1, joined: 1, status: 'lobby', member: false });
    // ...or by the number the host reads out.
    expect((await guest.session.findByCode(guest.me, '1'))?.gameId).toBe(gameId);

    expect((await guest.session.joinRoom(guest.me, found.rooms[0])).ok).toBe(true);
    const joined = await guest.ask('ludo:join', { gameId });
    expect(joined).toMatchObject({ ok: true, seat: -1, canJoin: true });
    const seated = await guest.ask('ludo:accept', { gameId });
    expect(seated).toMatchObject({ ok: true, seat: 1 });

    // The last open seat was taken: the match starts by itself, for both.
    await until(() => host.last()?.status === 'playing' && guest.last()?.status === 'playing', 'match started');
    expect(host.last().players[1]).toMatchObject({ kind: 'human', name: 'Bilal', profileId: 'guest-1', online: true });

    // Only the player whose turn it is may act.
    expect((await guest.ask('ludo:roll', { gameId })).error).toBe('not_your_turn');
    // A guest cannot run host-only actions.
    expect((await guest.ask('ludo:replace:bot', { gameId, playerIndex: 0 })).error).toBe('host_only');

    stops.push(autoplay(host, gameId), autoplay(guest, gameId));
    const beat = setInterval(() => {
      host.session.emit('ludo:ping', { gameId });
      guest.session.emit('ludo:ping', { gameId });
    }, 150);
    stops.push(() => clearInterval(beat));

    await until(() => host.last()?.status === 'ended' && guest.last()?.status === 'ended', 'match ended', 90000);
    const a = host.last();
    const b = guest.last();
    expect(b.standings.map((s: any) => s.seat)).toEqual(a.standings.map((s: any) => s.seat));
    expect(a.standings).toHaveLength(2);
    expect(a.players[a.standings[0].seat].pieces.every((piece: any) => piece.steps === a.maxSteps)).toBe(true);
    // Both phones saw the same moves in the same order.
    const moves = (states: any[]) =>
      states.filter((s) => s.lastAction?.type === 'move').map((s) => `${s.lastAction.id}:${s.lastAction.seat}.${s.lastAction.piece}>${s.lastAction.to}`);
    expect([...new Set(moves(guest.states))]).toEqual([...new Set(moves(host.states))]);
  });

  test('host can start early with computers; a guest who leaves is replaced', async () => {
    const host = make('host-2', 'Chitra', '127.0.0.1');
    const guest = make('guest-2', 'Dev', '127.0.0.2');
    const { gameId } = await host.session.hostGame(host.me, { playerCount: 3 });
    await host.ask('ludo:join', { gameId });
    const room = (await guest.session.findRooms(guest.me)).rooms[0];
    expect(room.open).toBe(2);
    await guest.session.joinRoom(guest.me, room);
    await guest.ask('ludo:join', { gameId });
    await guest.ask('ludo:accept', { gameId });
    await until(() => host.last()?.players[1]?.kind === 'human', 'guest seated');
    expect(host.last().status).toBe('lobby');

    // Only the host may start; the empty seat becomes a computer.
    expect((await guest.ask('ludo:start', { gameId })).error).toBe('host_only');
    expect((await host.ask('ludo:start', { gameId })).ok).toBe(true);
    await until(() => guest.last()?.status === 'playing', 'started with a computer');
    expect(guest.last().players[2]).toMatchObject({ kind: 'bot' });

    // A started game no longer shows up as joinable for a stranger...
    const stranger = make('guest-9', 'Eve', '127.0.0.3');
    expect((await stranger.session.findRooms(stranger.me)).rooms).toHaveLength(0);
    // ...but the player who has a seat finds it again.
    const again = make('guest-2', 'Dev', '127.0.0.2');
    expect((await again.session.findRooms(again.me)).rooms[0]).toMatchObject({ gameId, member: true });

    // Leaving hands the seat to the computer.
    await guest.ask('ludo:leave', { gameId });
    await until(() => host.last()?.players[1]?.kind === 'bot', 'seat handed to the computer');
    expect(guest.session.getStatus().role).toBe('none');
  });

  test('a dropped connection is noticed and the guest comes back', async () => {
    const host = make('host-3', 'Farah', '127.0.0.1');
    const guest = make('guest-3', 'Gul', '127.0.0.2');
    const { gameId } = await host.session.hostGame(host.me, { playerCount: 2 });
    await host.ask('ludo:join', { gameId });
    await guest.session.joinRoom(guest.me, (await guest.session.findRooms(guest.me)).rooms[0]);
    await guest.ask('ludo:join', { gameId });
    await guest.ask('ludo:accept', { gameId });
    await until(() => host.last()?.status === 'playing', 'playing');

    guest.native._dropAll();
    await until(() => !guest.session.getStatus().connected, 'guest sees the drop');
    await until(() => host.last()?.players[1]?.isOffline === true, 'host marks the guest away');
    // A request while the link is down fails at once instead of hanging.
    expect((await guest.ask('ludo:roll', { gameId })).error).toBe('offline');

    await until(() => guest.session.getStatus().connected, 'guest reconnects', 8000);
    expect((await guest.ask('ludo:join', { gameId })).seat).toBe(1);
    await until(() => host.last()?.players[1]?.online === true, 'host sees the guest again');
  });

  test('when the host leaves, guests are told the game is over', async () => {
    const host = make('host-4', 'Hina', '127.0.0.1');
    const guest = make('guest-4', 'Ivan', '127.0.0.2');
    const { gameId } = await host.session.hostGame(host.me, { playerCount: 2 });
    await host.ask('ludo:join', { gameId });
    await guest.session.joinRoom(guest.me, (await guest.session.findRooms(guest.me)).rooms[0]);
    await guest.ask('ludo:join', { gameId });
    await guest.ask('ludo:accept', { gameId });
    await until(() => guest.last()?.status === 'playing', 'playing');

    expect((await host.ask('ludo:leave', { gameId })).removed).toBe(true);
    await until(() => guest.removed.length > 0, 'guest told');
    expect(guest.removed[0]).toMatchObject({ gameId, reason: 'host_left' });
    await until(() => guest.session.getStatus().role === 'none', 'guest session closed');
    expect(host.session.getStatus().role).toBe('none');
    await sleep(500);
    expect((await guest.session.findRooms(guest.me)).rooms).toHaveLength(0);
  });
});

describe('someone else on the same Wi-Fi', () => {
  // A network the test drives by hand: connections come from any address.
  const wire = () => {
    const listeners = new Set<(event: any) => void>();
    const sent: [string, any][] = [];
    const closed: string[] = [];
    let replies: any[] = [];
    const native: any = {
      supported: true,
      listen: async () => LAN_PORT,
      stopListening: () => {},
      connect: async () => 'to-host',
      send: async (conn: string, text: string) => {
        sent.push([conn, JSON.parse(text)]);
        return true;
      },
      close: (conn: string) => closed.push(conn),
      scan: async () => replies.map((room, i) => ({ ip: `192.168.1.${50 + i}`, reply: JSON.stringify({ t: 'room', app: 'connect-ludo', v: 1, room }) })),
      onEvent: (fn: any) => {
        listeners.add(fn);
        return () => listeners.delete(fn);
      },
    };
    const event = (one: any) => listeners.forEach((fn) => fn(one));
    const open = (conn: string, ip: string) => event({ type: 'open', conn, ip });
    const line = (conn: string, message: any) => event({ type: 'line', conn, text: JSON.stringify(message) });
    let id = 0;
    const ask = (conn: string, pid: string, key: string | undefined, name: string, payload: any = {}) => {
      id += 1;
      line(conn, { t: 'req', id, pid, key, event: name, payload });
      return sent.find(([to, message]) => to === conn && message.t === 'res' && message.id === id)?.[1].result;
    };
    const session = createLanSession({ native, addresses: async () => [{ ip: '192.168.1.10', prefix: 24 }], timings: TIMINGS });
    return { session, native, sent, closed, event, open, line, ask, answerScans: (rooms: any[]) => (replies = rooms) };
  };
  const seatsOf = (w: ReturnType<typeof wire>) => w.session.getStatus().lastState.players.map((p: any) => [p.kind, p.profileId]);
  let w: ReturnType<typeof wire>;
  let gameId = '';
  const host = async () => {
    w = wire();
    gameId = (await w.session.hostGame({ profileId: 'host-1', name: 'Asha' }, { playerCount: 3 })).gameId!;
  };
  afterEach(async () => {
    w.session.leave();
    await sleep(500);
  });

  test('cannot act as the host', async () => {
    await host();
    w.open('bad', '192.168.1.66');
    for (const event of ['ludo:leave', 'ludo:start', 'ludo:join']) {
      expect(w.ask('bad', 'host-1', undefined, event, { gameId })).toMatchObject({ ok: false, error: 'other_phone' });
    }
    expect(w.session.getStatus()).toMatchObject({ role: 'host', gameId });
    expect(w.session.getStatus().lastState.status).toBe('lobby');
  });

  test('cannot act for a player who is in the game, but that player can come back', async () => {
    await host();
    w.open('g1', '192.168.1.20');
    expect(w.ask('g1', 'guest-1', 'secret', 'ludo:accept', { gameId })).toMatchObject({ ok: true, seat: 1 });
    w.open('bad', '192.168.1.66');
    expect(w.ask('bad', 'guest-1', undefined, 'ludo:leave', { gameId }).error).toBe('other_phone');
    w.open('bad2', '192.168.1.66');
    expect(w.ask('bad2', 'guest-1', 'guess', 'ludo:join', { gameId }).error).toBe('other_phone');
    // Also not while the player's connection is gone.
    w.event({ type: 'close', conn: 'g1' });
    w.open('bad3', '192.168.1.66');
    expect(w.ask('bad3', 'guest-1', 'guess', 'ludo:leave', { gameId }).error).toBe('other_phone');
    await sleep(5);
    expect(seatsOf(w)[1]).toEqual(['human', 'guest-1']);
    // Same phone, new address (another Wi-Fi band): the key says who it is.
    w.open('g2', '192.168.1.21');
    expect(w.ask('g2', 'guest-1', 'secret', 'ludo:join', { gameId })).toMatchObject({ ok: true, seat: 1 });
    w.event({ type: 'close', conn: 'g2' });
    // Same address, the app was started again: a new key.
    w.open('g3', '192.168.1.21');
    expect(w.ask('g3', 'guest-1', 'newer', 'ludo:join', { gameId })).toMatchObject({ ok: true, seat: 1 });
    // The player gives the seat up: it is free for anyone again.
    expect(w.ask('g3', 'guest-1', 'newer', 'ludo:leave', { gameId }).ok).toBe(true);
    w.open('other', '192.168.1.30');
    expect(w.ask('other', 'guest-1', 'mine', 'ludo:accept', { gameId })).toMatchObject({ ok: true, seat: 1 });
  });

  test('a player whose key and address both changed gets the seat back after half a minute', async () => {
    await host();
    w.open('g1', '192.168.1.20');
    expect(w.ask('g1', 'guest-1', 'secret', 'ludo:accept', { gameId })).toMatchObject({ ok: true, seat: 1 });
    const clock = jest.spyOn(Date, 'now');
    const start = Date.now();
    clock.mockImplementation(() => start + 40000);
    w.open('g2', '192.168.43.7');
    expect(w.ask('g2', 'guest-1', 'newer', 'ludo:join', { gameId }).error).toBe('other_phone'); // still here
    w.event({ type: 'close', conn: 'g1' });
    clock.mockImplementation(() => start + 60000);
    expect(w.ask('g2', 'guest-1', 'newer', 'ludo:join', { gameId }).error).toBe('other_phone');
    clock.mockImplementation(() => start + 71000);
    expect(w.ask('g2', 'guest-1', 'newer', 'ludo:join', { gameId })).toMatchObject({ ok: true, seat: 1 });
    clock.mockRestore();
  });

  test('a connection that named a player before they sat down does not get their seat', async () => {
    await host();
    w.open('bad', '192.168.1.66');
    expect(w.ask('bad', 'guest-1', 'x', 'ludo:join', { gameId }).ok).toBe(true);
    w.open('g1', '192.168.1.20');
    expect(w.ask('g1', 'guest-1', 'secret', 'ludo:accept', { gameId }).ok).toBe(true);
    expect(w.ask('bad', 'guest-1', 'x', 'ludo:leave', { gameId }).error).toBe('other_phone');
  });

  test('a player with an older app keeps their seat while connected, and can come back', async () => {
    await host();
    w.open('g1', '192.168.1.20');
    expect(w.ask('g1', 'guest-1', undefined, 'ludo:accept', { gameId }).ok).toBe(true);
    w.open('bad', '192.168.1.66');
    expect(w.ask('bad', 'guest-1', undefined, 'ludo:leave', { gameId }).error).toBe('other_phone');
    w.event({ type: 'close', conn: 'g1' });
    w.open('g2', '192.168.1.21');
    expect(w.ask('g2', 'guest-1', undefined, 'ludo:join', { gameId })).toMatchObject({ ok: true, seat: 1 });
  });

  test('cannot use up the host with connections', async () => {
    await host();
    for (let i = 0; i < 20; i += 1) w.open(`same${i}`, '192.168.1.66');
    expect(w.session._guests()).toBe(12);
    for (let i = 0; i < 90; i += 1) w.open(`c${i}`, `10.0.0.${i}`);
    expect(w.session._guests()).toBe(64);
    expect(w.closed).toHaveLength(8 + 38);
  });

  test('a phone that only pretends to host cannot end the app of who joins', async () => {
    w = wire();
    const real = createLanGameHost({ emit: () => {}, timings: TIMINGS });
    const good = real.handle('create', 'host-1', { playerCount: 2, host: { name: 'Asha' } }).state!;
    real.shutdown();
    gameId = good.gameId;
    expect(isLudoState(JSON.parse(JSON.stringify(good)))).toBe(true);
    const states: any[] = [];
    w.session.on('ludo:state', (state: any) => states.push(state));
    await w.session.joinRoom({ profileId: 'guest-1' }, { ip: '192.168.1.66', port: LAN_PORT, gameId });
    const player = good.players[0];
    const broken = [
      null,
      'text',
      { gameId },
      { ...good, players: null },
      { ...good, players: [player] },
      { ...good, players: [player, { ...player, name: { toString: 1 } }] },
      { ...good, players: [player, { ...player, color: {} }] },
      { ...good, players: [player, { ...player, pieces: [1, 2, 3, 4] }] },
      { ...good, movable: 'all' },
      { ...good, currentPlayer: 9 },
      // Would draw a thousand million steps.
      { ...good, lastAction: { id: 1, type: 'move', seat: 0, piece: 0, from: 0, to: 1e9 } },
    ];
    broken.forEach((payload) => w.line('to-host', { t: 'ev', event: 'ludo:state', payload }));
    expect(states).toHaveLength(0);
    expect(w.session.getStatus().lastState).toBeNull();
    const answer = new Promise<any>((resolve) => w.session.emit('ludo:join', { gameId }, resolve));
    const request = w.sent[w.sent.length - 1][1];
    expect(request.key).toMatch(/^[0-9a-f]{32}$/);
    w.line('to-host', { t: 'res', id: request.id, result: { ok: true, state: broken[3] } });
    expect(await answer).toMatchObject({ ok: false, error: 'bad_answer' });
    w.line('to-host', { t: 'ev', event: 'ludo:state', payload: good });
    expect(states).toHaveLength(1);
  });

  test('the list of nearby games shows only what makes sense', async () => {
    w = wire();
    const room = { gameId: 'lan-1', status: 'lobby', playerCount: 2, joined: 1, open: 1, hostName: 'Asha', players: [{ kind: 'human', name: 'Asha', color: '#E53935' }] };
    w.answerScans([
      room,
      { ...room, status: 'party' },
      { ...room, gameId: { a: 1 } },
      { ...room, gameId: 'lan-2', hostName: { a: 1 }, hostAvatar: ['x'], open: 1, joined: 1e9, players: [null, 'x', { kind: {}, name: [], color: { a: 1 } }] },
    ]);
    const { rooms } = await w.session.findRooms({ profileId: 'me' });
    expect(rooms).toHaveLength(2);
    expect(rooms[0]).toMatchObject({ gameId: 'lan-1', hostName: 'Asha', member: false, players: room.players });
    expect(rooms[1]).toMatchObject({ hostName: 'Player', hostAvatar: null, joined: 0, players: [{ kind: '', name: '', color: '#888888' }] });
  });
});

describe("the phone's rule book matches the server's", () => {
  const serverEngine = (() => {
    try {
      return require(path.resolve(__dirname, '../../server/sockets/ludo/engine.js'));
    } catch {
      return null;
    }
  })();
  const maybe = serverEngine ? test : test.skip;

  // Small repeatable random numbers.
  let seed = 20261222;
  const rand = (n: number) => {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff;
    return seed % n;
  };

  maybe('same legal moves, captures and computer choices on random boards', () => {
    [57, 8].forEach((length) => {
      const mine = rulesFor(length);
      const theirs = serverEngine.rulesFor(length);
      expect(mine.maxSteps).toBe(theirs.maxSteps);
      for (let round = 0; round < 1500; round += 1) {
        const playerCount = 2 + rand(3);
        const seats = Array.from({ length: playerCount }, () => ({
          pieces: Array.from({ length: 4 }, () => (rand(4) === 0 ? 0 : rand(mine.maxSteps + 1))),
        }));
        const mover = rand(playerCount);
        const dice = 1 + rand(6);
        const legal = mine.legalPieces(seats[mover].pieces, dice);
        expect(legal).toEqual(theirs.legalPieces(seats[mover].pieces, dice));
        // The same choice for every strength, also when chance decides.
        ['easy', 'medium', 'hard', undefined, 'nonsense'].forEach((level) => {
          const luck = [rand(1000) / 1000, rand(1000) / 1000];
          const from = () => {
            let next = 0;
            return () => luck[next++ % 2];
          };
          const choice = mine.pickBotPiece(seats, mover, dice, playerCount, legal, level, from());
          expect(choice).toBe(theirs.pickBotPiece(seats, mover, dice, playerCount, legal, level, from()));
          expect(legal.length ? legal.includes(choice) : choice === -1).toBe(true);
        });
        if (!legal.length) continue;
        const piece = legal[rand(legal.length)];
        const from = seats[mover].pieces[piece];
        const to = mine.targetSteps(from, dice);
        expect(to).toBe(theirs.targetSteps(from, dice));
        const after = seats.map((seat) => ({ pieces: [...seat.pieces] }));
        after[mover].pieces[piece] = to;
        const sort = (hits: any[]) => hits.map((h) => `${h.seat}:${h.piece}`).sort();
        expect(sort(mine.capturesAfterMove(after, mover, from, to, playerCount))).toEqual(
          sort(theirs.capturesAfterMove(after, mover, from, to, playerCount)),
        );
      }
    });
    expect(turnOrderFor(4)).toEqual(serverEngine.turnOrderFor(4));
    expect(turnOrderFor(2)).toEqual(serverEngine.turnOrderFor(2));
  });
});
