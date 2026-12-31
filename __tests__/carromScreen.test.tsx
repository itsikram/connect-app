/**
 * The real carrom screen against the real game server (../server), both in this
 * process: aiming, the computer, another person, and two people on one phone.
 */
const { phone, startServer, connect, act } = require('./helpers/carromPhone');

const PORT = 4960 + Number(process.env.JEST_WORKER_ID || 0);
const ME = { _id: 'a'.repeat(24), fullName: 'Ada Player', profilePic: '', coverPic: '' };
const FRIEND = 'b'.repeat(24);

jest.setTimeout(90000);

let server: any;
let friend: any;

beforeAll(() => {
  (['error', 'log', 'warn', 'debug'] as const).forEach((level) => jest.spyOn(console, level).mockImplementation(() => {}));
  server = startServer(PORT);
  phone.load();
}, 300000);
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
  await phone.press(`carrom-mode-${mode}`);
  await before?.();
  await phone.press('carrom-start');
  await phone.until(() => front().params?.gameId, 'a game to open');
  return front().params.gameId as string;
};
const shotsOf = (gameId: string) => phone.state(gameId)?.shots;
const lastShot = (gameId: string) => phone.state(gameId).lastAction;
const isWhole = ({ x, dx, dy, power }: any) => [x, dx, dy, power].every(Number.isInteger);
/** The friend's phone starts a game with this one and plays white. */
const invited = async (variant = 'classic') => {
  await phone.open(PORT, ME);
  const created = await friend.ask('carrom:create', {
    opponent: { kind: 'invite', profileId: ME._id },
    color: 'w',
    variant,
    host: { name: 'Bo Friend' },
  });
  await phone.until(() => phone.get(`carrom-invite-${created.gameId}`), 'the invitation');
  await phone.press('carrom-invite-accept');
  await phone.until(() => friend.states[created.gameId]?.status === 'playing', 'a running game');
  return created.gameId as string;
};

test('against the computer: touch to aim, slide to shoot, the computer answers, the game is saved, found again and deleted', async () => {
  await phone.open(PORT, ME);
  const gameId = await start('computer', async () => {
    await phone.press('carrom-variant-classic');
    await phone.press('carrom-level-easy');
    await phone.press('carrom-color-w');
  });
  expect(phone.options.gestureEnabled).toBe(false); // the swipe back must not take an aim away
  await phone.until(() => phone.get('carrom-hint'), 'how to shoot, the first time');
  // Also on a phone in Arabic or Urdu: the pieces are placed from the left.
  expect(Object.assign({}, ...[phone.get('carrom-board').props.style].flat()).direction).toBe('ltr');

  // Straight ahead until the board is touched, and a direction has no power yet.
  await phone.myTurn();
  expect(phone.get('carrom-ghost')).toBeTruthy();
  expect(phone.get('carrom-power')).toBeUndefined();
  await phone.shoot(440, 422, 0.5);
  await phone.until(() => shotsOf(gameId) >= 1, 'the shot at the server');
  const { shot, seat } = phone.state(gameId).shots === 1 ? lastShot(gameId) : { shot: null, seat: 0 };
  expect(seat).toBe(0);
  expect(isWhole(shot)).toBe(true);
  expect(shot.x).toBe(500);
  expect(shot.dy).toBeLessThan(0);
  expect(shot.dx).toBeLessThan(0);
  expect(shot.dx / shot.dy).toBeCloseTo(60 / 420, 2);
  expect(shot.power).toBe(500);
  expect(phone.get('carrom-hint')).toBeUndefined();
  expect(phone.mock.heard.map(([name]: any) => name)).toContain('strike');

  // The computer's level stands beside this, so its colour is left to the tray.
  expect(phone.text()).toMatch(/\d left/);
  expect(phone.text()).not.toMatch(/Black · \d left/);
  await phone.until(() => shotsOf(gameId) >= 2, "the computer's answer", 30000);
  expect(isWhole(lastShot(gameId).shot)).toBe(true);

  await phone.press('carrom-pause');
  await phone.until(() => phone.get('carrom-paused'), 'a paused game');
  await phone.press('carrom-save-exit');
  await phone.until(() => phone.get(`carrom-game-${gameId}`), 'the game among Your games');
  expect(phone.text()).toContain('Computer · Easy');
  expect(phone.text()).toContain('Classic · ');

  await phone.press(`carrom-game-${gameId}`);
  await phone.press('carrom-resume');
  await phone.until(() => !phone.get('carrom-paused'), 'the game going on');
  await phone.choose('carrom-tool-restart');
  await phone.press('carrom-ask-yes');
  await phone.until(() => shotsOf(gameId) === 0, 'a fresh board');
  await phone.press('carrom-back');
  await phone.press(`carrom-remove-${gameId}`);
  await phone.press('carrom-remove-yes');
  await phone.until(() => !phone.get(`carrom-game-${gameId}`), 'an empty list');
});

