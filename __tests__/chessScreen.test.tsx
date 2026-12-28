/**
 * The real chess screen against the real game server (../server), both in this
 * process: the computer, another person, and two people on one phone.
 */
const { phone, startServer, connect } = require('./helpers/chessPhone');

const PORT = 4930 + Number(process.env.JEST_WORKER_ID || 0);
const ME = { _id: 'a'.repeat(24), fullName: 'Ada Player', profilePic: '', coverPic: '' };
const FRIEND = 'b'.repeat(24);
// Somebody who has not asked the server for anything yet (it limits how often one person may).
const GUEST = { ...ME, _id: 'd'.repeat(24), fullName: 'Gia Player' };

jest.setTimeout(60000);

let server: any;
let friend: any;
let refuseNextAccept = false;

beforeAll(() => {
  (['error', 'log', 'warn', 'debug'] as const).forEach((level) => jest.spyOn(console, level).mockImplementation(() => {}));
  server = startServer(PORT);
  server.on('connection', (socket: any) =>
    socket.use(([event, , answer]: any[], next: () => void) => {
      if (event !== 'chess:accept' || !refuseNextAccept) return next();
      refuseNextAccept = false;
      return answer({ ok: false, error: 'server', message: 'Try that again.' });
    }),
  );
});
beforeEach(async () => {
  friend = await connect(PORT, FRIEND);
});
afterEach(async () => {
  await phone.close();
  friend.close();
});
afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));

const front = () => phone.routes[phone.routes.length - 1];
const start = async (mode: string, before?: () => Promise<void>) => {
  await phone.press(`chess-mode-${mode}`);
  await before?.();
  await phone.press('chess-start');
  await phone.until(() => front().params?.gameId, 'a game to open');
  return front().params.gameId as string;
};

test('against the computer: it answers, a move is taken back, the game is saved, found again and deleted', async () => {
  await phone.open(PORT, ME);
  const gameId = await start('computer', async () => {
    await phone.press('chess-level-easy');
    await phone.press('chess-color-w');
  });
  await phone.play('e2', 'e4');
  expect(phone.label('e4')).toBe('e4, white pawn');
  await phone.until(() => phone.get('chess-move-2'), "the computer's answer");

  await phone.press('chess-tool-undo');
  await phone.until(() => !phone.get('chess-move-1') && phone.label('e2') === 'e2, white pawn', 'both moves taken back');

  await phone.play('d2', 'd4');
  await phone.until(() => phone.get('chess-move-2'), 'a second answer');
  // Looking back at the start, and returning to now.
  await phone.press('chess-move-1');
  expect(phone.label('d4')).toBe('d4, white pawn');
  await phone.press('chess-now');

  await phone.press('chess-pause');
  await phone.until(() => phone.get('chess-paused'), 'a paused game');
  await phone.press('chess-save-exit');
  await phone.until(() => phone.get(`chess-game-${gameId}`), 'the game among Your games');
  expect(phone.text()).toContain('Computer · Easy');

  await phone.press(`chess-game-${gameId}`);
  await phone.press('chess-resume');
  await phone.until(() => !phone.get('chess-paused'), 'the game going on');
  await phone.press('chess-back');
  await phone.press(`chess-remove-${gameId}`);
  await phone.press('chess-remove-yes');
  await phone.until(() => !phone.get(`chess-game-${gameId}`), 'an empty list');
});

test('without internet: a game against the computer starts, is played, saved, and is still there after a restart', async () => {
  await phone.open(null, ME);
  await phone.press('chess-mode-online');
  expect(phone.text()).toContain('This needs the internet');
  expect(phone.all((props: any) => props.testID === 'chess-start' && typeof props.onPress === 'function')[0].props.disabled).toBe(true);
  const gameId = await start('computer', async () => {
    await phone.press('chess-level-easy');
    await phone.press('chess-color-w');
  });
  expect(gameId).toMatch(/^devc-/);
  await phone.play('e2', 'e4');
  await phone.until(() => phone.get('chess-move-2'), "the computer's answer");
  expect(phone.text()).not.toContain('Reconnecting');
  await phone.press('chess-back');
  await phone.until(() => phone.get(`chess-game-${gameId}`), 'the game among Your games');
  expect(phone.mock.socket.sent.filter((event: string) => /create|move/.test(event))).toEqual([]);

  // The app is closed and opened again: only what was written is left.
  await phone.deviceGames.flush();
  await phone.close();
  const { createDeviceGames } = require('../src/lib/deviceGame/host');
  const { CHESS_DEVICE } = require('../src/lib/chess/device');
  const again = createDeviceGames({ spec: CHESS_DEVICE, storage: require('@react-native-async-storage/async-storage') });
  await again.open(ME._id);
  expect((await again.list()).map((game: any) => [game.gameId, game.ply, game.mode])).toEqual([[gameId, 2, 'computer']]);
  const joined: any = await new Promise((done) => again.emit('chess:join', { gameId }, done));
  expect(joined).toMatchObject({ ok: true, seat: 0, state: { ply: 2, status: 'playing' } });

  await phone.open(null, ME);
  await phone.press(`chess-remove-${gameId}`);
  await phone.press('chess-remove-yes');
  await phone.until(() => !phone.get(`chess-game-${gameId}`), 'an empty list');
});

