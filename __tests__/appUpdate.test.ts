// Auto-update decisions in src/hooks/useAutoUpdate.ts, with the native
// update module, the API and the network faked.

jest.mock('@react-native-async-storage/async-storage', () => {
  let store: Record<string, string> = {};
  return {
    __esModule: true,
    default: {
      getItem: jest.fn(async (k: string) => (k in store ? store[k] : null)),
      setItem: jest.fn(async (k: string, v: string) => {
        store[k] = v;
      }),
      __reset: () => {
        store = {};
      },
    },
  };
});

let mockNetType = 'wifi';
jest.mock('@react-native-community/netinfo', () => ({
  __esModule: true,
  default: {
    fetch: jest.fn(async () => ({ type: mockNetType })),
    addEventListener: jest.fn(() => () => {}),
  },
}));

const mockApiGet = jest.fn();
jest.mock('../src/lib/api', () => ({ __esModule: true, default: { get: (...a: any[]) => mockApiGet(...a) } }));

jest.mock('../src/lib/serverUrl', () => ({
  resolveApiBaseUrl: async () => 'https://server.test/api',
}));

const noUpdate = { readyVersion: null, silent: true, refused: null, refusedReason: null };
const mockNative = {
  installed: '2.1.9',
  canInstall: true,
  status: { ...noUpdate } as Record<string, any>,
  onStatus: (_status: string, _message?: string) => {},
  downloadAndInstall: jest.fn(async () => true),
  downloadInBackground: jest.fn(async () => true),
  configure: jest.fn(async () => true),
};
jest.mock('../src/lib/appUpdate', () => {
  const actual = jest.requireActual('../src/lib/appUpdate');
  return {
    ...actual,
    isAppUpdateSupported: () => true,
    getInstalledVersion: async () => mockNative.installed,
    canInstallPackages: async () => mockNative.canInstall,
    openInstallPermissionSettings: async () => true,
    downloadAndInstall: (...a: any[]) => (mockNative.downloadAndInstall as any)(...a),
    downloadInBackground: () => mockNative.downloadInBackground(),
    configureAutoUpdate: (...a: any[]) => (mockNative.configure as any)(...a),
    getUpdateStatus: async () => mockNative.status,
    addProgressListener: () => () => {},
    addStatusListener: (cb: any) => {
      mockNative.onStatus = cb;
      return () => {};
    },
  };
});

type Mod = typeof import('../src/hooks/useAutoUpdate');

// The React and renderer that belong to the module loaded last.
let React: any;
let renderer: any;

const load = (): Mod => {
  let mod: Mod;
  jest.isolateModules(() => {
    React = require('react');
    renderer = require('react-test-renderer');
    mod = require('../src/hooks/useAutoUpdate');
  });
  return mod!;
};

const config = (appVersion: string) => ({
  data: { appVersion, apkUrl: 'https://example.test/Connect.apk' },
});

const flush = () => new Promise(resolve => setTimeout(resolve, 0));

const stateOf = (mod: Mod) => mod.getAppUpdateState();

beforeEach(() => {
  require('@react-native-async-storage/async-storage').default.__reset();
  mockApiGet.mockReset();
  mockNative.installed = '2.1.9';
  mockNative.canInstall = true;
  mockNative.status = { ...noUpdate };
  mockNative.downloadAndInstall.mockClear();
  mockNative.downloadInBackground.mockClear();
  mockNative.configure.mockClear();
  mockNetType = 'wifi';
});

test('reports up to date when the server version is not newer', async () => {
  const mod = load();
  mockApiGet.mockResolvedValue(config('2.1.9'));
  await mod.checkForUpdatesNow();
  const s = stateOf(mod);
  expect(s.check).toBe('up_to_date');
  expect(s.latestVersion).toBe('2.1.9');
  expect(s.lastCheckedAt).toBeGreaterThan(0);
  expect(mockNative.downloadAndInstall).not.toHaveBeenCalled();
});