test('without internet: the computer answers a shot, and the game is kept on this phone', async () => {
  await phone.open(null, ME);
  const gameId = await start('computer', async () => {
    await phone.press('carrom-level-easy');
    await phone.press('carrom-color-w');
  });
  expect(gameId).toMatch(/^devm-/);
  await phone.shoot(500, 400, 0.48);
  await phone.until(() => shotsOf(gameId) >= 1, 'the shot');
  await phone.until(() => shotsOf(gameId) >= 2, "the computer's answer", 30000);
  expect(phone.text()).not.toContain('Reconnecting');
  await phone.press('carrom-back');
  await phone.press(`carrom-remove-${gameId}`);
  await phone.press('carrom-remove-yes');
  await phone.until(() => !phone.get(`carrom-game-${gameId}`), 'an empty list');
  expect(phone.mock.socket.sent.filter((event: string) => /create|shoot|leave/.test(event))).toEqual([]);
});

test('the new controls: the aim stays, turns finely and follows the striker, and sliding back is no shot', async () => {
  await phone.open(PORT, ME);
  const gameId = await start('local', () => phone.press('carrom-color-w'));
  await phone.myTurn();
  const before = Array.from({ length: 19 }, (_, id) => phone.get(`carrom-piece-${id}`).props);
  const at = (id: string) => Object.assign({}, ...[phone.get(id).props.style].flat());
  const ghost = () => at('carrom-ghost').left;
  const knobAt = () => at('carrom-knob').transform[0].translateX;
  expect(phone.get('carrom-lens')).toBeUndefined();

  // The aim stays when the finger is gone; the lens too, for a moment.
  await phone.aimAt(420, 380);
  const first = ghost();
  expect(phone.get('carrom-lens')).toBeTruthy();
  expect(shotsOf(gameId)).toBe(0);
  await phone.pause(1700);
  expect(phone.get('carrom-lens')).toBeUndefined();
  expect(ghost()).toBe(first);

  // One tap to the right, and back.
  await phone.press('carrom-turn-right');
  const moved = ghost() - first;
  expect(moved).toBeGreaterThan(0);
  expect(moved).toBeLessThan(phone.boardWidth() * 0.003);
  await phone.press('carrom-turn-left');
  expect(ghost()).toBeCloseTo(first, 1);

  // A finger beside the striker does not make it jump, and one step is small.
  const place = knobAt();
  const slide = phone.finger('carrom-slider', { x: 40, y: 20 });
  await slide.down();
  expect(knobAt()).toBe(place);
  await slide.to(50, 20);
  expect(knobAt()).toBeCloseTo(place + 10, 0);
  await slide.up();
  const put = knobAt();
  await phone.press('carrom-move-left');
  expect(put - knobAt()).toBeCloseTo((4 * phone.boardWidth()) / 1000, 1);
  // It still aims at the same piece from there.
  expect(ghost()).toBeCloseTo(first, 0);

  // The bar: a tap is nothing, and sliding back calls the shot off.
  const hand = await phone.bar();
  await hand.down();
  await hand.up();
  await hand.down();
  expect(hand.keeps()).toBe(true);
  await hand.power(0.6);
  expect(phone.text()).toContain('60%');
  expect(phone.get('carrom-power')).toBeTruthy();
  await hand.power(0.02);
  expect(phone.text()).toContain('Let go to cancel');
  await hand.up();
  await phone.pause(100);
  // So quickly back that only the finger's leaving tells it.
  await hand.down();
  await hand.power(0.6);
  await hand.upAt(0.02);
  await phone.pause(100);
  expect(shotsOf(gameId)).toBe(0);
  expect(phone.text()).toContain('Slide to shoot');
  expect(ghost()).toBeCloseTo(first, 0);
  Array.from({ length: 19 }, (_, id) => expect(phone.get(`carrom-piece-${id}`).props).toBe(before[id]));
  // Every tenth of the power is felt: six up, and down again.
  expect(require('expo-haptics').selectionAsync.mock.calls.length).toBeGreaterThanOrEqual(2);

  // With a screen reader: more power, and shoot.
  const bar = () => phone.get('carrom-shot-bar').props;
  const act2 = (actionName: string) => act(async () => bar().onAccessibilityAction({ nativeEvent: { actionName } }));
  await act2('increment');
  expect(bar().accessibilityValue.now).toBe(10);
  await act2('activate');
  await phone.until(() => shotsOf(gameId) === 1, 'the shot');
  expect(lastShot(gameId).shot.power).toBe(100);
});

