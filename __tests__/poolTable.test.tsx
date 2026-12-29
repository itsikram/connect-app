/**
 * The 8 ball table: what a finger on it sends, what it shows while a shot runs,
 * and a game against the computer on this phone with the network off.
 */
const { phone, act } = require('./helpers/parlorPhone');
const React = require('react');
const TestRenderer = require('react-test-renderer');
const AsyncStorage = require('@react-native-async-storage/async-storage');
const { PoolTable } = require('../src/lib/parlor/PoolTable');
const { poolGame } = require('../src/lib/parlor/pool');
const physics = require('../src/lib/parlor/poolPhysics');
const { fit, toScreen } = require('../src/lib/parlor/pool/geometry');
const { LEAD_MS, SINK_MS } = require('../src/lib/parlor/pool/flight');
const { DEFAULT_TIMINGS } = require('../src/lib/parlor/core');
const { resetDeviceTables } = require('../src/lib/parlor/link');

declare const require: any;

jest.setTimeout(240000);
Object.assign(DEFAULT_TIMINGS, { botDelayMs: 5, tickMs: 5 });

const PORTRAIT = { width: 360, height: 520 };
const LANDSCAPE = { width: 800, height: 280 };

const random = () => {
  let seed = 7;
  return () => {
    seed = (seed * 48271) % 2147483647;
    return seed / 2147483647;
  };
};
const newMatch = () => poolGame.create({}, random(), 1);

let tree: any = null;
const heard: string[] = [];
const moves: any[] = [];
const aims: any[] = [];
let listener: any = null;

const propsFor = (match: any, size: { width: number; height: number }, more: any = {}) => ({
  game: 'pool',
  match: poolGame.view(match),
  state: {
    mode: 'online',
    status: 'playing',
    mySeat: 0,
    mySeats: [0],
    lastAction: null,
    players: [
      { seat: 0, kind: 'human', isOffline: false },
      { seat: 1, kind: 'human', isOffline: false },
    ],
  },
  width: size.width,
  height: size.height,
  names: ['Ada', 'Bo'],
  viewSeat: 0,
  handSeat: 0,
  actingSeat: match.turn === 0 ? 0 : null,
  ready: true,
  onMove: (move: any) => {
    moves.push(move);
    return Promise.resolve({ ok: true });
  },
  play: (name: string) => heard.push(name),
  reduceMotion: false,
  botSeat: null,
  botLevel: null,
  sendAim: (aim: any) => aims.push(aim),
  onAim: (fn: any) => {
    listener = fn;
    return () => {};
  },
  ...more,
});

const show = async (props: any) => {
  await act(async () => {
    if (tree) tree.update(React.createElement(PoolTable, props));
    else tree = TestRenderer.create(React.createElement(PoolTable, props));
  });
};
const hosts = (test: (p: any) => boolean) => tree.root.findAll((n: any) => typeof n.type === 'string' && test(n.props));
const get = (id: string) => hosts((p) => p.testID === id)[0];
const textOf = (id: string) => [get(id).props.children].flat().join('');
const run = (event: any) => act(async () => event());

/** A finger on the cloth at a place of the table (table units). */
const touchAt = async (size: any, x: number, y: number) => {
  const { view } = fit(size.width, size.height);
  const [sx, sy] = toScreen(x, y, view);
  const e = { nativeEvent: { locationX: sx, locationY: sy, pageX: sx + 30, pageY: sy + 90 } };
  await run(() => get('pool-touch').props.onResponderGrant(e));
  await run(() => get('pool-touch').props.onResponderRelease?.(e));
};
/** Pulls the cue down by a share of a full pull and lets go. */
const pull = async (share: number) => {
  const power = () => get('pool-power').props;
  const full = [power().style].flat().find((s: any) => s?.height).height * 0.75;
  await run(() => power().onResponderGrant({ nativeEvent: { pageY: 100 } }));
  await run(() => power().onResponderMove({ nativeEvent: { pageY: 100 + full * share } }));
  await run(() => power().onResponderRelease());
};

beforeAll(() => {
  (['error', 'log', 'warn', 'debug'] as const).forEach((level) => jest.spyOn(console, level).mockImplementation(() => {}));
});
beforeEach(() => {
  heard.length = 0;
  moves.length = 0;
  aims.length = 0;
});
afterEach(async () => {
  if (tree) await act(async () => tree.unmount());
  tree = null;
  jest.useRealTimers();
});

