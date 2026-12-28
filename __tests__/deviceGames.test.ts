/**
 * Games without internet and without a second phone (src/lib/deviceGame):
 * chess, carrom and Ludo against the computer or two on one phone. The rules
 * run on this phone and the games are kept here, one list per account.
 */
import { createDeviceGames, isDeviceSetup } from '../src/lib/deviceGame/host';
import { CHESS_DEVICE } from '../src/lib/chess/device';
import { CARROM_DEVICE } from '../src/lib/carrom/device';
import { LUDO_DEVICE } from '../src/lib/ludo/device';

jest.mock('@react-native-async-storage/async-storage', () => require('@react-native-async-storage/async-storage/jest/async-storage-mock'));
jest.mock('../src/contexts/SocketContext', () => ({ useSocket: () => ({}) }));

const ADA = 'a'.repeat(24);
const BO = 'b'.repeat(24);

const memory = () => {
  const saved = new Map<string, string>();
  return { saved, getItem: async (key: string) => saved.get(key) ?? null, setItem: async (key: string, value: string) => void saved.set(key, value) };
};
const phoneOf = (spec: any, storage: any, who = ADA) => {
  const games = createDeviceGames({ spec, storage });
  void games.open(who);
  const ask = (event: string, payload: any = {}) => new Promise<any>((done) => games.emit(event, payload, done));
  return { games, ask };
};
const host = { name: 'Ada' };

test('only games without another phone are played here', () => {
  expect(isDeviceSetup({ opponent: { kind: 'bot' } })).toBe(true);
  expect(isDeviceSetup({ opponent: { kind: 'local' } })).toBe(true);
  expect(isDeviceSetup({ opponent: { kind: 'invite', profileId: BO } })).toBe(false);
  expect(isDeviceSetup({ opponent: { kind: 'open' } })).toBe(false);
  expect(isDeviceSetup({ seats: [{ kind: 'bot' }, { kind: 'local' }] })).toBe(true);
  expect(isDeviceSetup({ seats: [{ kind: 'bot' }, { kind: 'invite' }] })).toBe(false);
  expect(isDeviceSetup({ seats: [{ kind: 'invite' }, { kind: 'bot' }] })).toBe(false);
  expect(isDeviceSetup({ seats: [{ kind: 'local' }] })).toBe(true);
  expect(isDeviceSetup({ seats: [] })).toBe(false);
  expect(isDeviceSetup(undefined)).toBe(false);
});

test.each([
  ['chess', CHESS_DEVICE, { opponent: { kind: 'bot', level: 'hard' }, color: 'w' }],
  ['carrom', CARROM_DEVICE, { opponent: { kind: 'bot', level: 'hard' }, color: 'w', variant: 'points' }],
  ['ludo', LUDO_DEVICE, { playerCount: 3, seats: [{ kind: 'bot' }, { kind: 'local', name: 'Cy' }] }],
])('%s: saved, listed, there again after a restart, separate per account, and deleted', async (prefix, spec: any, setup) => {
  const storage = memory();
  const first = phoneOf(spec, storage);
  const seen: any[] = [];
  first.games.on(`${prefix}:state`, (state) => seen.push(state));
  const made = await first.ask(`${prefix}:create`, { ...setup, host });
  expect(made).toMatchObject({ ok: true, seat: 0, state: { status: 'playing' } });
  expect(first.games.isMine(made.gameId)).toBe(true);
  expect(spec.game.isGameId(made.gameId)).toBe(false); // it is no nearby game
  expect(await first.ask(`${prefix}:join`, { gameId: made.gameId })).toMatchObject({ ok: true, seat: 0, canJoin: false });
  expect(seen.length).toBeGreaterThan(0);
  expect(await first.ask(`${prefix}:ping`, { gameId: made.gameId })).toHaveProperty('serverTs');
  expect(await first.ask(`${prefix}:pause`, { gameId: made.gameId })).toMatchObject({ ok: true, state: { paused: true } });
  await first.games.flush();

  const again = phoneOf(spec, storage);
  expect(await again.games.list()).toEqual([expect.objectContaining({ gameId: made.gameId, status: 'playing', paused: true, isHost: true, mySeat: 0 })]);
  expect(await again.ask(`${prefix}:join`, { gameId: made.gameId })).toMatchObject({ ok: true, seat: 0, state: { paused: true, players: made.state.players.map((p: any) => ({ name: p.name, kind: p.kind })) } });
  expect(await again.ask(`${prefix}:resume`, { gameId: made.gameId })).toMatchObject({ ok: true, state: { paused: false } });

  // Somebody else signs in on this phone: their own, empty list.
  await again.games.open(BO);
  expect(await again.games.list()).toEqual([]);
  expect(await again.ask(`${prefix}:join`, { gameId: made.gameId })).toMatchObject({ ok: false, error: 'not_found' });
  await again.games.open(ADA);
  expect(await again.games.list()).toHaveLength(1);

  expect(await again.ask(`${prefix}:leave`, { gameId: made.gameId })).toMatchObject({ ok: true });
  expect(await again.games.list()).toEqual([]);
  await again.games.flush();
  expect(await phoneOf(spec, storage).games.list()).toEqual([]);
});

