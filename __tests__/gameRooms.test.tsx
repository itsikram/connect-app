/**
 * Rooms of the other games in the app, against the real server: the ID in the
 * waiting room, joining by ID and password, and an ID that belongs to another
 * game. Chess and carrom have the same parts as Chor Police, Call Break and pool.
 */
import { codeDigits, isWholeCode, shareText, spacedCode } from '../src/lib/gameRoom/roomCode';
import { gameMessagePreview, gameOfMessage } from '../src/lib/gameMessage';
import { GAMES, GAME_IDS, gameOfNotification, gameRoute } from '../src/lib/games';

const path = require('path');
const { phone, act, startServer, connect } = require('./helpers/chessPhone');
const SERVER = path.resolve(__dirname, '../../server');

const PORT = 4960 + Number(process.env.JEST_WORKER_ID || 0);
const person = (letter: string, fullName: string) => ({ _id: letter.repeat(24), fullName, profilePic: '', coverPic: '' });

jest.setTimeout(60000);
let server: any;
let friend: any;

beforeAll(() => {
  (['error', 'log', 'warn', 'debug'] as const).forEach((level) => jest.spyOn(console, level).mockImplementation(() => {}));
  server = startServer(PORT);
  const others = ['sockets/carromSocket', 'sockets/roomSocket'].map((file) => require(path.join(SERVER, file)));
  server.on('connection', (socket: any) => others.forEach((register) => register(server, socket, socket.handshake.query?.profile)));
});
beforeEach(async () => {
  friend = await connect(PORT, 'b'.repeat(24));
});
afterEach(async () => {
  await phone.close();
  friend.close();
});
afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));

const front = () => phone.routes[phone.routes.length - 1];
const type = async (id: string, text: string) => {
  const field = await phone.until(() => phone.all((props: any) => props.testID === id && typeof props.onChangeText === 'function')[0], id);
  await act(async () => field.props.onChangeText(text));
};
const roomOf = async (game: string, gameId: string, password?: string) => {
  if (password) expect((await friend.ask('room:password', { game, gameId, password })).ok).toBe(true);
  return (await friend.ask('room:get', { game, gameId })).room.code as string;
};

test('the host sees the ID, shares it and locks the room', async () => {
  await phone.open(PORT, person('a', 'Ada Host'));
  await phone.press('chess-mode-online');
  await phone.press('chess-start');
  await phone.until(() => phone.get('room-panel'), 'the room ID');
  const { gameId } = front().params;
  const code = codeDigits(phone.all((props: any, n: any) => props.testID === 'room-code' && n.type === 'Text')[0].children.join(''));
  expect(isWholeCode(code)).toBe(true);
  expect(phone.get('chess-share-link')).toBeUndefined();

  const share = jest.spyOn(require('react-native').Share, 'share').mockResolvedValue({ action: 'sharedAction' });
  await type('room-password', 'mango7');
  await phone.press('room-password-set');
  await phone.until(() => phone.text().includes('Password: mango7'), 'the password');
  await phone.press('room-share');
  const { message } = share.mock.calls[0][0] as { message: string };
  expect(message).toBe(`Play Chess with me on Connect. Room ID: ${spacedCode(code)} (ask me for the password)\nhttps://connect-bd.online/chess-game/${gameId}`);
  share.mockRestore();

  expect((await friend.ask('room:enter', { code })).error).toBe('password');
  await phone.press('room-password-remove');
  await phone.until(() => phone.get('room-password'), 'the room without a password');
  expect(await friend.ask('room:enter', { code })).toMatchObject({ ok: true, game: 'chess', gameId });
  await phone.until(() => !phone.get('chess-lobby'), 'the game to start');
});