test('two people on one phone: checkmate, the result, sharing it and playing again', async () => {
  await phone.open(PORT, ME);
  await start('local', async () => {
    await phone.press('chess-color-w');
  });
  await phone.play('f2', 'f3');
  await phone.play('e7', 'e5');
  await phone.play('g2', 'g4');
  await phone.play('d8', 'h4');
  await phone.until(() => phone.get('chess-result'), 'the result');
  expect(phone.text()).toContain('Player 2 wins!');
  await phone.press('chess-share-win');
  expect(phone.left).toEqual(['Home', { screen: 'HomeMain', params: { composerCaption: 'Player 2 just won a chess game on Connect!' } }]);

  await phone.press('chess-tool-result');
  await phone.press('chess-rematch');
  await phone.until(() => !phone.get('chess-result') && !phone.get('chess-move-1'), 'a new game');
  expect(phone.text()).toContain('Game 2');
});

test('online: invite a connect, they join, a draw offer each way, and the computer steps in when they leave', async () => {
  phone.mock.people = [{ _id: FRIEND, fullName: 'Bo Friend' }];
  await phone.open(PORT, ME);
  const invited = new Promise<any>((resolve) => friend.once('chess:invite', resolve));
  const gameId = await start('online', async () => {
    await phone.press('chess-color-w');
    await phone.press(`chess-person-${FRIEND}`);
  });
  expect(await invited).toMatchObject({ gameId, from: ME._id });
  await phone.until(() => phone.get('chess-lobby'), 'the waiting room');
  // The link is a page of the website, not of the server.
  const share = jest.spyOn(require('react-native').Share, 'share').mockResolvedValue({ action: 'sharedAction' });
  await phone.press('chess-share-link');
  expect(share).toHaveBeenCalledWith(expect.objectContaining({ url: `https://connect-bd.online/chess-game/${gameId}` }));
  share.mockRestore();

  await friend.ask('chess:join', { gameId });
  expect((await friend.ask('chess:accept', { gameId, connect: { name: 'Bo Friend' } })).ok).toBe(true);
  await phone.play('e2', 'e4');
  await phone.until(() => friend.states[gameId]?.ply === 1, 'the move on the other phone');
  expect((await friend.ask('chess:move', { gameId, ply: 1, from: 'e7', to: 'e5' })).ok).toBe(true);
  await phone.until(() => phone.label('e5') === 'e5, black pawn', 'their move here');

  await phone.press('chess-tool-draw');
  await phone.until(() => phone.get('chess-asked'), 'the offer waiting');
  await friend.ask('chess:answer', { gameId, what: 'draw', yes: false });
  await phone.until(() => phone.text().includes('They want to play on.'), 'their answer');

  await friend.ask('chess:draw', { gameId });
  await phone.press('chess-offer-no');
  await phone.until(() => !friend.states[gameId]?.drawOffer, 'our answer there');

  friend.emit('chess:board:closed', { gameId });
  await phone.until(() => phone.get('chess-peer-away'), 'the away banner', 25000);
  await phone.press('chess-use-computer');
  await phone.play('g1', 'f3');
  await phone.until(() => phone.get('chess-move-4'), 'the computer in their place', 15000);
});

