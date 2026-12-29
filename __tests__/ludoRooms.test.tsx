/**
 * A Ludo room in the app: two real screens and the real server. The host gets a
 * room ID and sets a password; the other one types them in the Ludo menu. And
 * the real new-game form: the level of the computer.
 */
require('./ludo/expoMocks');
// The real form: `doMock` runs after the stand-in of expoMocks.
jest.doMock('../src/lib/ludo/PlayerSelectionModal', () => jest.requireActual('../src/lib/ludo/PlayerSelectionModal'));
jest.mock('../src/components/SystemBarsModal', () => ({ __esModule: true, default: ({ children, visible }: any) => (visible === false ? null : children) }));
jest.mock('../src/components/KeyboardSafeView', () => ({ __esModule: true, default: ({ children }: any) => children }));
jest.mock('../src/components/glass/GlassSwitch', () => 'GlassSwitch');
jest.mock('../src/components/icons/ConnectIcon', () => ({ MaterialIcons: () => null }));

const { act } = require('react-test-renderer');
const AsyncStorage = require('@react-native-async-storage/async-storage');
const { startLudoServer, makeProfile, createClient, waitFor } = require('./ludo/harness');
const { findPressable, press, mount } = require('./ludo/expoAgent');

jest.setTimeout(60000);
const PORT = 5010 + Number(process.env.JEST_WORKER_ID || 0);
let server: any;
const clients: any[] = [];

beforeAll(() => {
  server = startLudoServer(PORT);
  (['error', 'log', 'warn'] as const).forEach((level) => jest.spyOn(console, level).mockImplementation(() => {}));
});
afterEach(async () => {
  for (const client of clients.splice(0)) {
    await act(async () => client.renderer?.unmount());
    client.socket.close();
  }
});
afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));

const newClient = async (id: string, name: string) => {
  const client: any = createClient({ url: `http://localhost:${PORT}`, profile: makeProfile(id, name) });
  clients.push(client);
  await waitFor(() => client.socket.connected, { label: `${name} socket` });
  await mount(client);
  return client;
};
const find = (client: any, check: (props: any, node: any) => boolean) => client.renderer.root.findAll((n: any) => n.props && check(n.props, n))[0];
const has = (client: any, testID: string) => Boolean(find(client, (props) => props.testID === testID));
const words = (client: any) =>
  client.renderer.root
    .findAll((n: any) => n.type === 'Text')
    .map((n: any) => n.children.filter((c: any) => typeof c === 'string').join(''))
    .join(' | ');
const until = (client: any, check: () => any, label: string) =>
  waitFor(check, { timeout: 8000, label }).catch((error: Error) => {
    throw new Error(`${error.message}\nOn screen: ${words(client).slice(0, 700)}`);
  });
const tap = async (client: any, testID: string) => {
  const button = await until(client, () => {
    const found = findPressable(client, testID);
    return found && !found.props.disabled ? found : null;
  }, `a button "${testID}"`);
  await press(button);
};
const type = async (client: any, testID: string, text: string) => {
  const field = await until(client, () => find(client, (props) => props.testID === testID && typeof props.onChangeText === 'function'), testID);
  await act(async () => field.props.onChangeText(text));
};
const turnOn = async (client: any, index: number) => {
  const toggles = client.renderer.root.findAll((n: any) => n.type === 'GlassSwitch');
  await act(async () => toggles[index].props.onValueChange());
};