test('a finished game leaves the list, and one for another person is refused', async () => {
  const { games, ask } = phoneOf(CHESS_DEVICE, memory());
  const { gameId } = await ask('chess:create', { opponent: { kind: 'local', name: 'Cy' }, color: 'w', host });
  for (const [ply, [from, to]] of [['f2', 'f3'], ['e7', 'e5'], ['g2', 'g4'], ['d8', 'h4']].entries()) {
    expect(await ask('chess:move', { gameId, ply, from, to })).toMatchObject({ ok: true });
  }
  expect(await ask('chess:join', { gameId })).toMatchObject({ state: { status: 'ended' } });
  expect(await games.list()).toEqual([]);
  expect(await ask('chess:rematch', { gameId })).toMatchObject({ ok: true, state: { status: 'playing' } });
  expect(await games.list()).toHaveLength(1);
  expect(await ask('chess:create', { opponent: { kind: 'invite', profileId: BO }, host })).toMatchObject({ ok: false });
});

test('thirty open games is enough, and storage that is broken does not stop play', async () => {
  const { games, ask } = phoneOf(CARROM_DEVICE, { getItem: async () => '{not json', setItem: async () => { throw new Error('full'); } });
  for (let n = 0; n < 30; n += 1) expect(await ask('carrom:create', { opponent: { kind: 'bot' }, host })).toMatchObject({ ok: true });
  expect(await ask('carrom:create', { opponent: { kind: 'bot' }, host })).toMatchObject({ ok: false, error: 'too_many_games' });
  await games.flush();
  expect(await games.list()).toHaveLength(30);
});

test('Ludo: a match goes on where it stood, and the turn is not given twice', async () => {
  jest.useFakeTimers();
  try {
    const storage = memory();
    const first = phoneOf(LUDO_DEVICE, storage);
    let state: any;
    first.games.on('ludo:state', (next) => (state = next));
    const { gameId } = await first.ask('ludo:create', { playerCount: 2, seats: [{ kind: 'local', name: 'Cy' }], host });
    state = (await first.ask('ludo:join', { gameId })).state;
    for (let n = 0; n < 400 && state.players.every((p: any) => p.pieces.every((piece: any) => piece.steps < 8)); n += 1) {
      if (state.phase === 'roll') await first.ask('ludo:roll', { gameId });
      else if (state.phase === 'move') await first.ask('ludo:move', { gameId, pieceIndex: state.movable[0] });
      await jest.advanceTimersByTimeAsync(400);
      if (n % 9 === 0) await first.ask('ludo:ping', { gameId });
    }
    const places = (s: any) => s.players.map((p: any) => p.pieces.map((piece: any) => piece.steps));
    // Up to a turn that is waiting for its player.
    while (state.phase !== 'roll') await jest.advanceTimersByTimeAsync(200);
    await first.games.flush();
    const again = phoneOf(LUDO_DEVICE, storage);
    const joined = await again.ask('ludo:join', { gameId });
    expect(places(joined.state)).toEqual(places(state));
    expect(joined.state.currentPlayer).toBe(state.currentPlayer);
    expect(places(joined.state).flat().some((steps: number) => steps >= 8)).toBe(true);
  } finally {
    jest.useRealTimers();
  }
});
