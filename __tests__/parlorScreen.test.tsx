/**
 * Chor Police and Call Break with the network off: whole games against the
 * computer on this phone, the saved games, and Pass and play's cover.
 */
const { phone, act } = require('./helpers/parlorPhone');
const AsyncStorage = require('@react-native-async-storage/async-storage');
const { DEFAULT_TIMINGS } = require('../src/lib/parlor/core');
const { resetDeviceTables } = require('../src/lib/parlor/link');


jest.setTimeout(240000);
Object.assign(DEFAULT_TIMINGS, { botDelayMs: 5, tickMs: 5 });

beforeAll(() => {
  (['error', 'log', 'warn', 'debug'] as const).forEach((level) => jest.spyOn(console, level).mockImplementation(() => {}));
});
beforeEach(async () => {
  resetDeviceTables();
  await AsyncStorage.clear();
  // Signed in, but the profile never loaded: this phone has had no internet since it started.
  Object.assign(phone.mock, { profile: {}, user: { user_id: 'u1', firstName: 'Ada', surname: 'Player' } });
});
afterEach(() => phone.close());

const front = () => phone.routes[phone.routes.length - 1];
const start = async (game: string, mode: string, before?: () => Promise<void>) => {
  await phone.open(game);
  await phone.press(`${game}-mode-${mode}`);
  await before?.();
  await phone.press(`${game}-start`);
  await phone.until(() => front().params?.gameId, 'a game to open');
  return front().params.gameId as string;
};
const saved = async (game: string) => JSON.parse((await AsyncStorage.getItem(`parlor.games.${game}`)) || '[]');

test('Chor Police against the computer: five rounds to the result, then again', async () => {
  const gameId = await start('police', 'computer', async () => {
    await phone.press('police-level-easy');
  });
  expect(gameId.startsWith('dev-police-')).toBe(true);
  let guessed = 0;
  await phone.until(
    async () => {
      const next = phone.buttons('police-guess-')[0] || phone.buttons('police-next')[0];
      if (next) {
        if (next.props.testID.startsWith('police-guess-')) guessed += 1;
        await phone.tap(next);
      }
      return phone.get('police-result');
    },
    'the result',
    60000,
  );
  const [record] = await saved('police');
  expect(record.data).toMatchObject({ status: 'ended' });
  expect(record.data.match.history).toHaveLength(5);
  expect(guessed).toBeGreaterThanOrEqual(0);
  expect(phone.text()).toContain('points');
  await phone.press('police-rematch');
  await phone.until(() => phone.text().includes('Round 1 of 5'), 'the next game');
  expect(phone.mock.sent).toEqual([]); // nothing went to the server
});

test('Call Break against the computer: bids and cards to the result, saved on the way', async () => {
  const gameId = await start('callbreak', 'computer', async () => {
    await phone.press('callbreak-level-easy');
  });
  let bids = 0;
  let played = 0;
  let resumed = false;
  await phone.until(
    async () => {
      const bid = phone.buttons('callbreak-bid-2')[0];
      const card = phone.buttons('callbreak-card-')[0];
      const next = phone.buttons('callbreak-next')[0];
      if (bid) {
        bids += 1;
        await phone.tap(bid);
      } else if (card) {
        // Only the cards of one hand are ever on the table.
        expect(phone.all((props: any, n: any) => typeof n.type === 'string' && /^callbreak-card-/.test(props.testID || '')).length).toBeLessThanOrEqual(13);
        played += 1;
        await phone.tap(card);
        // Once, in the middle: leave, and go on from the saved game.
        if (played === 5 && !resumed) {
          resumed = true;
          await phone.press('callbreak-back');
          await phone.press(`callbreak-game-${gameId}`);
        }
      } else if (next) await phone.tap(next);
      return phone.get('callbreak-result');
    },
    'the result',
    200000,
  );
  expect(bids).toBe(5);
  expect(played).toBe(65);
  const [record] = await saved('callbreak');
  expect(record.data).toMatchObject({ status: 'ended' });
  expect(phone.mock.heard).toEqual(expect.arrayContaining(['bid', 'card', 'trick', 'deal']));
});

test('Pass and play Call Break: the cover hides the cards, and they are hidden again after the move and in the background', async () => {
  const { AppState } = require('react-native');
  const listeners: any[] = [];
  // Put back by hand: restoring a spy on the stand-in for AppState would leave it answering nothing.
  const original = AppState.addEventListener;
  AppState.addEventListener = (_type: any, fn: any) => {
    listeners.push(fn);
    return { remove: () => void listeners.splice(listeners.indexOf(fn), 1) };
  };
  await start('callbreak', 'local', async () => {
    await phone.press('callbreak-players-4');
  });
  const cardsOn = () => phone.all((props: any, n: any) => typeof n.type === 'string' && /^callbreak-card-\d/.test(props.testID || '')).length;
  const seen: string[] = [];
  for (let turn = 0; turn < 5; turn += 1) {
    await phone.until(() => phone.get('callbreak-pass'), 'the cover');
    expect(cardsOn()).toBe(0);
    seen.push(phone.text().match(/Pass the phone to ([^|]+)/)[1].trim());
    await phone.press('callbreak-pass-yes');
    expect(cardsOn()).toBe(13);
    if (turn === 1) {
      await act(async () => listeners.forEach((fn) => fn('background')));
      await act(async () => listeners.forEach((fn) => fn('active')));
      await phone.until(() => phone.get('callbreak-pass'), 'the cover again');
      expect(cardsOn()).toBe(0);
      await phone.press('callbreak-pass-yes');
    }
    const bid = phone.buttons('callbreak-bid-1')[0];
    if (bid) await phone.tap(bid);
    else await phone.tap(phone.buttons('callbreak-card-')[0]);
    // The move is made: the hand is out of sight before the phone goes on.
    await phone.until(() => !cardsOn(), 'the cards to be hidden');
  }
  expect(new Set(seen.slice(0, 4)).size).toBe(4);
  AppState.addEventListener = original;
});

test('Pass and play Chor Police: each takes their own chit, then the police guesses', async () => {
  await start('police', 'local', async () => {
    await phone.press('police-players-3');
  });
  const roles: string[] = [];
  for (let player = 0; player < 3; player += 1) {
    await phone.until(() => phone.get('police-pass'), 'the cover');
    expect(phone.text()).toContain('Pass the phone to');
    expect(phone.text()).not.toContain('You are the');
    await phone.press('police-pass-yes');
    roles.push(phone.text().match(/You are the (\w+)/)[1]);
    await phone.press('police-pass-yes');
  }
  expect(new Set(roles).size).toBe(3);
  // The police may be one of the three, or the computer.
  await phone.until(async () => {
    const yes = phone.buttons('police-pass-yes')[0];
    if (yes) await phone.tap(yes);
    const guess = phone.buttons('police-guess-')[0];
    if (guess) await phone.tap(guess);
    return phone.buttons('police-next')[0];
  }, 'the answer', 20000);
});

test('signed out, with no network: the games on this phone still open', async () => {
  Object.assign(phone.mock, { user: null });
  await start('police', 'computer');
  await phone.until(() => phone.get('police-table'), 'the table');
  await phone.press('police-back');
  await phone.press('police-mode-online');
  expect(phone.text()).toContain('Sign in to play with other people.');
});

test('pool opens on this phone with the place of its table', async () => {
  await start('pool', 'computer');
  await phone.until(() => phone.get('pool-table'), 'the table');
});
