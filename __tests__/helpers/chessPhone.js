/* eslint-env jest */
// Test-only: one phone showing the real chess screen (ChessGameScreen), with a
// stand-in for React Navigation, the store and the socket context. The server
// is the real one (../server), in this process. Carrom uses it too: see
// carromPhone.js, which sets `phone.game`.
const mockReact = require('react');
const path = require('path');
const { io: ioClient } = require('socket.io-client');

const mockPhone = { profile: null, socket: null, people: [], posts: [], shared: [], heard: [], pendingInvite: null, still: true, listeners: new Set(), auth: { user: { user_id: 'u1' } } };

const GAMES = {
  chess: { route: 'ChessGame', screen: () => require('../../src/screens/ChessGameScreen').default, device: () => require('../../src/lib/chess/device').CHESS_DEVICE },
  carrom: { route: 'CarromGame', screen: () => require('../../src/screens/CarromGameScreen').default, device: () => require('../../src/lib/carrom/device').CARROM_DEVICE },
};
const RouteContext = mockReact.createContext(null);

jest.mock('react-native-safe-area-context', () => {
  const { View } = require('react-native');
  const insets = { top: 0, bottom: 0, left: 0, right: 0 };
  return { SafeAreaView: View, useSafeAreaInsets: () => insets, SafeAreaInsetsContext: mockReact.createContext(insets) };
});
jest.mock('@react-native-async-storage/async-storage', () => require('@react-native-async-storage/async-storage/jest/async-storage-mock'));
jest.mock('react-redux', () => ({ useSelector: (selector) => selector({ profile: mockPhone.profile }) }));
jest.mock('../../src/contexts/SocketContext', () => ({
  useSocket: () => {
    const [, tick] = mockReact.useReducer((n) => n + 1, 0);
    mockReact.useEffect(() => {
      mockPhone.listeners.add(tick);
      return () => mockPhone.listeners.delete(tick);
    }, []);
    return { ...mockPhone.link, isConnected: mockPhone.socket.connected };
  },
}));
jest.mock('../../src/contexts/AuthContext', () => ({ AuthContext: mockReact.createContext(mockPhone.auth) }));
jest.mock('../../src/contexts/ChessGameContext', () => ({
  useChessGame: () => ({
    setChessGameActive: () => {},
    pendingChessInvite: mockPhone.pendingInvite,
    consumeChessInvite: () => {
      mockPhone.pendingInvite = null;
    },
  }),
}));
jest.mock('../../src/contexts/CarromGameContext', () => ({
  useCarromGame: () => ({
    setCarromGameActive: () => {},
    pendingCarromInvite: mockPhone.pendingInvite,
    consumeCarromInvite: () => {
      mockPhone.pendingInvite = null;
    },
  }),
}));
jest.mock('../../src/lib/api', () => ({
  __esModule: true,
  default: {
    get: jest.fn(() => Promise.resolve({ data: {} })),
    post: (url, body) => {
      mockPhone.posts.push({ url, body });
      return Promise.resolve({ data: {} });
    },
  },
  connectAPI: { getConnectList: () => Promise.resolve({ data: mockPhone.people }) },
}));
jest.mock('../../src/lib/config', () => ({ __esModule: true, default: { SOCKET_BASE_URL: 'http://localhost' } }));
jest.mock('../../src/components/ProfileImage', () => () => null);
jest.mock('../../src/components/SystemBarsModal', () => ({ __esModule: true, default: ({ children, visible }) => (visible === false ? null : children) }));
jest.mock('../../src/components/KeyboardSafeView', () => ({ __esModule: true, default: ({ children }) => children }));
jest.mock('../../src/components/VoiceTextInput', () => 'VoiceTextInput');
jest.mock('../../src/components/glass/motion', () => ({ useReduceMotion: () => mockPhone.still }));
jest.mock('../../src/lib/chess/useChessAudio', () => {
  const playSound = () => {};
  const toggleSounds = () => {};
  return { useChessAudio: () => ({ soundsEnabled: true, playSound, toggleSounds }) };
});
jest.mock('../../src/lib/carrom/useCarromAudio', () => {
  const playSound = (...sound) => mockPhone.heard.push(sound);
  const toggleSounds = () => {};
  return { useCarromAudio: () => ({ soundsEnabled: true, playSound, toggleSounds }) };
});
jest.mock('expo-image-picker', () => ({ UIImagePickerPreferredAssetRepresentationMode: {}, MediaTypeOptions: {} }));
jest.mock('../../src/lib/photoPermission', () => ({ requestPhotoPermission: () => Promise.resolve({ status: 'denied' }) }));