test('a shot the game refuses leaves the aim where it was', async () => {
  await phone.open(PORT, ME);
  const gameId = await start('online', () => phone.press('carrom-color-w'));
  await friend.ask('carrom:join', { gameId });
  expect((await friend.ask('carrom:accept', { gameId })).ok).toBe(true);
  await phone.aimAt(420, 380);
  const left = () => Object.assign({}, ...[phone.get('carrom-ghost')?.props.style].flat()).left;
  const first = left();
  phone.mock.refuse = (event: string) => (event === 'carrom:shoot' ? { ok: false, error: 'too_fast', message: 'Wait a moment and try again.' } : null);
  try {
    const hand = await phone.bar();
    await hand.down();
    await hand.power(0.5);
    await hand.up();
    await phone.until(() => phone.text().includes('Wait a moment'), 'the reason');
    await phone.myTurn();
    await phone.until(() => left() !== undefined, 'the aim');
    expect(left()).toBeCloseTo(first, 1);
    expect(shotsOf(gameId)).toBe(0);
  } finally {
    phone.mock.refuse = null;
  }
});

test('pulling back, switched on in the menu: too short a pull is no shot, the drag is kept, and the pieces are not drawn again', async () => {
  await phone.open(PORT, ME);
  const gameId = await start('local', () => phone.press('carrom-color-w'));
  await phone.myTurn();
  await phone.choose('carrom-pull-switch');
  expect(phone.get('carrom-pull-switch').props.accessibilityState.checked).toBe(true);
  await phone.press('carrom-menu-close');
  expect(phone.get('carrom-aim')).toBeUndefined();
  expect(phone.get('carrom-shot-bar')).toBeUndefined();
  const width = phone.boardWidth();
  const before = Array.from({ length: 19 }, (_, id) => phone.get(`carrom-piece-${id}`).props);

  const hand = phone.finger('carrom-touch', { x: 200, y: 200 });
  expect(hand.wants()).toBe(true);
  await hand.down();
  expect(hand.keeps()).toBe(true);
  await hand.to(200, 200 + width * 0.02); // less than 6% of a full pull
  expect(phone.get('carrom-aim')).toBeUndefined();
  await hand.to(200, 200 + width * 0.3);
  expect(phone.get('carrom-aim')).toBeTruthy();
  expect(phone.get('carrom-ghost')).toBeTruthy();
  expect(phone.text()).toContain(String(Math.round((0.3 / 0.42) * 100)));
  await hand.to(200 + width * 0.1, 200 + width * 0.25);
  await hand.to(200, 200 + width * 0.01); // back to where it began
  await hand.up();
  expect(phone.get('carrom-aim')).toBeUndefined();
  await phone.pause(100);
  expect(shotsOf(gameId)).toBe(0);
  Array.from({ length: 19 }, (_, id) => expect(phone.get(`carrom-piece-${id}`).props).toBe(before[id]));

  // A pull down and a little to the right: up, and to the left.
  await phone.pull(width * 0.03, width * 0.21);
  await phone.until(() => shotsOf(gameId) === 1, 'the shot at the server');
  const { shot } = lastShot(gameId);
  expect(shot.dx / shot.dy).toBeCloseTo(3 / 21, 2);
  expect(shot.dy).toBeLessThan(0);
  expect(shot.power).toBe(Math.round((Math.hypot(0.03, 0.21) / 0.42) * 1000));
  // It is remembered on this phone.
  await phone.close();
  await phone.open(PORT, ME, { gameId });
  await phone.until(() => phone.text().includes('Pull back on the board'), 'the old way again');
  await phone.choose('carrom-pull-switch');
});

