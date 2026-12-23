/**
 * Ludo on the local network: one "phone" hosts the match, others find it,
 * join and play it to the end over real TCP sockets (a stand-in for the
 * native module). Also checks the phone's rule book against the server's.
 */
import path from 'path';
import { createLanSession, ipsFromRoomCode, neighbourIps, roomCodeFor, LAN_PORT } from '../src/lib/ludo/lan/session';
import { rulesFor, turnOrderFor } from '../src/lib/ludo/lan/rules';
import { isLanGameId } from '../src/lib/ludo/lan/gameHost';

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
        expect(mine.pickBotPiece(seats, mover, dice, playerCount, legal)).toBe(
          theirs.pickBotPiece(seats, mover, dice, playerCount, legal),
        );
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