test('downloads a newer version quietly by default', async () => {
  const mod = load();
  mockApiGet.mockResolvedValue(config('2.2.0'));
  await mod.checkForUpdatesNow();
  await flush();
  expect(mockNative.configure).toHaveBeenCalledWith('https://server.test/api', true, false);
  expect(mockNative.downloadInBackground).toHaveBeenCalledTimes(1);
  expect(mockNative.downloadAndInstall).not.toHaveBeenCalled();
  const s = stateOf(mod);
  expect(s.check).toBe('available');
  expect(s.visible).toBe(false);
});

test('leaves a downloaded update to Android when it installs without a tap', async () => {
  const mod = load();
  mockNative.status = { ...noUpdate, readyVersion: '2.2.0' };
  mockApiGet.mockResolvedValue(config('2.2.0'));
  await mod.checkForUpdatesNow();
  await flush();
  expect(mockNative.downloadInBackground).not.toHaveBeenCalled();
  expect(stateOf(mod)).toMatchObject({ ready: true, silent: true, visible: false });

  // "Install now" on the About screen still works.
  await mod.updateNow();
  await flush();
  expect(mockNative.downloadAndInstall).toHaveBeenCalledTimes(1);
});

test('asks to install a downloaded update when Android needs a tap', async () => {
  const mod = load();
  mockNative.status = { ...noUpdate, readyVersion: '2.2.0', silent: false };
  mockApiGet.mockResolvedValue(config('2.2.0'));
  await mod.checkForUpdatesNow();
  await flush();
  expect(stateOf(mod)).toMatchObject({ phase: 'ready', visible: true });
  expect(mockNative.downloadAndInstall).not.toHaveBeenCalled();
});

test('an older downloaded version is not offered', async () => {
  const mod = load();
  mockNative.status = { ...noUpdate, readyVersion: '2.2.0', silent: false };
  mockApiGet.mockResolvedValue(config('2.3.0'));
  await mod.checkForUpdatesNow();
  await flush();
  expect(stateOf(mod)).toMatchObject({ ready: false, visible: false });
  expect(mockNative.downloadInBackground).toHaveBeenCalledTimes(1);
});

test('explains an update that cannot be installed, and stops downloading it', async () => {
  const mod = load();
  mockNative.status = {
    ...noUpdate,
    refused: '2.2.0|https://example.test/Connect.apk',
    refusedReason: 'The signatures do not match the installed app',
  };
  mockApiGet.mockResolvedValue(config('2.2.0'));
  await mod.checkForUpdatesNow();
  await flush();
  expect(mockNative.downloadInBackground).not.toHaveBeenCalled();
  expect(stateOf(mod)).toMatchObject({ phase: 'failed', visible: true });
  expect(stateOf(mod).error).toMatch(/signed differently/);
});

test('an APK that is not newer counts as up to date', async () => {
  const mod = load();
  mockNative.status = {
    ...noUpdate,
    refused: '2.2.0|https://example.test/Connect.apk',
    refusedReason: 'not_newer',
  };
  mockApiGet.mockResolvedValue(config('2.2.0'));
  await mod.checkForUpdatesNow();
  await flush();
  expect(mockNative.downloadInBackground).not.toHaveBeenCalled();
  expect(stateOf(mod)).toMatchObject({ check: 'up_to_date', visible: false });
});

test('asks instead of downloading when automatic updates are off', async () => {
  const mod = load();
  await mod.setUpdatePrefs({ autoUpdate: false });
  mockApiGet.mockResolvedValue(config('2.2.0'));
  await mod.checkForUpdatesNow();
  await flush();
  expect(mockNative.downloadAndInstall).not.toHaveBeenCalled();
  const s = stateOf(mod);
  expect(s.visible).toBe(true);
  expect(s.phase).toBe('available');

  await mod.updateNow();
  await flush();
  expect(mockNative.downloadAndInstall).toHaveBeenCalledTimes(1);
});

test('waits for Wi-Fi when Wi-Fi only is on', async () => {
  const mod = load();
  await mod.setUpdatePrefs({ wifiOnly: true });
  mockNetType = 'cellular';
  mockApiGet.mockResolvedValue(config('2.2.0'));
  await mod.checkForUpdatesNow();
  await flush();
  expect(mockNative.downloadInBackground).not.toHaveBeenCalled();
  expect(stateOf(mod).check).toBe('available');
});

