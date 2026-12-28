/**
 * Call Break and Chor Police on the local network, with no internet: this phone
 * shows the real screen and hosts, three others join over real TCP sockets (a
 * stand-in for the native module). No phone may receive another's cards or chit.
 */
const { createFakeLanNative } = require('./ludo/fakeLanNative');
const { phone } = require('./helpers/parlorPhone');

jest.mock('../src/lib/ludo/lan/native', () => ({
  ...jest.requireActual('../src/lib/ludo/lan/native'),
  lanNative: require('./ludo/fakeLanNative').createFakeLanNative({ only: ['127.0.0.1'] }),
}));
jest.mock('../src/lib/ludo/lan/network', () => ({
  lanAddresses: async () => [{ ip: '192.168.7.23', prefix: 24 }],
  lanNetwork: async () => ({ ips: ['192.168.7.23'], hotspot: false, ssid: null }),
}));


// Loaded after the stand-ins above are in place.
const { parlorLan, PARLOR_LAN, isNearbyParlor } = require('../src/lib/parlor/lan');
const { createLanSession } = require('../src/lib/ludo/lan/session');
const { isParlorState } = require('../src/lib/ludo/lan/checkState');

const ME = { _id: 'a'.repeat(24), fullName: 'Ada Player' };
const OTHERS = ['b', 'c', 'd'].map((letter, i) => ({ profileId: letter.repeat(24), name: ['Bo', 'Cy', 'Di'][i] }));

jest.setTimeout(90000);

/** Another phone, with every line it is sent over the network. */
const otherPhone = (game: string, me: any) => {
  const native = createFakeLanNative({ only: ['127.0.0.1'] });
  const lines: string[] = [];
  const session = createLanSession({
    native: {
      ...native,
      onEvent: (listener: any) =>
        native.onEvent((event: any) => {
          if (event.type === 'line') lines.push(event.text);
          listener(event);
        }),
    },
    addresses: async () => [{ ip: '127.0.0.40', prefix: 24 }],
    game: PARLOR_LAN[game],
  });
  let last: any = null;
  session.on(`${game}:state`, (state: any) => (last = state));
  return {
    me,
    session,
    lines,
    last: () => last,
    ask: (event: string, payload: any = {}) => new Promise<any>((resolve) => session.emit(`${game}:${event}`, payload, resolve)),
  };
};

/** Every state in what a phone was sent, as answers and as pushes. */
const statesIn = (lines: string[]) =>
  lines
    .map((line) => JSON.parse(line))
    .map((message) => (message.t === 'ev' ? message.payload : message.result?.state))
    .filter((state) => state?.players);

let guests: any[] = [];
beforeAll(() => {
  (['error', 'log', 'warn', 'debug'] as const).forEach((level) => jest.spyOn(console, level).mockImplementation(() => {}));
  Object.assign(phone.mock, { profile: ME, user: { user_id: 'u1', profile: ME } });
});
afterEach(async () => {
  guests.forEach((guest) => guest.session.leave());
  parlorLan('callbreak').leave();
  parlorLan('police').leave();
  await phone.close();
});

/** This phone hosts through the sheet; three others find the room and take the seats. */
const together = async (game: string) => {
  guests = OTHERS.map((me) => otherPhone(game, me));
  await phone.open(game);
  await phone.press(`${game}-mode-nearby`);
  await phone.press(`${game}-nearby-tab-host`);
  await phone.press(`${game}-nearby-host`);
  await phone.until(() => phone.get(`${game}-lobby`), 'the waiting room');
  expect(phone.get(`${game}-room-code`)).toBeTruthy();
  let gameId = '';
  for (const guest of guests) {
    let room: any;
    await phone.until(async () => {
      [room] = (await guest.session.findRooms(guest.me)).rooms;
      return room;
    }, 'the room on the other phone');
    expect(isNearbyParlor(game, room.gameId)).toBe(true);
    gameId = room.gameId;
    expect((await guest.session.joinRoom(guest.me, room)).ok).toBe(true);
    await guest.ask('join', { gameId });
    expect((await guest.ask('accept', { gameId })).ok).toBe(true);
  }
  await phone.until(() => !phone.get(`${game}-lobby`), 'the game to start');
  await phone.until(() => guests.every((guest) => guest.last()?.status === 'playing'), 'the game on every phone');
  return gameId;
};