// The stack's routes, as far as the screen uses them.
jest.mock('@react-navigation/native', () => ({
  useFocusEffect: (effect) => mockReact.useEffect(effect, [effect]),
  useIsFocused: () => mockReact.useContext(global.RouteContextRef.current).focused,
  useRoute: () => mockReact.useContext(global.RouteContextRef.current).route,
  useNavigation: () => mockReact.useContext(global.RouteContextRef.current).navigation,
}));
global.RouteContextRef = { current: RouteContext };

const TestRenderer = require('react-test-renderer');
const { act } = TestRenderer;

const SERVER_DIR = path.resolve(__dirname, '../../../server');
const startServer = (port) => {
  const { Server } = require(path.join(SERVER_DIR, 'node_modules/socket.io'));
  const gameSocket = require(path.join(SERVER_DIR, `sockets/${phone.game}Socket`));
  const server = new Server(port, { cors: { origin: '*' } });
  server.on('connection', (socket) => {
    const profile = socket.handshake.query?.profile;
    socket.join(`user_${profile}`);
    gameSocket(server, socket, profile);
  });
  return server;
};

const connect = (port, id) =>
  new Promise((resolve) => {
    const socket = ioClient(`http://localhost:${port}`, { query: { profile: id }, transports: ['websocket'], reconnectionDelay: 150 });
    socket.ask = (event, payload = {}) => new Promise((done) => socket.emit(event, payload, done));
    socket.states = {};
    socket.on(`${phone.game}:state`, (state) => (socket.states[state.gameId] = state));
    socket.once('connect', () => resolve(socket));
  });

/** A phone without internet: nothing it sends arrives. */
const noInternet = () => ({ connected: false, states: {}, sent: [], on: () => {}, off: () => {}, close: () => {}, emit(event) { this.sent.push(event); } });

/** Marks where one screen of the stack begins (a provider cannot be searched for). */
const OneScreen = ({ children }) => children;