test('a room: its ID and password, typed on another phone, seat that person', async () => {
  const host = await newClient('a'.repeat(24), 'Ada Host');
  const guest = await newClient('b'.repeat(24), 'Bo Guest');

  await tap(host, 'ludo-mode-online');
  // Nobody invited: the seats are for whoever has the ID.
  expect(words(host)).toContain('Create Room');
  await act(async () => findPressable(host, 'ludo-free-seats-computer').props.onPress());
  expect(words(host)).toContain('Computer Level');
  await tap(host, 'ludo-free-seats-room');
  const two = client2Players(host);
  await press(two);
  await tap(host, 'ludo-start');
  await until(host, () => has(host, 'room-panel'), 'the room ID');
  const code = String(find(host, (props, n) => props.testID === 'room-code' && n.type === 'Text').children.join(''));
  expect(code).toMatch(/^\d{4} \d{4}$/);

  await type(host, 'room-password', 'abc');
  await tap(host, 'room-password-set');
  expect(words(host)).toContain('Use at least 4 characters.');
  await type(host, 'room-password', 'mango7');
  await tap(host, 'room-password-set');
  await until(host, () => words(host).includes('Password: mango7'), 'the password');

  // Off and on again: the host still sees the password they gave the room.
  host.socket.disconnect();
  await until(host, () => !has(host, 'ludo-lobby'), 'the connection to be gone');
  host.socket.connect();
  await until(host, () => words(host).includes('Password: mango7'), 'the password after a reconnect');

  await tap(guest, 'ludo-join-room');
  await type(guest, 'room-entry-code', '1111-2222');
  await tap(guest, 'room-entry-join');
  await until(guest, () => words(guest).includes('No open room has this ID'), 'a wrong ID refused');
  await type(guest, 'room-entry-code', code.replace(' ', '-'));
  await tap(guest, 'room-entry-join');
  await until(guest, () => /password/i.test(words(guest)) && has(guest, 'room-entry-problem'), 'the password asked for');
  await type(guest, 'room-entry-password', 'banana');
  await tap(guest, 'room-entry-join');
  await until(guest, () => /wrong password/i.test(words(guest)), 'a wrong password refused');
  await type(guest, 'room-entry-password', 'mango7');
  await tap(guest, 'room-entry-join');
  await until(guest, () => guest.route?.gameId && !has(guest, 'ludo-lobby') && /\| You \|/.test(words(guest)), 'the seat');
  expect(guest.route.gameId).toBe(host.route.gameId);
  await until(host, () => !has(host, 'ludo-lobby') && /Your turn|Opponent turn|Tap dice/.test(words(host)), 'the game to start for the host');
});

test('the link of a room with a password asks for it', async () => {
  const host = await newClient('c'.repeat(24), 'Cy Host');
  const guest = await newClient('d'.repeat(24), 'Di Guest');
  const ask = (event: string, payload: any) => new Promise<any>((done) => host.socket.emit(event, payload, done));
  const { gameId } = await ask('ludo:create', { playerCount: 3, seats: [{ kind: 'open' }, { kind: 'open' }], host: { name: 'Cy Host' } });
  expect((await ask('room:password', { game: 'ludo', gameId, password: 'secret' })).ok).toBe(true);
  await act(async () => guest.openGame(gameId));
  await until(guest, () => has(guest, 'ludo-room-password'), 'the question for the password');
  await type(guest, 'room-entry-password', 'secret');
  await tap(guest, 'room-entry-join');
  await until(guest, () => has(guest, 'ludo-lobby'), 'the waiting room');
  // A guest sees the ID and that there is a password, not the password itself.
  await until(guest, () => words(guest).includes('This room has a password'), 'the note about the password');
  expect(words(guest)).not.toContain('secret');
  expect(has(guest, 'room-password')).toBe(false);
});

test('against the computer: the level is picked, played, shown and remembered', async () => {
  const me = await newClient('e'.repeat(24), 'Eve Player');
  await tap(me, 'ludo-mode-computer');
  expect(find(me, (props) => props.testID === 'ludo-level-medium' && props.accessibilityState?.checked)).toBeTruthy();
  await tap(me, 'ludo-level-hard');
  await tap(me, 'ludo-start');
  await until(me, () => me.route?.gameId, 'the game');
  await until(me, () => words(me).includes('Vs computer · Hard'), 'the level in the header');
  expect(await AsyncStorage.getItem('ludo_last_level')).toBe('hard');

  await act(async () => me.showMenu());
  await until(me, () => words(me).includes('Vs computer · Hard'), 'the level in the list of games');
  await tap(me, 'ludo-mode-computer');
  await until(me, () => find(me, (props) => props.testID === 'ludo-level-hard' && props.accessibilityState?.checked), 'the level picked last time');
});

/** The card for a game of two. */
function client2Players(client: any) {
  const label = client.renderer.root.findAll((n: any) => n.type === 'Text' && n.children.join('') === '2')[0];
  let node = label;
  while (node && typeof node.props.onPress !== 'function') node = node.parent;
  return node;
}