test('an invitation: shown on the menu, accepted, and lost by giving up', async () => {
  await phone.open(PORT, ME);
  const created = await friend.ask('chess:create', { opponent: { kind: 'invite', profileId: ME._id }, color: 'w', host: { name: 'Bo Friend' } });
  await phone.until(() => phone.get(`chess-invite-${created.gameId}`), 'the invitation');
  await phone.press('chess-invite-accept');
  await phone.until(() => friend.states[created.gameId]?.status === 'playing', 'a running game');
  expect(phone.mock.posts).toContainEqual({ url: '/notification/resolve-chess-invite', body: { gameId: created.gameId, inviterId: FRIEND } });
  // Black sits at the bottom for the one who plays it: the whole board is turned around.
  const turnOf = (square: string) => {
    for (let view = phone.get(`chess-square-${square}`); view; view = view.parent) {
      const { transform } = Object.assign({}, ...[view.props.style].flat(Infinity));
      const rotate = Array.isArray(transform) && transform.find((step: any) => typeof step.rotate === 'string');
      if (rotate) return rotate.rotate;
    }
    return 'not turned';
  };
  expect(turnOf('h8')).toBe('180deg');
  await friend.ask('chess:move', { gameId: created.gameId, ply: 0, from: 'e2', to: 'e4' });
  await phone.play('e7', 'e5');

  await phone.press('chess-tool-resign');
  await phone.press('chess-ask-yes');
  await phone.until(() => phone.get('chess-result'), 'the result');
  expect(phone.text()).toContain('You lost');
  await friend.ask('chess:rematch', { gameId: created.gameId });
  await phone.until(() => phone.text().includes('Accept rematch'), 'their wish for a rematch');
  await phone.press('chess-rematch');
  await phone.until(() => phone.text().includes('Game 2'), 'the second game');
});

test('a free seat: the question goes when somebody else takes it, and comes back when taking it fails', async () => {
  const open = await friend.ask('chess:create', { opponent: { kind: 'open' }, color: 'w', host: { name: 'Bo Friend' } });
  await phone.open(PORT, ME, { gameId: open.gameId });
  await phone.until(() => phone.get('chess-join-yes'), 'the question');
  const third = await connect(PORT, 'c'.repeat(24));
  expect((await third.ask('chess:accept', { gameId: open.gameId, connect: { name: 'Cat' } })).ok).toBe(true);
  await phone.until(() => !phone.get('chess-join-yes'), 'the question to go');
  third.close();
  await phone.close();

  const invited = await friend.ask('chess:create', { opponent: { kind: 'invite', profileId: ME._id }, color: 'w', host: { name: 'Bo Friend' } });
  refuseNextAccept = true;
  await phone.open(PORT, ME, { gameId: invited.gameId, acceptInvite: true });
  await phone.until(() => phone.get('chess-join-yes'), 'the question');
  await phone.press('chess-join-yes');
  await phone.until(() => friend.states[invited.gameId]?.status === 'playing', 'a running game');
});

test('invited from the assistant, a live invitation during a game, and a game that is gone', async () => {
  phone.mock.pendingInvite = { id: FRIEND, name: 'Bo' };
  await phone.open(PORT, GUEST);
  await phone.until(() => front().params?.gameId, 'the game started for the assistant');
  const mine = front().params.gameId;
  await phone.until(() => phone.get('chess-lobby'), 'the waiting room');
  expect((await friend.ask('chess:invites:get')).ok).not.toBe(false);

  const theirs = await friend.ask('chess:create', { opponent: { kind: 'invite', profileId: GUEST._id }, color: 'b', host: { name: 'Bo Friend' } });
  await phone.until(() => phone.get('chess-live-invite'), 'the invitation over the game');
  await phone.press('chess-live-accept');
  await phone.until(() => front().params.gameId === theirs.gameId, 'their game instead');
  await phone.until(() => friend.states[theirs.gameId]?.status === 'playing', 'a running game');
  expect(mine).not.toBe(theirs.gameId);

  await phone.close();
  await phone.open(PORT, GUEST, { gameId: 'no-such-game' });
  await phone.until(() => phone.get('chess-gone'), 'the message');
  await phone.press('chess-to-menu');
  await phone.until(() => phone.get('chess-your-games'), 'the menu');
});

test('a list of games the server refuses for a moment is asked for again', async () => {
  let refused = 0;
  phone.mock.refuse = (event: string) => {
    if (event !== 'chess:games:get' || refused >= 2) return null;
    refused += 1;
    return { ok: false, error: 'too_fast', games: [] };
  };
  try {
    await phone.open(PORT, { ...ME, _id: 'e'.repeat(24) });
    await phone.until(() => phone.text().includes('Games you start are saved here'), 'the list of games', 15000);
    expect(refused).toBe(2);
  } finally {
    phone.mock.refuse = null;
  }
});
