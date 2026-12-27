/**
 * What another phone on the Wi-Fi sends as a chess or carrom game: every state
 * of a real game is drawn, a made-up one is dropped before the board sees it.
 */
// Only the rules of the games are needed here, not the phone's network.
jest.mock('../src/lib/ludo/lan', () => ({ lanSessionOf: () => null, useGameLink: () => null }));
import { CHESS_LAN } from '../src/lib/chess/lan';
import { CARROM_LAN } from '../src/lib/carrom/lan';
import { shotProblem } from '../src/lib/carrom/physics';

const copy = (value: any) => JSON.parse(JSON.stringify(value));
const HOST = 'a'.repeat(24);
const GUEST = 'b'.repeat(24);

/** A hosting phone; `seen` holds every state it sent. */
const hostOf = (game: any) => {
  const seen: any[] = [];
  const host = game.createHost({ emit: (_to: string, event: string, payload: any) => event === `${game.prefix}:state` && seen.push(copy(payload)), now: () => Date.now() });
  const run = (action: string, who: string, payload: any = {}) => {
    const result = host.handle(action, who, payload, { socketId: who });
    if (result.state) seen.push(copy(result.state));
    return result;
  };
  return { seen, run, close: () => host.shutdown('end') };
};
const open = (game: any, extra: any = {}) => {
  const table = hostOf(game);
  const { gameId } = table.run('create', HOST, { mode: 'online', color: 'w', host: { name: 'Asha' }, ...extra }).state;
  table.run('join', GUEST, { gameId, me: { name: 'Bo' } });
  table.run('accept', GUEST, { gameId, me: { name: 'Bo' } });
  return { ...table, gameId, last: () => table.seen[table.seen.length - 1] };
};
const refused = (game: any, good: any, changes: Record<string, any>) =>
  Object.entries(changes).filter(([, change]) => game.isState({ ...copy(good), ...change })).map(([name]) => name);

test('chess: a whole game passes, made-up positions do not', () => {
  const table = open(CHESS_LAN);
  expect(table.last().status).toBe('playing');
  const seats = [HOST, GUEST];
  [['e2', 'e4'], ['e7', 'e5'], ['d1', 'h5'], ['b8', 'c6'], ['f1', 'c4'], ['g8', 'f6']].forEach(([from, to], i) =>
    expect(table.run('move', seats[i % 2], { gameId: table.gameId, from, to, ply: i }).ok).toBe(true),
  );
  table.run('pause', GUEST, { gameId: table.gameId });
  table.run('resume', GUEST, { gameId: table.gameId });
  table.run('draw', HOST, { gameId: table.gameId });
  table.run('answer', GUEST, { gameId: table.gameId, kind: 'draw', accept: false });
  table.run('move', HOST, { gameId: table.gameId, from: 'h5', to: 'f7', ply: 6 });
  expect(table.last().result?.reason).toBe('checkmate');
  table.run('rematch', GUEST, { gameId: table.gameId });
  expect(new Set(table.seen.map((state) => state.lastAction?.type)).size).toBeGreaterThan(4);
  expect(table.seen.filter((state) => !CHESS_LAN.isState!(state))).toEqual([]);

  const good = table.seen.find((state) => state.ply === 3);
  expect(
    refused(CHESS_LAN, good, {
      fen: { fen: 'nothing' }, noFen: { fen: null }, longFen: { fen: 'p'.repeat(1e5) }, moves: { moves: 'e4' }, move: { moves: [{}] },
      many: { moves: Array(6000).fill('e4') }, players: { players: [good.players[0]] }, name: { players: [good.players[0], { ...good.players[1], name: {} }] },
      score: { score: null }, wins: { score: { wins: 'x', draws: 0 } }, last: { lastMove: 'e4' }, result: { result: { reason: {} } },
      action: { lastAction: { id: 9, type: 'move', from: {}, to: 'e4' } }, turn: { turn: 'x' }, offer: { drawOffer: 1 },
    }),
  ).toEqual([]);
  table.close();
});

test('carrom: a whole game passes, made-up boards and shots do not', () => {
  const table = open(CARROM_LAN, { variant: 'classic' });
  expect(table.last().status).toBe('playing');
  for (let i = 0; i < 12 && table.last().status === 'playing'; i += 1) {
    const state = table.last();
    const seat = state.turnSeat;
    const shot = [500, 420, 580, 350, 650].map((x) => ({ x, dx: 120 * (i % 3), dy: seat === 0 ? -900 : 900, power: 700 })).find((one) => !shotProblem(state.pieces, seat, one));
    const who = state.players[seat].profileId;
    table.run('aim', who, { gameId: table.gameId, ...shot, shots: state.shots });
    expect(table.run('shoot', who, { gameId: table.gameId, shot, shots: state.shots, ...shot }).ok).toBe(true);
  }
  table.run('resign', GUEST, { gameId: table.gameId });
  table.run('rematch', HOST, { gameId: table.gameId });
  expect(table.seen.filter((state) => state.lastAction?.type === 'shot').length).toBeGreaterThan(5);
  expect(table.seen.filter((state) => !CARROM_LAN.isState!(state))).toEqual([]);

  const good = table.seen.filter((state) => state.lastAction?.type === 'shot').pop();
  const shot = (change: any) => ({ lastAction: { ...good.lastAction, ...change } });
  expect(
    refused(CARROM_LAN, good, {
      pieces: { pieces: 'all' }, few: { pieces: [] }, spot: { pieces: [...good.pieces.slice(1), ['a', 'b']] }, far: { pieces: [...good.pieces.slice(1), [1e9, 0]] },
      got: { got: null }, queen: { queen: 'held' }, players: { players: null }, score: { score: {} }, level: { players: [good.players[0], { ...good.players[1], score: 'x' }] },
      noShot: shot({ shot: null }), power: shot({ shot: { ...good.lastAction.shot, power: 1e9 } }), from: shot({ from: [] }), seat: shot({ seat: 7 }),
      outcome: shot({ outcome: null }), potted: shot({ outcome: { ...good.lastAction.outcome, potted: 'x' } }), returned: shot({ outcome: { ...good.lastAction.outcome, returned: [1] } }),
    }),
  ).toEqual([]);

  const aim = { gameId: 'x', seat: 0, x: 500, dx: 1, dy: -900, power: 500, shots: 2 };
  expect(CARROM_LAN.isEvent!('carrom:aim', aim)).toBe(true);
  expect(CARROM_LAN.isEvent!('carrom:aim', { ...aim, x: 'here' })).toBe(false);
  expect(CARROM_LAN.isEvent!('carrom:aim', { ...aim, power: {} })).toBe(false);
  expect(CARROM_LAN.isEvent!('carrom:game:removed', { gameId: 'x', reason: {} })).toBe(false);
  table.close();
});