test('two people on one phone: the board turns, the slider follows, giving up, the result, sharing and playing again', async () => {
  await phone.open(PORT, ME);
  const gameId = await start('local', async () => {
    await phone.press('carrom-variant-points');
    await phone.press('carrom-color-w');
  });
  await phone.myTurn();
  const knobAt = () => Object.assign({}, ...[phone.get('carrom-knob').props.style].flat()).transform[0].translateX;
  const slider = () => phone.get('carrom-slider').props;
  const step = (actionName: string) => act(async () => slider().onAccessibilityAction({ nativeEvent: { actionName } }));
  const middle = knobAt();
  await step('decrement');
  expect(knobAt()).toBeLessThan(middle);

  // To the left end of the line, however far the finger goes.
  const hand = phone.finger('carrom-slider', { x: 200, y: 20 });
  expect(hand.wants()).toBe(true);
  await hand.down();
  expect(hand.keeps()).toBe(true);
  await hand.to(-500, 20);
  await hand.up();
  expect(slider().accessibilityValue.now).toBe(0);
  const queen = phone.placeOf(0);
  await phone.shoot(204, 400, 0.12); // soft: nothing is touched
  await phone.until(() => shotsOf(gameId) === 1, 'the first shot');
  expect(lastShot(gameId).shot.x).toBe(204);
  expect(phone.placeOf(0)).toEqual(queen);

  // Now the other player sits at the bottom, with the striker in the middle.
  await phone.myTurn();
  const [whiteX, whiteY] = phone.placeOf(1);
  const inner = phone.boardWidth();
  const [x, y] = phone.state(gameId).pieces[1];
  expect(whiteX).toBeCloseTo(((1000 - x) / 1000) * inner, 1);
  expect(whiteY).toBeCloseTo(((1000 - y) / 1000) * inner, 1);
  await step('increment'); // to the right as they see it
  expect(knobAt()).toBeGreaterThan(middle);
  await phone.shoot((knobAt() / inner) * 1000 - 62, 400, 0.12);
  await phone.until(() => shotsOf(gameId) === 2, 'the second shot');
  expect(lastShot(gameId)).toMatchObject({ seat: 1 });
  expect(lastShot(gameId).shot.dy).toBeGreaterThan(0);
  expect(lastShot(gameId).shot.x).toBeLessThan(500);

  await phone.choose('carrom-tool-resign');
  await phone.press('carrom-ask-yes');
  await phone.until(() => phone.get('carrom-result'), 'the result');
  expect(phone.text()).toContain('Player 2 wins!');
  await phone.press('carrom-share-win');
  expect(phone.left).toEqual(['Home', { screen: 'HomeMain', params: { composerCaption: 'Player 2 just won a carrom game on Connect!' } }]);
  await phone.press('carrom-tool-result');
  await phone.press('carrom-rematch');
  await phone.until(() => !phone.get('carrom-result') && phone.state(gameId).round === 2, 'a new game');
  expect(phone.text()).toContain('Game 2 · Points');
});