test('the table stands upright on a tall screen and lies flat on a wide one, and always fits', () => {
  for (const size of [PORTRAIT, LANDSCAPE, { width: 320, height: 420 }, { width: 1000, height: 700 }]) {
    const layout = fit(size.width, size.height);
    expect(layout.view.turned).toBe(size.height > size.width);
    expect(layout.tableW + 2 * 52).toBeLessThanOrEqual(size.width);
    expect(layout.tableH + 48).toBeLessThanOrEqual(size.height);
  }
});

test.each([
  ['upright', PORTRAIT],
  ['flat', LANDSCAPE],
])('%s: a finger on the cloth aims there and a pull sends one shot of whole numbers', async (_name, size) => {
  await show(propsFor(newMatch(), size));
  await touchAt(size, 1100, 800); // from the cue ball at (500, 500)
  await pull(0.6);
  expect(moves).toHaveLength(1);
  const [move] = moves;
  expect(move).toMatchObject({ type: 'shot', power: 600, top: 0, side: 0, x: 500, y: 500 });
  expect(move.dx).toBe(Math.round((600 / Math.hypot(600, 300)) * 10000));
  expect(move.dy).toBe(Math.round((300 / Math.hypot(600, 300)) * 10000));
  expect(Object.values(move).every((v) => v === 'shot' || Number.isInteger(v))).toBe(true);
  // The same state of the table takes no second shot.
  await pull(0.6);
  expect(moves).toHaveLength(1);
});

test('too short a pull is no shot, the fine aim turns a little, and moving the finger draws no ball again', async () => {
  await show(propsFor(newMatch(), PORTRAIT));
  const balls = () => Array.from({ length: 15 }, (_, i) => get(`pool-ball-${i + 1}`).props);
  const before = balls();
  await touchAt(PORTRAIT, 900, 100);
  await touchAt(PORTRAIT, 1500, 520);
  balls().forEach((props, i) => expect(props).toBe(before[i]));
  await pull(0.02);
  expect(moves).toHaveLength(0);
  const right = tree.root.findAll((n: any) => n.props.testID === 'pool-aim-right' && n.props.onPress)[0];
  await run(() => right.props.onPress());
  await pull(1);
  expect(moves[0].power).toBe(1000);
  expect(moves[0].dy).toBeGreaterThan(Math.round((20 / Math.hypot(1000, 20)) * 10000));
});

test('ball in hand: the cue ball is dragged to a free place and the shot says where', async () => {
  const match = newMatch();
  Object.assign(match, { phase: 'play', inHand: 'table', balls: match.balls.slice() });
  match.balls[0] = null;
  await show(propsFor(match, PORTRAIT));
  expect(textOf('pool-status')).toContain('drag the cue ball');
  const { view } = fit(PORTRAIT.width, PORTRAIT.height);
  const at = (x: number, y: number) => {
    const [sx, sy] = toScreen(x, y, view);
    return { nativeEvent: { locationX: sx, locationY: sy, pageX: sx, pageY: sy } };
  };
  await run(() => get('pool-touch').props.onResponderGrant(at(500, 500)));
  await run(() => get('pool-touch').props.onResponderMove(at(900, 250)));
  await touchAt(PORTRAIT, 1400, 250);
  await pull(0.5);
  expect(moves[0]).toMatchObject({ x: 900, y: 250, dx: 10000, dy: 0, power: 500 });
});

test('the 8 needs a pocket named before the cue will shoot', async () => {
  const match = newMatch();
  const balls = new Array(16).fill(null);
  balls[0] = [500, 500];
  balls[8] = [1500, 300];
  balls[9] = [1200, 700];
  Object.assign(match, { phase: 'play', inHand: null, balls, groups: ['solid', 'stripe'] });
  await show(propsFor(match, LANDSCAPE));
  expect(textOf('pool-status')).toContain('pocket for the 8');
  await pull(0.5);
  expect(moves).toHaveLength(0);
  expect(heard).toContain('error');
  const pocket = tree.root.findAll((n: any) => n.props.testID === 'pool-pocket-2' && n.props.onPress)[0];
  await run(() => pocket.props.onPress());
  await pull(0.5);
  expect(moves[0]).toMatchObject({ type: 'shot', call: 2 });
});

test('after a weak break the player chooses, once', async () => {
  const match = newMatch();
  match.phase = 'choose';
  match.inHand = null;
  await show(propsFor(match, PORTRAIT));
  const button = tree.root.findAll((n: any) => n.props.testID === 'pool-choose-rebreak' && n.props.onPress)[0];
  await run(() => {
    button.props.onPress();
    button.props.onPress();
  });
  expect(moves).toEqual([{ type: 'choose', choice: 'rebreak' }]);
});