test('asks for the install permission while it downloads', async () => {
  const mod = load();
  mockNative.canInstall = false;
  mockApiGet.mockResolvedValue(config('2.2.0'));
  await mod.checkForUpdatesNow();
  await flush();
  expect(mockNative.downloadAndInstall).not.toHaveBeenCalled();
  expect(mockNative.downloadInBackground).toHaveBeenCalledTimes(1);
  expect(stateOf(mod)).toMatchObject({ phase: 'permission', visible: true });
});

test('explains a failed download', async () => {
  const mod = load();
  mockNative.downloadAndInstall.mockRejectedValueOnce(
    Object.assign(new Error('Download failed (HTTP 404)'), { code: 'update_error' }),
  );
  mockApiGet.mockResolvedValue(config('2.2.0'));
  await mod.checkForUpdatesNow();
  await flush();
  await mod.updateNow();
  await flush();
  const s = stateOf(mod);
  expect(s.phase).toBe('failed');
  expect(s.error).toMatch(/download failed/i);
});

test('shows a server error on a failed manual check', async () => {
  const mod = load();
  mockApiGet.mockRejectedValue(new Error('Network Error'));
  await mod.checkForUpdatesNow();
  const s = stateOf(mod);
  expect(s.check).toBe('error');
  expect(s.error).toMatch(/server/i);
});

test('saves the preferences', async () => {
  const mod = load();
  await mod.setUpdatePrefs({ autoUpdate: false, wifiOnly: true });
  await flush();
  // Android's own check is told too, or it would go on while the app is closed.
  expect(mockNative.configure).toHaveBeenLastCalledWith('https://server.test/api', false, true);
  const fresh = load();
  await flush();
  expect(stateOf(fresh).prefs).toEqual({ autoUpdate: false, wifiOnly: true });
});

test('asks the server again when Android finished a download', async () => {
  const mod = load();
  mockApiGet.mockResolvedValue(config('2.2.0'));
  let tree: any;
  await renderer.act(async () => {
    tree = renderer.create(React.createElement(() => (mod.useAutoUpdate(), null)));
    await flush();
  });
  expect(mockApiGet).toHaveBeenCalledTimes(1);

  // 2.3.0 was published meanwhile, and that is what Android downloaded.
  mockApiGet.mockResolvedValue(config('2.3.0'));
  mockNative.status = { ...noUpdate, readyVersion: '2.3.0' };
  await renderer.act(async () => {
    mockNative.onStatus('ready');
    await flush();
    await flush();
  });
  expect(mockApiGet).toHaveBeenCalledTimes(2);
  expect(stateOf(mod)).toMatchObject({ version: '2.3.0', ready: true });
  expect(mockNative.downloadInBackground).toHaveBeenCalledTimes(1);
  await renderer.act(async () => tree.unmount());
});

test('describeUpdateError explains common install failures', () => {
  const { describeUpdateError } = jest.requireActual('../src/lib/appUpdate');
  expect(
    describeUpdateError('INSTALL_FAILED_UPDATE_INCOMPATIBLE: signatures do not match', 5),
  ).toMatch(/signed differently/);
  expect(describeUpdateError(undefined, 6)).toMatch(/storage/i);
  expect(describeUpdateError('Install failed (3)', 3)).toMatch(/cancelled/);
  expect(describeUpdateError('INSTALL_FAILED_ABORTED: User rejected permissions', 3)).toMatch(/cancelled/);
  // Codes Android really uses: 3 for a Play Protect block, 7 for a phone that restricts installs.
  expect(
    describeUpdateError('INSTALL_FAILED_VERIFICATION_FAILURE: Install not allowed', 3),
  ).toMatch(/Play Protect.*download-app/);
  expect(
    describeUpdateError('INSTALL_FAILED_USER_RESTRICTED: Install canceled by user', 7),
  ).toMatch(/Play Protect/);
});
