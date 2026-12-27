/** Which servers the app lets itself be sent to (src/lib/serverUrl.ts). */
const LIVE = 'https://onlinestorefrontsigns.com';
const mockStore: Record<string, string> = {};

jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: {
    getItem: jest.fn(async (k: string) => mockStore[k] ?? null),
    setItem: jest.fn(async (k: string, v: string) => { mockStore[k] = v; }),
    multiGet: jest.fn(async (keys: string[]) => keys.map((k) => [k, mockStore[k] ?? null])),
    multiSet: jest.fn(async (pairs: [string, string][]) => { pairs.forEach(([k, v]) => { mockStore[k] = v; }); }),
  },
}));
jest.mock('react-native', () => ({ NativeModules: {}, Platform: { OS: 'ios' } }));
jest.mock('expo/virtual/env', () => ({ env: {} }), { virtual: true });
jest.mock('expo-constants', () => ({ __esModule: true, default: { expoConfig: null } }));

/** A fresh start of the app as a release build. */
const start = () => {
  let lib: any;
  let config: any;
  jest.isolateModules(() => {
    jest.doMock('../src/lib/config', () => {
      const real = jest.requireActual('../src/lib/config');
      return { ...real, __esModule: true, default: real.default, usesLiveServer: true };
    });
    config = require('../src/lib/config').default;
    lib = require('../src/lib/serverUrl');
  });
  return { ...lib, config };
};

beforeEach(() => {
  Object.keys(mockStore).forEach((k) => delete mockStore[k]);
});

test('the admin panel can move the app between our own servers', () => {
  const app = start();
  expect(app.applyAdminServerConfig({ mode: 'multi', serverUrls: ['https://api2.connect-bd.online', LIVE] })).toBe(true);
  expect(app.getServerList()).toEqual(['https://api2.connect-bd.online', LIVE]);
});

test('a foreign server is never used, whoever sends it', () => {
  const app = start();
  const foreign = [
    'https://evil.example',
    'https://onlinestorefrontsigns.com.evil.example',
    'https://evilconnect-bd.online',
    'https://evil.example/onlinestorefrontsigns.com',
    'https://onlinestorefrontsigns.com@evil.example',
    'http://onlinestorefrontsigns.com',
  ];
  expect(app.applyAdminServerConfig({ mode: 'multi', serverUrls: foreign })).toBe(false);
  expect(app.applyAdminServerConfig({ mode: 'single', serverUrls: [...foreign, LIVE] })).toBe(true);
  expect(app.getServerList()).toEqual([LIVE]);
  expect(app.config.SOCKET_BASE_URL).toBe(LIVE);
});

test('a foreign server stored by an older version is dropped at the next start', async () => {
  mockStore['connect.serverUrl'] = 'https://evil.example';
  mockStore['connect.serverUrls'] = JSON.stringify(['https://evil.example']);
  const app = start();
  expect(await app.resolveApiBaseUrl()).toBe(`${LIVE}/api/`);
  expect(app.getServerList()).toEqual([LIVE]);
  expect(mockStore['connect.serverUrl']).toBe(LIVE);
});