test('online: invite a connect, they join, see the aim, and the computer steps in when they leave', async () => {
  phone.mock.people = [{ _id: FRIEND, fullName: 'Bo Friend' }];
  await phone.open(PORT, ME);
  const arrived = new Promise<any>((resolve) => friend.once('carrom:invite', resolve));
  const gameId = await start('online', async () => {
    await phone.press('carrom-color-w');
    await phone.press(`carrom-person-${FRIEND}`);
  });
  expect(await arrived).toMatchObject({ gameId, from: ME._id });
  await phone.until(() => phone.get('carrom-lobby'), 'the waiting room');
  // The link is a page of the website, not of the server.
  const share = jest.spyOn(require('react-native').Share, 'share').mockResolvedValue({ action: 'sharedAction' });
  await phone.press('carrom-share-link');
  expect(share).toHaveBeenCalledWith(expect.objectContaining({ url: `https://connect-bd.online/carrom-game/${gameId}` }));
  share.mockRestore();
  await friend.ask('carrom:join', { gameId });
  expect((await friend.ask('carrom:accept', { gameId })).ok).toBe(true);

  const aims: any[] = [];
  friend.on('carrom:aim', (aim: any) => aims.push(aim));
  await phone.shoot(500, 400, 0.48);
  await phone.until(() => friend.states[gameId]?.shots === 1, 'the shot on the other phone');
  expect(aims[0]).toMatchObject({ gameId, seat: 0, shots: 0, x: 500 });
  await phone.press('carrom-more');
  expect(phone.get('carrom-tool-resign')).toBeDefined();
  expect(phone.get('carrom-tool-restart')).toBeUndefined(); // not without asking the other one
  await phone.press('carrom-menu-close');

  friend.emit('carrom:board:closed', { gameId });
  await phone.until(() => phone.get('carrom-peer-away'), 'the away banner', 25000);
  await phone.press('carrom-use-computer');
  await phone.until(() => phone.state(gameId).players[1].kind === 'bot', 'the computer in their place');
});

test('an invitation: black sits at the bottom, sees the other one aim and shoot, and loses by giving up', async () => {
  const gameId = await invited();
  expect(phone.mock.posts).toContainEqual({ url: '/notification/resolve-carrom-invite', body: { gameId, inviterId: FRIEND } });
  await phone.until(() => phone.get('carrom-piece-1'), 'the pieces');
  const inner = phone.boardWidth();
  const [x, y] = phone.state(gameId).pieces[1];
  expect(phone.placeOf(1)[1]).toBeCloseTo(((1000 - y) / 1000) * inner, 1);
  expect(phone.placeOf(1)[0]).toBeCloseTo(((1000 - x) / 1000) * inner, 1);

  await friend.ask('carrom:aim', { gameId, x: 400, dx: 0, dy: -10000, power: 300 });
  await phone.until(() => phone.get('carrom-aim'), 'their aim');
  expect(phone.get('carrom-ghost')).toBeUndefined();
  expect((await friend.ask('carrom:shoot', { gameId, shots: 0, x: 204, dx: 0, dy: -10000, power: 60 })).ok).toBe(true);
  await phone.myTurn();
  // Their aim is gone, and this player's own direction is there.
  expect(phone.get('carrom-ghost')).toBeTruthy();
  expect(phone.get('carrom-power')).toBeUndefined();
  expect(phone.text()).toContain('Your turn');

  await phone.shoot(500, 400, 0.48);
  await phone.until(() => friend.states[gameId]?.shots === 2, 'our shot there');
  const { shot } = friend.states[gameId].lastAction;
  expect(isWhole(shot)).toBe(true);
  expect(shot.dy).toBeGreaterThan(0); // down the board, up on this screen

  await phone.choose('carrom-tool-resign');
  await phone.press('carrom-ask-yes');
  await phone.until(() => phone.get('carrom-result'), 'the result');
  expect(phone.text()).toContain('Bo Friend wins');
  expect(phone.text()).toContain('You gave up.');
  expect(phone.get('carrom-share-win')).toBeUndefined();

  await friend.ask('carrom:rematch', { gameId });
  await phone.press('carrom-look');
  await phone.press('carrom-offer-yes');
  await phone.until(() => friend.states[gameId]?.round === 2 && friend.states[gameId].status === 'playing', 'the second game');
  await phone.myTurn(); // the colours changed over: this one starts now
});

test('a shared link: the question goes away when somebody else takes the seat', async () => {
  const { gameId } = await friend.ask('carrom:create', { opponent: { kind: 'open' }, color: 'w', variant: 'classic', host: { name: 'Bo Friend' } });
  await phone.open(PORT, ME, { gameId });
  await phone.until(() => phone.get('carrom-join-no'), 'the question');
  const third = await connect(PORT, 'c'.repeat(24));
  expect((await third.ask('carrom:accept', { gameId, connect: { name: 'Cy Third' } })).ok).toBe(true);
  await phone.until(() => !phone.get('carrom-join-no'), 'the question to close');
  expect(phone.get('carrom-board')).toBeDefined();
  expect(phone.state(gameId).status).toBe('playing');
  third.close();
});