test('a shot is played out from its event and ends on the balls of the state', async () => {
  jest.useFakeTimers();
  const before = newMatch();
  const props = propsFor(before, PORTRAIT);
  await show(props);
  const played = poolGame.move(before, 0, { type: 'shot', dx: 10000, dy: 37, power: 950 }, random());
  const next = propsFor(played.match, PORTRAIT, { reduceMotion: false });
  next.state = { ...next.state, lastAction: { id: 1, type: 'move', event: played.event } };
  await show(next);
  // The stick goes and the guide waits while the balls run.
  expect(get('pool-aim')).toBeUndefined();
  expect(get('pool-touch').props.pointerEvents).toBe('none');
  const total = LEAD_MS + physics.simulate(played.event.from, played.event.shot).duration + SINK_MS;
  await act(async () => {
    jest.advanceTimersByTime(total + 20);
  });
  expect(heard).toEqual(expect.arrayContaining(['cue_hard', 'break', 'wall']));
  const { view } = fit(PORTRAIT.width, PORTRAIT.height);
  played.match.balls.forEach((spot: any, id: number) => {
    const node = get(`pool-ball-${id}`);
    if (!spot) {
      expect(node).toBeUndefined();
      return;
    }
    const [x, y] = toScreen(spot[0], spot[1], view);
    const style = Object.assign({}, ...[node.props.style].flat());
    expect(style.transform[0].translateX).toBeCloseTo(x, 3);
    expect(style.transform[1].translateY).toBeCloseTo(y, 3);
  });
});

test('without motion the balls are at their places at once, and a foul is told', async () => {
  const before = newMatch();
  await show(propsFor(before, LANDSCAPE, { reduceMotion: true }));
  const played = poolGame.move(before, 0, { type: 'shot', dx: -10000, dy: 0, power: 200 }, random());
  const next = propsFor(played.match, LANDSCAPE, { reduceMotion: true });
  next.state = { ...next.state, lastAction: { id: 1, type: 'move', event: played.event } };
  await show(next);
  expect(textOf('pool-status')).toContain('Bo is choosing');
  expect(get('pool-said').findAll((n: any) => n.type === 'Text')[0].props.children).toContain('Weak break');
  expect(heard).toEqual(['cue', 'foul']);
});

test("the other player's aim is shown, and this player's is sent", async () => {
  const match = newMatch();
  await show(propsFor(match, PORTRAIT));
  await touchAt(PORTRAIT, 900, 500);
  expect(aims[aims.length - 1]).toBeDefined();
  expect(aims[0]).toMatchObject({ dx: 10000, dy: 0, x: 500, y: 500 });
  await show(propsFor({ ...match, turn: 1, seq: 2 }, PORTRAIT));
  expect(get('pool-aim')).toBeUndefined();
  await run(() => listener({ seat: 1, seq: 2, aim: { dx: 10000, dy: 0, power: 300 } }));
  expect(get('pool-aim')).toBeDefined();
});

test('against the computer on this phone, with the network off: both sides shoot', async () => {
  resetDeviceTables();
  await AsyncStorage.clear();
  Object.assign(phone.mock, { profile: {}, user: { user_id: 'u1', firstName: 'Ada', surname: 'Player' } });
  await phone.open('pool');
  await phone.press('pool-mode-computer');
  await phone.press('pool-level-easy');
  await phone.press('pool-start');
  await phone.until(() => phone.get('pool-table'), 'the table');
  const record = async () => JSON.parse((await AsyncStorage.getItem('parlor.games.pool')) || '[]')[0]?.data.match;
  const host = (id: string) => phone.all((p: any, n: any) => p.testID === id && typeof n.type === 'string')[0];
  let mine = 0;
  let theirs = 0;
  let seen = -1;
  await phone.until(
    async () => {
      const match = await record();
      if (!match) return false;
      if (match.seq !== seen) {
        if (seen >= 0 && match.turn === 0) theirs += 1;
        seen = match.seq;
      }
      const choose = phone.buttons('pool-choose-play')[0];
      if (choose) await phone.tap(choose);
      const touch = host('pool-touch');
      if (touch?.props.pointerEvents === 'auto') {
        if (match.mustCall) await phone.tap(phone.buttons('pool-pocket-0')[0]);
        await act(async () => host('pool-power').props.onAccessibilityAction({ nativeEvent: { actionName: 'activate' } }));
        mine += 1;
      }
      return (mine >= 3 && theirs >= 2) || match.phase === 'over';
    },
    'both sides to shoot',
    150000,
  );
  expect(mine).toBeGreaterThan(0);
  expect((await record()).shots).toBeGreaterThanOrEqual(2);
  await phone.close();
});