test('Call Break: bids and tricks reach every phone, and nobody receives another hand', async () => {
  const gameId = await together('callbreak');
  const cardsHere = () => phone.all((props: any, n: any) => typeof n.type === 'string' && /^callbreak-card-\d/.test(props.testID || '')).length;
  expect(cardsHere()).toBe(13);
  // Twelve moves: four bids and two tricks, whoever's turn it is.
  for (let move = 0; move < 12; move += 1) {
    const before = guests[0].last().match.seq;
    const actor = guests[0].last().turnSeat;
    if (actor === 0) {
      await phone.until(() => phone.buttons('callbreak-bid-1')[0] || phone.buttons('callbreak-card-')[0], 'my turn here');
      await phone.tap(phone.buttons('callbreak-bid-1')[0] || phone.buttons('callbreak-card-')[0]);
    } else {
      const guest = guests[actor - 1];
      await phone.until(() => guest.last().match.seq === before, 'their state');
      const { match } = guest.last();
      const wanted = match.phase === 'bid' ? { type: 'bid', bid: 2 } : { type: 'card', card: match.legal[0] };
      expect((await guest.ask('move', { gameId, seq: match.seq, move: wanted })).ok).toBe(true);
    }
    await phone.until(() => guests.every((guest) => guest.last().match.seq === before + 1), 'the move on every phone');
  }
  guests.forEach((guest, index) => {
    const seat = index + 1;
    const states = statesIn(guest.lines);
    expect(states.length).toBeGreaterThan(10);
    states.forEach((state: any) => {
      expect(state.mySeat === seat || state.status === 'lobby').toBe(true);
      if (!state.match) return;
      state.match.hands.forEach((hand: any, at: number) => (at === seat ? expect(hand).not.toBeNull() : expect(hand).toBeNull()));
      if (state.turnSeat !== seat) expect(state.match.legal).toEqual([]);
      expect(isParlorState('callbreak', state)).toBe(true);
    });
  });
});

test('Chor Police: a phone only ever receives its own chit and the two open ones', async () => {
  const gameId = await together('police');
  const { match } = guests[0].last();
  if (match.police === 0) {
    await phone.until(() => phone.buttons('police-guess-')[0], 'my guess');
    await phone.tap(phone.buttons('police-guess-')[0]);
  } else {
    const guest = guests[match.police - 1];
    const suspect = [0, 1, 2, 3].find((seat) => seat !== match.police && seat !== match.babu);
    expect((await guest.ask('move', { gameId, seq: guest.last().match.seq, move: { type: 'guess', seat: suspect } })).ok).toBe(true);
  }
  await phone.until(() => guests.every((guest) => guest.last().match.phase === 'reveal'), 'the answer everywhere');
  guests.forEach((guest, index) => {
    const seat = index + 1;
    const hidden = statesIn(guest.lines).filter((state: any) => state.match?.phase === 'guess');
    expect(hidden.length).toBeGreaterThan(0);
    hidden.forEach((state: any) => {
      state.match.chits.forEach((chit: any, at: number) => {
        const seen = at === seat || at === state.match.police || at === state.match.babu;
        if (seen) expect(chit).not.toBeNull();
        else expect(chit).toBeNull();
      });
      expect(isParlorState('police', state)).toBe(true);
    });
  });
  // Something that is no match is never drawn.
  const good = guests[0].last();
  expect(isParlorState('police', { ...good, match: { ...good.match, chits: [1, 2, 3, 4] } })).toBe(false);
  expect(isParlorState('callbreak', good)).toBe(false);
});