const phone = {
  mock: mockPhone,
  game: 'chess',
  screen: null,
  routes: [],
  /** Loads the screen's code, which takes a while the first time. */
  load: () => void GAMES[phone.game].screen(),
  /** The screen of the front route, over the ones below it, like a stack. No port: no internet. */
  async open(port, profile, params = {}) {
    mockPhone.profile = profile;
    mockPhone.socket = port ? await connect(port, profile._id) : noInternet();
    const { socket } = mockPhone;
    // Games that live on this phone report here like those of the server.
    phone.deviceGames = require('../../src/lib/deviceGame').deviceGamesOf(GAMES[phone.game].device());
    phone.deviceGames.off(`${phone.game}:state`, phone.onDeviceState);
    phone.onDeviceState = (state) => (mockPhone.socket.states[state.gameId] = state);
    phone.deviceGames.on(`${phone.game}:state`, phone.onDeviceState);
    mockPhone.link = {
      emit: (event, data, ack) => {
        // A test can have the server refuse something: mock.refuse = (event) => the answer, or nothing.
        const refusal = mockPhone.refuse?.(event);
        if (refusal) return ack?.(refusal);
        return typeof ack === 'function' ? socket.emit(event, data, ack) : socket.emit(event, data);
      },
      on: (event, fn) => socket.on(event, fn),
      off: (event, fn) => (fn ? socket.off(event, fn) : socket.off(event)),
    };
    const tick = () => mockPhone.listeners.forEach((fn) => fn());
    socket.on('connect', tick);
    socket.on('disconnect', tick);
    let key = 0;
    const { route: name, screen: load } = GAMES[phone.game];
    phone.routes = [{ key: (key += 1), name: 'MenuHome' }, { key: (key += 1), name, params }];
    phone.options = {};
    phone.left = null;
    let rerender = () => {};
    const go = (change) => {
      change();
      rerender();
    };
    const navigation = {
      getState: () => ({ routes: phone.routes, index: phone.routes.length - 1 }),
      push: (to, next) => go(() => (phone.routes = [...phone.routes, { key: (key += 1), name: to, params: next }])),
      replace: (to, next) => go(() => (phone.routes = [...phone.routes.slice(0, -1), { key: (key += 1), name: to, params: next }])),
      goBack: () => go(() => (phone.routes = phone.routes.slice(0, -1))),
      canGoBack: () => phone.routes.length > 1,
      popToTop: () => go(() => (phone.routes = phone.routes.slice(0, 1))),
      reset: ({ routes }) => go(() => (phone.routes = routes.map((route) => ({ key: (key += 1), ...route })))),
      navigate: (...args) => (phone.left = args),
      setOptions: (options) => void Object.assign(phone.options, options),
    };
    const Screen = load();
    const Stack = () => {
      const [, tickStack] = mockReact.useReducer((n) => n + 1, 0);
      rerender = tickStack;
      return phone.routes
        .filter((route) => route.name === name)
        .map((route) =>
          mockReact.createElement(
            RouteContext.Provider,
            { key: route.key, value: { route, navigation, focused: route === phone.routes[phone.routes.length - 1] } },
            mockReact.createElement(OneScreen, null, mockReact.createElement(Screen)),
          ),
        );
    };
    await act(async () => {
      phone.screen = TestRenderer.create(mockReact.createElement(Stack));
    });
  },
  /** What is on the front screen (the menu stays mounted behind a game). */
  all(check) {
    const screens = phone.screen.root.findAllByType(OneScreen);
    const front = screens[screens.length - 1];
    return front ? front.findAll((n) => n.props && check(n.props, n)) : [];
  },
  get: (id) => phone.all((props) => props.testID === id)[0],
  text() {
    return phone
      .all((_props, n) => typeof n.type === 'string' && n.type === 'Text')
      .map((n) => n.children.map((child) => (typeof child === 'string' ? child : '')).join(''))
      .filter(Boolean)
      .join(' | ');
  },
  pause: (ms) =>
    act(async () => {
      await new Promise((resolve) => setTimeout(resolve, ms));
    }),
  async until(check, what, ms = 9000) {
    const started = Date.now();
    for (;;) {
      const result = await check();
      if (result) return result;
      if (Date.now() - started > ms) throw new Error(`Never happened: ${what}\nOn screen: ${phone.text().slice(0, 900)}`);
      // eslint-disable-next-line no-await-in-loop
      await phone.pause(30);
    }
  },
  async press(id) {
    const button = await phone.until(
      () => phone.all((props) => props.testID === id && typeof props.onPress === 'function' && !props.disabled)[0],
      `a button "${id}" to press`,
    );
    await act(async () => {
      button.props.onPress();
    });
  },
  /** A move the way a screen reader makes it: choose the piece, then the square. */
  async play(from, to) {
    await phone.until(() => phone.all((props) => props.testID === 'chess-touch' && props.pointerEvents === 'auto')[0], `my turn (${from}-${to})`);
    const choose = (square) =>
      act(async () => {
        phone.get(`chess-square-${square}`).props.onAccessibilityAction({ nativeEvent: { actionName: 'activate' } });
      });
    await choose(from);
    await choose(to);
  },
  label: (square) => phone.get(`chess-square-${square}`)?.props.accessibilityLabel,
  async close() {
    await act(async () => phone.screen?.unmount());
    phone.screen = null;
    mockPhone.socket?.close();
    Object.assign(mockPhone, { posts: [], people: [], heard: [], pendingInvite: null, still: true });
  },
};

module.exports = { phone, act, startServer, connect };