test('a shot that is animated: the pieces move by one clock, and a replay shows it again', async () => {
  phone.mock.still = false;
  await phone.open(PORT, ME);
  const gameId = await start('local', () => phone.press('carrom-color-w'));
  await phone.myTurn();
  // On a phone React Native ignores plain numbers for a view that its native
  // code has moved once: whatever moves must be placed by native values always.
  const native = () =>
    ['carrom-striker', 'carrom-piece-0', 'carrom-piece-1', 'carrom-piece-18'].every((id) =>
      phone.movesOf(id).some((value: any) => value.__isNative) && phone.movesOf(id).every((value: any) => typeof value === 'number' || value.__isNative),
    );
  expect(native()).toBe(true);
  await phone.shoot(500, 400, 0.95);
  // Shown at once, before the server has said anything.
  await phone.until(() => typeof phone.placeOf(1)[0] !== 'number' || typeof phone.placeOf(1)[1] !== 'number', 'the pieces on their way');
  expect(phone.all((props: any) => props.testID === 'carrom-touch')[0].props.pointerEvents).toBe('none');
  await phone.until(() => shotsOf(gameId) === 1, 'the shot at the server');
  await phone.myTurn();
  await phone.choose('carrom-tool-replay');
  await phone.until(() => phone.text().includes('Skip'), 'the shot once more');
  await phone.press('carrom-tool-skip');
  await phone.until(() => !phone.text().includes('Skip'), 'the end of the replay');
  expect(shotsOf(gameId)).toBe(1);
  expect(native()).toBe(true);
  expect(phone.mock.heard.filter(([name]: any) => name.startsWith('strike'))).toHaveLength(2);
  expect(phone.mock.heard.filter(([name]: any) => /^(hit|break)/.test(name)).length).toBeGreaterThan(1);
});

test('how to play, a game that is gone, and an invitation asked for by the assistant', async () => {
  phone.mock.pendingInvite = { id: FRIEND };
  const arrived = new Promise<any>((resolve) => friend.once('carrom:invite', resolve));
  await phone.open(PORT, ME);
  const { gameId } = await arrived;
  await phone.until(() => phone.get('carrom-lobby'), 'the waiting room');
  await phone.press('carrom-cancel');
  await phone.until(() => phone.get('carrom-your-games'), 'the menu');
  await phone.press('carrom-help');
  await phone.until(() => phone.text().includes('Cover the queen'), 'the rules');
  await phone.press('carrom-how-to-close');
  await phone.close();
  await phone.open(PORT, ME, { gameId });
  await phone.until(() => phone.get('carrom-gone'), 'a page that says so');
  await phone.press('carrom-to-menu');
  await phone.until(() => phone.get('carrom-your-games'), 'the menu');
});

test('without a profile there is still a way back', async () => {
  phone.mock.profile = null;
  await phone.open(PORT, { _id: '' });
  expect(phone.get('carrom-no-profile')).toBeTruthy();
  expect(phone.text()).toContain('Check your internet');
  await phone.press('carrom-back');
  expect(front().name).toBe('MenuHome');
});

test('somebody who is not signed in is asked to', async () => {
  phone.mock.auth.user = null;
  try {
    await phone.open(PORT, { _id: '' });
    expect(phone.text()).toContain('Sign in to play carrom.');
    expect(phone.text()).not.toContain('internet');
  } finally {
    phone.mock.auth.user = { user_id: 'u1' };
  }
});

test('a game the server refuses for a moment is asked for again until it opens', async () => {
  const { gameId } = await friend.ask('carrom:create', { opponent: { kind: 'open' }, color: 'w', variant: 'classic', host: { name: 'Bo Friend' } });
  let refusals = 0;
  phone.mock.refuse = (event: string) => {
    if (event !== 'carrom:join' || refusals === 2) return null;
    refusals += 1;
    return { ok: false, error: 'too_fast', message: 'Wait a moment and try again.' };
  };
  try {
    await phone.open(PORT, ME, { gameId });
    await phone.until(() => phone.get('carrom-join-no'), 'the question', 20000);
    expect(refusals).toBe(2);
  } finally {
    phone.mock.refuse = null;
  }
});
