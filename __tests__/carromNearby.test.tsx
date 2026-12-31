/**
 * Carrom on the local network: this phone shows the real screen and hosts, the
 * other joins over real TCP sockets (a stand-in for the native module).
 */
const { createFakeLanNative } = require('./ludo/fakeLanNative');
const { phone, startServer } = require('./helpers/carromPhone');

jest.mock('../src/lib/ludo/lan/native', () => ({
  ...jest.requireActual('../src/lib/ludo/lan/native'),
  lanNative: require('./ludo/fakeLanNative').createFakeLanNative({ only: ['127.0.0.1'] }),
}));
jest.mock('../src/lib/ludo/lan/network', () => ({
  lanAddresses: async () => [{ ip: '192.168.7.23', prefix: 24 }],
  lanNetwork: async () => ({ ips: ['192.168.7.23'], hotspot: false, ssid: null }),
}));

// Loaded after the stand-ins above are in place.
const { carromLan, CARROM_LAN, isNearbyCarrom } = require('../src/lib/carrom/lan');
const { isNearbyChess } = require('../src/lib/chess/lan');
const { getLanSession, otherLanGame } = require('../src/lib/ludo/lan');
const { createLanSession } = require('../src/lib/ludo/lan/session');
const { isLanGameId } = require('../src/lib/ludo/lan/gameHost');

const PORT = 4970 + Number(process.env.JEST_WORKER_ID || 0);
const ME = { _id: 'a'.repeat(24), fullName: 'Ada Player', profilePic: '', coverPic: '' };
const BO = { profileId: 'b'.repeat(24), name: 'Bo Friend' };

jest.setTimeout(90000);
let server: any;
let bo: any;

const otherPhone = () => {
  const session = createLanSession({
    native: createFakeLanNative({ only: ['127.0.0.1'] }),
    addresses: async () => [{ ip: '127.0.0.40', prefix: 24 }],
    game: CARROM_LAN,
  });
  const removed: any[] = [];
  const aims: any[] = [];
  let last: any = null;
  session.on('carrom:state', (state: any) => (last = state));
  session.on('carrom:aim', (aim: any) => aims.push(aim));
  session.on('carrom:game:removed', (payload: any) => removed.push(payload));
  return {
    session,
    removed,
    aims,
    last: () => last,
    ask: (event: string, payload: any = {}) => new Promise<any>((resolve) => session.emit(event, payload, resolve)),
  };
};

beforeAll(() => {
  (['error', 'log', 'warn', 'debug'] as const).forEach((level) => jest.spyOn(console, level).mockImplementation(() => {}));
  server = startServer(PORT);
  phone.load();
}, 300000);
beforeEach(() => {
  bo = otherPhone();
});
afterEach(async () => {
  bo.session.leave();
  carromLan().leave();
  getLanSession().leave();
  await phone.close();
});
afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));

/** This phone hosts through the sheet; the other finds the room, joins and takes the seat. */
const together = async () => {
  await phone.open(PORT, ME);
  await phone.press('carrom-mode-nearby');
  await phone.press('carrom-nearby-tab-host');
  await phone.press('carrom-nearby-variant-points');
  await phone.press('carrom-nearby-host');
  await phone.until(() => phone.get('carrom-lobby'), 'the waiting room');
  expect(phone.text()).toContain('23'); // the room number
  let room: any;
  await phone.until(async () => {
    [room] = (await bo.session.findRooms(BO)).rooms;
    return room;
  }, 'the room on the other phone');
  expect(room).toMatchObject({ hostName: 'Ada Player', open: 1, playerCount: 2 });
  expect(isNearbyCarrom(room.gameId)).toBe(true);
  // Neither of the other games may take it for its own.
  expect(isLanGameId(room.gameId)).toBe(false);
  expect(isNearbyChess(room.gameId)).toBe(false);
  expect((await bo.session.joinRoom(BO, room)).ok).toBe(true);
  await bo.ask('carrom:join', { gameId: room.gameId });
  expect((await bo.ask('carrom:accept', { gameId: room.gameId })).ok).toBe(true);
  await phone.until(() => !phone.get('carrom-lobby'), 'the game to start');
  return room.gameId as string;
};
/** One shot of whoever has the turn. (Who starts is drawn by lot.) */
const shootOnce = async (gameId: string) => {
  const { shots, players, turnSeat } = bo.last();
  if (players[turnSeat].profileId === BO.profileId) {
    const dy = turnSeat === 0 ? -10000 : 10000;
    expect((await bo.ask('carrom:shoot', { gameId, shots, x: 204, dx: 0, dy, power: 80 })).ok).toBe(true);
  } else {
    await phone.aimAt(500, 400);
    await phone.pause(200); // long enough for the aim to be sent
    await phone.shoot(500, 400, 0.12);
  }
  await phone.until(() => bo.last().shots === shots + 1, 'the shot on both phones');
  return players[turnSeat].profileId as string;
};

