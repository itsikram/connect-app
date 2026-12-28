/* eslint-env jest */
// Test-only: one phone showing the real screen of Chor Police, Call Break or
// pool, with a stand-in for React Navigation, the store and the socket context.
// The network is off: the socket is not connected and every request fails.
const mockReact = require('react');

const mockPhone = { profile: {}, user: null, connected: false, sent: [], heard: [], size: null };
const RouteContext = mockReact.createContext(null);

jest.mock('react-native-safe-area-context', () => {
  const { View } = require('react-native');
  const insets = { top: 0, bottom: 0, left: 0, right: 0 };
  return { SafeAreaView: View, useSafeAreaInsets: () => insets, SafeAreaInsetsContext: mockReact.createContext(insets) };
});
jest.mock('@react-native-async-storage/async-storage', () => require('@react-native-async-storage/async-storage/jest/async-storage-mock'));
jest.mock('react-redux', () => ({ useSelector: (selector) => selector({ profile: mockPhone.profile }) }));
jest.mock('../../src/contexts/SocketContext', () => {
  const emit = (event) => mockPhone.sent.push(event);
  const none = () => {};
  return { useSocket: () => ({ emit, on: none, off: none, isConnected: false }) };
});
jest.mock('../../src/contexts/AuthContext', () => {
  const auth = {
    get user() {
      return mockPhone.user;
    },
  };
  return { AuthContext: mockReact.createContext(auth) };
});
jest.mock('../../src/contexts/ParlorGameContext', () => ({
  useParlorGame: () => ({ setParlorGameActive: () => {}, pendingParlorInvite: null, consumeParlorInvite: () => {} }),
}));
jest.mock('../../src/lib/api', () => ({
  __esModule: true,
  default: { get: () => Promise.reject(new Error('offline')), post: () => Promise.reject(new Error('offline')) },
  connectAPI: { getConnectList: () => Promise.reject(new Error('offline')) },
}));
jest.mock('../../src/lib/config', () => ({ __esModule: true, default: { SOCKET_BASE_URL: 'http://localhost' } }));
jest.mock('../../src/components/ProfileImage', () => () => null);
jest.mock('../../src/components/SystemBarsModal', () => ({ __esModule: true, default: ({ children, visible }) => (visible === false ? null : children) }));
jest.mock('../../src/components/KeyboardSafeView', () => ({ __esModule: true, default: ({ children }) => children }));
jest.mock('../../src/components/VoiceTextInput', () => 'VoiceTextInput');
jest.mock('../../src/components/glass/motion', () => ({ useReduceMotion: () => true }));
jest.mock('../../src/lib/parlor/useParlorAudio', () => {
  const playSound = (name) => mockPhone.heard.push(name);
  const toggleSounds = () => {};
  return { useParlorAudio: () => ({ soundsEnabled: true, playSound, toggleSounds }) };
});
jest.mock('@react-navigation/native', () => ({
  useFocusEffect: (effect) => mockReact.useEffect(effect, [effect]),
  useIsFocused: () => mockReact.useContext(global.ParlorRouteRef.current).focused,
  useRoute: () => mockReact.useContext(global.ParlorRouteRef.current).route,
  useNavigation: () => mockReact.useContext(global.ParlorRouteRef.current).navigation,
}));
global.ParlorRouteRef = { current: RouteContext };

const TestRenderer = require('react-test-renderer');
const { act } = TestRenderer;

const SCREENS = {
  police: ['ChorPoliceGame', () => require('../../src/screens/ChorPoliceGameScreen').default],
  callbreak: ['CallBreakGame', () => require('../../src/screens/CallBreakGameScreen').default],
  pool: ['PoolGame', () => require('../../src/screens/PoolGameScreen').default],
};

const OneScreen = ({ children }) => children;

const phone = {
  mock: mockPhone,
  screen: null,
  routes: [],
  async open(game, params = {}) {
    const [name, load] = SCREENS[game];
    let key = 0;
    phone.routes = [{ key: (key += 1), name: 'MenuHome' }, { key: (key += 1), name, params }];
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
      popToTop: () => go(() => (phone.routes = phone.routes.slice(0, 1))),
      reset: ({ routes }) => go(() => (phone.routes = routes.map((route) => ({ key: (key += 1), ...route })))),
      navigate: () => {},
      setOptions: () => {},
    };
    const Screen = load();
    const Stack = () => {
      const [, tick] = mockReact.useReducer((n) => n + 1, 0);
      rerender = tick;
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
  /** Buttons whose testID starts with `start` and can be pressed. */
  buttons: (start) => phone.all((props) => String(props.testID || '').startsWith(start) && typeof props.onPress === 'function' && !props.disabled),
  text() {
    return phone
      .all((_props, n) => typeof n.type === 'string' && n.type === 'Text')
      .map((n) => n.children.map((child) => (typeof child === 'string' || typeof child === 'number' ? child : '')).join(''))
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
      await phone.pause(20);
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
  async tap(node) {
    await act(async () => {
      node.props.onPress();
    });
  },
  async close() {
    await act(async () => phone.screen?.unmount());
    phone.screen = null;
    Object.assign(mockPhone, { sent: [], heard: [] });
  },
};

module.exports = { phone, act };
