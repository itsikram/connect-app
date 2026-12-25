/**
 * Chess on the local network: this phone shows the real screen and hosts, the
 * other joins over real TCP sockets (a stand-in for the native module).
 */
const { createFakeLanNative } = require('./ludo/fakeLanNative');
const { phone, startServer } = require('./helpers/chessPhone');

jest.mock('../src/lib/ludo/lan/native', () => ({
  ...jest.requireActual('../src/lib/ludo/lan/native'),
  lanNative: require('./ludo/fakeLanNative').createFakeLanNative({ only: ['127.0.0.1'] }),
}));
jest.mock('../src/lib/ludo/lan/network', () => ({
  lanAddresses: async () => [{ ip: '192.168.7.23', prefix: 24 }],
  lanNetwork: async () => ({ ips: ['192.168.7.23'], hotspot: false, ssid: null }),
}));

// Loaded after the stand-ins above are in place.
const { chessLan, CHESS_LAN, isNearbyChess } = require('../src/lib/chess/lan');
const { getLanSession, otherLanGame } = require('../src/lib/ludo/lan');
const { createLanSession } = require('../src/lib/ludo/lan/session');
const { isLanGameId } = require('../src/lib/ludo/lan/gameHost');

const PORT = 4940 + Number(process.env.JEST_WORKER_ID || 0);
const ME = { _id: 'a'.repeat(24), fullName: 'Ada Player', profilePic: '', coverPic: '' };
const BO = { profileId: 'b'.repeat(24), name: 'Bo Friend' };

jest.setTimeout(60000);
let server: any;
let bo: any;

const otherPhone = () => {
  const session = createLanSession({
    native: createFakeLanNative({ only: ['127.0.0.1'] }),
    addresses: async () => [{ ip: '127.0.0.40', prefix: 24 }],
    game: CHESS_LAN,
  });
  const removed: any[] = [];
  let last: any = null;
  session.on('chess:state', (state: any) => (last = state));
  session.on('chess:game:removed', (payload: any) => removed.push(payload));
  return {
    session,
    removed,
    last: () => last,
    ask: (event: string, payload: any = {}) => new Promise<any>((resolve) => session.emit(event, payload, resolve)),
  };
};

beforeAll(() => {
  (['error', 'log', 'warn', 'debug'] as const).forEach((level) => jest.spyOn(console, level).mockImplementation(() => {}));
  server = startServer(PORT);
});
beforeEach(() => {
  bo = otherPhone();
});
afterEach(async () => {
  bo.session.leave();
  chessLan().leave();
  getLanSession().leave();
  await phone.close();
});
afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));

/** This phone hosts through the sheet; the other finds the room, joins and takes the seat. */
const together = async () => {
  await phone.open(PORT, ME);
  await phone.press('chess-mode-nearby');
  await phone.press('chess-nearby-tab-host');
  await phone.press('chess-nearby-color-w');
  await phone.press('chess-nearby-host');
  await phone.until(() => phone.get('chess-lobby'), 'the waiting room');
  expect(phone.text()).toContain('23'); // the room number
  let room: any;
  await phone.until(async () => {
    [room] = (await bo.session.findRooms(BO)).rooms;
    return room;
  }, 'the room on the other phone');
  expect(room).toMatchObject({ hostName: 'Ada Player', open: 1, playerCount: 2 });
  expect(isNearbyChess(room.gameId)).toBe(true);
  expect(isLanGameId(room.gameId)).toBe(false); // Ludo must not take it for its own
  expect((await bo.session.joinRoom(BO, room)).ok).toBe(true);
  await bo.ask('chess:join', { gameId: room.gameId });
  expect((await bo.ask('chess:accept', { gameId: room.gameId })).ok).toBe(true);
  await phone.until(() => !phone.get('chess-lobby'), 'the game to start');
  return room.gameId as string;
};
const boPlays = async (gameId: string, from: string, to: string) => {
  await phone.until(() => bo.last()?.turn === 'b', "the other phone's turn");
  expect((await bo.ask('chess:move', { gameId, ply: bo.last().ply, from, to })).ok).toBe(true);
};

test('a whole game without the internet, a rematch, and an end that both phones understand', async () => {
  const gameId = await together();
  await phone.play('f2', 'f3');
  await boPlays(gameId, 'e7', 'e5');
  await phone.play('g2', 'g4');
  await boPlays(gameId, 'd8', 'h4');
  await phone.until(() => phone.get('chess-result'), 'the result');
  expect(phone.text()).toContain('You lost');
  expect(bo.last().result).toMatchObject({ winner: 'b', reason: 'checkmate' });

  await bo.ask('chess:rematch', { gameId });
  await phone.press('chess-rematch');
  await phone.until(() => bo.last()?.round === 2 && bo.last()?.status === 'playing', 'the second game');
  // The colours change over: the other phone begins.
  await phone.until(() => bo.last().turn === 'w', 'their move');
  await bo.ask('chess:move', { gameId, ply: 0, from: 'e2', to: 'e4' });
  await phone.play('e7', 'e5');

  // The host ends it from the menu: the other phone wins and keeps the result.
  await phone.press('chess-back');
  await phone.press('chess-nearby-end');
  await phone.press('chess-end-nearby-yes');
  await phone.until(() => bo.removed.length > 0, 'the goodbye');
  expect(bo.last()).toMatchObject({ status: 'ended', result: { winner: 'w' } });
  await phone.until(() => !phone.get('chess-nearby-game'), 'an empty menu');
  expect(chessLan().getStatus().role).toBe('none');
});

test('the other phone leaves: this one wins, keeps the result, and has nobody to play again', async () => {
  const gameId = await together();
  await phone.play('e2', 'e4');
  await boPlays(gameId, 'e7', 'e5');
  await phone.play('g1', 'f3');
  bo.session.emit('chess:leave', { gameId });
  await phone.until(() => phone.get('chess-result'), 'the result');
  expect(phone.text()).toContain('You win!');
  await phone.press('chess-look');
  await phone.press('chess-tool-new');
  await phone.until(() => phone.get('chess-your-games'), 'the menu');
  expect(phone.get('chess-nearby-game')).toBeUndefined();
  expect(chessLan().getStatus().role).toBe('none');
});

test('one nearby game per phone: hosting chess ends the Ludo match, and says so first', async () => {
  await getLanSession().hostGame({ profileId: ME._id, name: 'Ada' }, { playerCount: 2, seats: [] });
  expect(getLanSession().getStatus().role).toBe('host');
  expect(otherLanGame(chessLan())).toBe(getLanSession());
  await phone.open(PORT, ME);
  await phone.press('chess-mode-nearby');
  expect(phone.get('chess-nearby-other')).toBeTruthy();
  await phone.press('chess-nearby-tab-host');
  await phone.press('chess-nearby-host');
  await phone.until(() => phone.get('chess-lobby'), 'the waiting room');
  expect(getLanSession().getStatus().role).toBe('none');
  // Nobody comes: the computer plays instead.
  await phone.press('chess-play-computer');
  await phone.until(() => !phone.get('chess-lobby'), 'the game to start');
  await phone.press('chess-tool-resign');
  await phone.press('chess-delete');
  await phone.until(() => phone.get('chess-your-games'), 'the menu');
  expect(chessLan().getStatus().role).toBe('none');
});