test('a game without the internet: both see the aim and the shots, a rematch, and an end both phones understand', async () => {
  const gameId = await together();
  expect(bo.last()).toMatchObject({ variant: 'points', status: 'playing' });
  const shooters = [await shootOnce(gameId), await shootOnce(gameId)];
  expect(new Set(shooters).size).toBe(2);
  // This phone's aim went to the other one.
  expect(bo.aims.some((aim: any) => aim.gameId === gameId && aim.power > 0)).toBe(true);
  // And theirs comes here.
  if (bo.last().players[bo.last().turnSeat].profileId !== BO.profileId) await shootOnce(gameId);
  const { turnSeat } = bo.last();
  await phone.until(() => phone.text().includes('Aiming'), 'their turn here');
  await bo.ask('carrom:aim', { gameId, x: 500, dx: 0, dy: turnSeat === 0 ? -10000 : 10000, power: 500 });
  await phone.until(() => phone.get('carrom-aim'), 'their aim here');
  expect(phone.get('carrom-ghost')).toBeUndefined();

  expect((await bo.ask('carrom:resign', { gameId })).ok).toBe(true);
  await phone.until(() => phone.get('carrom-result'), 'the result');
  expect(phone.text()).toContain('You win!');
  await bo.ask('carrom:rematch', { gameId });
  await phone.press('carrom-rematch');
  await phone.until(() => bo.last()?.round === 2 && bo.last()?.status === 'playing', 'the second game');
  await shootOnce(gameId);
  await shootOnce(gameId);

  // The host ends it from the menu: the other phone wins and keeps the result.
  await phone.press('carrom-back');
  await phone.press('carrom-nearby-end');
  await phone.press('carrom-end-nearby-yes');
  await phone.until(() => bo.removed.length > 0, 'the goodbye');
  const { status, result, players } = bo.last();
  expect(status).toBe('ended');
  expect(players[result.winner].profileId).toBe(BO.profileId);
  await phone.until(() => !phone.get('carrom-nearby-game'), 'an empty menu');
  expect(carromLan().getStatus().role).toBe('none');
});

test('the other phone leaves: this one wins, keeps the result, and has nobody to play again', async () => {
  const gameId = await together();
  await shootOnce(gameId);
  await shootOnce(gameId);
  bo.session.emit('carrom:leave', { gameId });
  await phone.until(() => phone.get('carrom-result'), 'the result');
  expect(phone.text()).toContain('You win!');
  await phone.press('carrom-look');
  await phone.press('carrom-tool-new');
  await phone.until(() => phone.get('carrom-your-games'), 'the menu');
  expect(phone.get('carrom-nearby-game')).toBeUndefined();
  expect(carromLan().getStatus().role).toBe('none');
});

test('one nearby game per phone: hosting carrom ends the Ludo match, and says so first', async () => {
  await getLanSession().hostGame({ profileId: ME._id, name: 'Ada' }, { playerCount: 2, seats: [] });
  expect(getLanSession().getStatus().role).toBe('host');
  expect(otherLanGame(carromLan())).toBe(getLanSession());
  await phone.open(PORT, ME);
  await phone.press('carrom-mode-nearby');
  expect(phone.get('carrom-nearby-other')).toBeTruthy();
  await phone.press('carrom-nearby-tab-host');
  await phone.press('carrom-nearby-host');
  await phone.until(() => phone.get('carrom-lobby'), 'the waiting room');
  expect(getLanSession().getStatus().role).toBe('none');
  // Nobody comes: the computer plays instead.
  await phone.press('carrom-play-computer');
  await phone.until(() => !phone.get('carrom-lobby'), 'the game to start');
  await phone.choose('carrom-tool-resign');
  await phone.press('carrom-delete');
  await phone.until(() => phone.get('carrom-your-games'), 'the menu');
  expect(carromLan().getStatus().role).toBe('none');
});