test('joining by ID and password from the menu, in Bangla digits too', async () => {
  const { gameId } = await friend.ask('chess:create', { opponent: { kind: 'open' }, color: 'w', host: { name: 'Bo Friend' } });
  const code = await roomOf('chess', gameId, 'mango7');
  await phone.open(PORT, person('c', 'Cy Guest'));
  await phone.press('chess-join-room');
  await type('room-entry-code', code.replace(/\d/g, (d) => '০১২৩৪৫৬৭৮৯'[Number(d)]));
  await phone.press('room-entry-join');
  await phone.until(() => phone.get('room-entry-problem'), 'the password asked for');
  await type('room-entry-password', 'mango7');
  await phone.press('room-entry-join');
  await phone.until(() => front().params?.gameId === gameId, 'the game to open');
  await phone.until(() => friend.states[gameId]?.status === 'playing', 'the game to start');
});

test('the link of a locked room asks for the password, and an ID of another game opens that game', async () => {
  const chess = await friend.ask('chess:create', { opponent: { kind: 'open' }, color: 'w', host: { name: 'Bo Friend' } });
  await roomOf('chess', chess.gameId, 'mango7');
  await phone.open(PORT, person('d', 'Di Guest'), { gameId: chess.gameId });
  await phone.until(() => phone.get('chess-room-password'), 'the question for the password');
  await type('room-entry-password', 'nope');
  await phone.press('room-entry-join');
  await phone.until(() => /wrong password/i.test(phone.text()), 'a wrong password refused');
  await type('room-entry-password', 'mango7');
  await phone.press('room-entry-join');
  await phone.until(() => !phone.get('chess-room-password') && friend.states[chess.gameId]?.status === 'playing', 'the game to start');
  await phone.close();

  const carrom = await friend.ask('carrom:create', { opponent: { kind: 'open' }, variant: 'classic', color: 'w', host: { name: 'Bo Friend' } });
  const code = await roomOf('carrom', carrom.gameId);
  await phone.open(PORT, person('e', 'Eve Guest'), { gameId: null, room: code });
  await phone.press('room-entry-join');
  await phone.until(() => front().name === 'CarromGame', 'the carrom screen');
  expect(front().params).toEqual({ gameId: carrom.gameId });
});

test('what is typed, shared and sent', () => {
  expect(codeDigits(' ১২৩৪-5678 99')).toBe('12345678');
  expect(spacedCode('1234567')).toBe('1234 567');
  expect(isWholeCode('1234567')).toBe(false);
  expect(shareText({ name: 'Ludo', code: '12345678', locked: false })).toBe('Play Ludo with me on Connect. Room ID: 1234 5678');
});

test('an invitation in a chat or a notification leads to its game, and nowhere else', () => {
  const { inviteText } = require(path.join(SERVER, 'sockets/rooms/invitation.js'));
  for (const game of GAME_IDS) {
    const text = inviteText('Ludo', `/${GAMES[game].path}/abc_123`);
    expect(gameOfMessage({ messageType: 'game', message: text })).toEqual({ game, gameId: 'abc_123' });
    expect(gameMessagePreview({ message: text })).toBe("🎲 Let's play Ludo!");
    expect(gameOfNotification({ type: `${game}_invite`, gameId: 'abc_123' })).toEqual({ game, gameId: 'abc_123' });
  }
  // Only what the server wrote counts, and only our own games.
  expect(gameOfMessage({ messageType: 'text', message: 'https://connect-bd.online/ludo-game/abc' })).toBeNull();
  expect(gameOfMessage({ messageType: 'game', message: 'https://connect-bd.online/settings/abc' })).toBeNull();
  expect(gameOfNotification({ type: 'ludo_invite', gameId: '../x' })).toBeNull();
  expect(gameOfNotification({ type: 'chat', gameId: 'abc' })).toBeNull();
  expect(gameRoute('ludo', 'g1', true)).toEqual(['Menu', { screen: 'LudoGame', initial: false, params: { gameId: 'g1', acceptInvite: {} } }]);
  expect(gameRoute('pool', 'g1')).toEqual(['Menu', { screen: 'PoolGame', initial: false, params: { gameId: 'g1', acceptInvite: null } }]);
});
