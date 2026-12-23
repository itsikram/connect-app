// VPN Browser: free proxies found on the phone, and no page outside them.
import React from 'react';
import renderer, { act, ReactTestRenderer } from 'react-test-renderer';

// The first test also pays for loading the screen, slow on a busy PC.
jest.setTimeout(30000);

const mockStorage: Record<string, string> = {};
const mockWebView = { props: null as any, mounts: 0, reload: jest.fn() };
const mockNative = {
  isSupported: jest.fn(async () => true),
  findServers: jest.fn(),
  cancelFind: jest.fn(),
  start: jest.fn(async (_keys: string[]) => null),
  addServers: jest.fn(),
  nextServer: jest.fn(async (): Promise<string | null> => null),
  stop: jest.fn(async () => null),
};
const mockFocus = new Set<(focused: boolean) => void>();
const setFocus = (focused: boolean) =>
  act(async () => mockFocus.forEach(change => change(focused)));

jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: {
    getItem: jest.fn(async (key: string) => mockStorage[key] ?? null),
    setItem: jest.fn(async (key: string, value: string) => {
      mockStorage[key] = value;
    }),
    removeItem: jest.fn(async (key: string) => {
      delete mockStorage[key];
    }),
  },
}));
jest.mock('react-native-safe-area-context', () =>
  require('react-native-safe-area-context/jest/mock').default,
);
jest.mock('react-native-vector-icons/MaterialIcons', () => 'Icon', { virtual: true });
jest.mock('expo-clipboard', () => ({ setStringAsync: jest.fn(async () => true) }));
jest.mock('@react-navigation/native', () => {
  const ReactActual = require('react');
  return {
    useNavigation: () => ({ canGoBack: () => true, goBack: jest.fn(), navigate: jest.fn() }),
    // Focus can be taken away and given back, like another screen on top.
    useFocusEffect: (effect: () => void | (() => void)) => {
      const [focused, setFocused] = ReactActual.useState(true);
      ReactActual.useEffect(() => {
        mockFocus.add(setFocused);
        return () => mockFocus.delete(setFocused);
      }, []);
      ReactActual.useEffect(() => (focused ? effect() : undefined), [effect, focused]);
    },
  };
});
jest.mock('../src/contexts/ToastContext', () => ({ useToast: () => ({ showToast: jest.fn() }) }));
jest.mock('../src/components/VoiceTextInput', () => {
  const { TextInput } = require('react-native');
  return { __esModule: true, default: TextInput };
});
jest.mock('react-native-webview', () => {
  const ReactActual = require('react');
  const WebView = ReactActual.forwardRef((props: any, ref: any) => {
    mockWebView.props = props;
    ReactActual.useImperativeHandle(ref, () => ({
      reload: mockWebView.reload,
      goBack: jest.fn(),
      goForward: jest.fn(),
      injectJavaScript: jest.fn(),
    }));
    ReactActual.useEffect(() => {
      mockWebView.mounts += 1;
      return () => {
        mockWebView.props = null;
      };
    }, []);
    return null;
  });
  return { __esModule: true, default: WebView, WebView };
});

const DE = { key: 'socks5://192.0.2.1:1080', ip: '192.0.2.1', country: 'DE', ms: 900 };
const US = { key: 'http://192.0.2.2:8080', ip: '192.0.2.2', country: 'US', ms: 1200 };

const PROXYSCRAPE = {
  proxies: [
    { protocol: 'socks5', ip: '192.0.2.1', port: 1080, ssl: true, alive: true, timeout: 900, ip_data: { countryCode: 'DE', country: 'Germany' } },
    { protocol: 'http', ip: '192.0.2.9', port: 80, ssl: false, alive: true, timeout: 10, ip_data: { countryCode: 'DE', country: 'Germany' } },
    { protocol: 'socks4', ip: '192.0.2.8', port: 80, ssl: true, alive: true, timeout: 10, ip_data: { countryCode: 'FR', country: 'France' } },
  ],
};
const MONOSANS = [
  { protocol: 'http', host: '192.0.2.2', port: 8080, username: null, timeout: 0.2, geolocation: { country: { iso_code: 'US', names: { en: 'United States' } } } },
  { protocol: 'http', host: '192.0.2.3', port: 8080, username: 'someone', timeout: 0.1, geolocation: null },
];

// The module reads NativeModules once, so the fake goes in before it loads.
const RN: typeof import('react-native') = require('react-native');
(RN.NativeModules as any).VpnProxy = mockNative;
const emitter = RN.DeviceEventEmitter as any;
const vpn: typeof import('../src/lib/vpnProxy') = require('../src/lib/vpnProxy');
const { ThemeProvider: Theme } = require('../src/contexts/ThemeContext');
const { default: Screen, isConnectionError, isInsecurePageError } = require('../src/screens/VpnBrowserScreen');
const { default: GlassSwitch } = require('../src/components/glass/GlassSwitch');

let finishFind: (count: number) => void = () => {};
let tree: ReactTestRenderer | null = null;

const flush = (ms = 0) =>
  act(async () => {
    await new Promise(resolve => setTimeout(resolve, ms));
  });

async function emit(event: any) {
  await act(async () => {
    emitter.emit('vpnProxyEvent', event);
  });
  await flush();
}

const lastFind = () => mockNative.findServers.mock.calls[mockNative.findServers.mock.calls.length - 1];
const found = (server: typeof DE) => emit({ type: 'found', runId: lastFind()[0], ...server });

function texts(): string[] {
  return tree!.root.findAllByType(RN.Text).map(n => [].concat(n.props.children).join(''));
}

async function press(label: string) {
  await act(async () => {
    tree!.root
      .find(n => n.type === (RN.TouchableOpacity as any) && n.props.accessibilityLabel === label)
      .props.onPress();
  });
  await flush();
}

async function open() {
  await act(async () => {
    tree = renderer.create(
      <Theme>
        <Screen />
      </Theme>,
    );
  });
  await flush(5);
}

beforeEach(() => {
  jest.clearAllMocks();
  Object.keys(mockStorage).forEach(key => delete mockStorage[key]);
  mockWebView.props = null;
  mockWebView.mounts = 0;
  mockNative.findServers.mockImplementation(
    () => new Promise(resolve => {
      finishFind = resolve;
    }),
  );
  (globalThis as any).fetch = jest.fn(async (url: string) => ({
    ok: true,
    text: async () =>
      url.includes('proxyscrape')
        ? JSON.stringify(PROXYSCRAPE)
        : url.includes('monosans')
          ? JSON.stringify(MONOSANS)
          : 'ip=198.51.100.7\nloc=BD\n',
  }));
});

afterEach(async () => {
  if (tree) await act(async () => tree!.unmount());
  tree = null;
  // Back to a fresh start: off, any country.
  await act(async () => {
    vpn.setVpnLocation(null);
    await vpn.disconnectVpn();
  });
});

describe('proxy lists', () => {
  it('keeps only usable proxies, quickest first', async () => {
    await open();
    expect(lastFind()[1]).toEqual([US.key, DE.key]);
    // Servers in the user's own country are left out of "Fastest".
    expect(lastFind()[2]).toMatchObject({ country: null, avoid: 'BD' });
    expect(vpn.getVpnState().locations.map(l => l.name).sort()).toEqual(['Germany', 'United States']);
  });

  it('survives lists that are down or changed shape', () => {
    expect(vpn.parseProxyScrape({ error: 'x' })).toEqual([]);
    expect(vpn.parseProxyScrape(null)).toEqual([]);
    expect(vpn.parseMonosans({})).toEqual([]);
    expect(vpn.parseMonosans([null, {}])).toEqual([]);
  });

  it('shows flags from country codes', () => {
    expect(vpn.flagOf('DE')).toBe('🇩🇪');
    expect(vpn.flagOf('?')).toBe('🌐');
  });
});

describe('VPN browser screen', () => {
  it('opens no page until a server carries it', async () => {
    await open();
    expect(mockWebView.mounts).toBe(0);
    expect(texts()).toContain('Looking for a free server…');

    await found(DE);
    expect(mockNative.start).toHaveBeenCalledWith([DE.key]);
    expect(mockWebView.props.source).toEqual({ uri: 'https://www.google.com' });
    expect(mockWebView.props.geolocationEnabled).toBe(false);
    expect(mockWebView.props.injectedJavaScriptBeforeContentLoaded).toContain('RTCPeerConnection');
    expect(texts()).toContain('🇩🇪  Germany');
  });

  it('keeps spare servers ready and follows a switch', async () => {
    await open();
    await found(DE);
    await found(US);
    expect(mockNative.start).toHaveBeenCalledTimes(1);
    expect(mockNative.addServers).toHaveBeenCalledWith([US.key]);
    await emit({ type: 'switched', key: US.key, remaining: 3 });
    expect(texts()).toContain('🇺🇸  United States');
    expect(mockWebView.mounts).toBe(1);
  });

  it('looks again, with the page kept off the normal connection, when every server died', async () => {
    await open();
    await found(DE);
    const now = jest.spyOn(Date, 'now').mockReturnValue(Date.now() + 60000);
    await emit({ type: 'exhausted' });
    expect(vpn.getVpnState()).toMatchObject({ status: 'finding', active: true });
    expect(mockNative.stop).not.toHaveBeenCalled();
    now.mockRestore();
  });

  it('closes the page before WebViews go back to the normal connection', async () => {
    let pageOpenAtStop: boolean | null = null;
    mockNative.stop.mockImplementationOnce(async () => {
      pageOpenAtStop = mockWebView.props !== null;
      return null;
    });
    await open();
    await found(DE);
    expect(mockWebView.props).not.toBeNull();
    await setFocus(false);
    await flush(400);
    expect(mockNative.stop).toHaveBeenCalledTimes(1);
    expect(pageOpenAtStop).toBe(false);

    // Back again: a new server first, then the page.
    await setFocus(true);
    await flush();
    expect(mockWebView.props).toBeNull();
    await found(US);
    expect(mockWebView.props).not.toBeNull();
  });

  it('does not show the page while the proxy is still being removed', async () => {
    let stopped: () => void = () => {};
    mockNative.stop.mockImplementationOnce(() => new Promise(resolve => { stopped = () => resolve(null); }));
    await open();
    await found(DE);
    await press('VPN: 🇩🇪  Germany');
    await act(async () => {
      tree!.root.findByType(GlassSwitch).props.onValueChange(false);
    });
    await flush();
    expect(mockWebView.props).toBeNull();
    await act(async () => stopped());
    expect(mockWebView.props).not.toBeNull();
    expect(mockWebView.props.geolocationEnabled).toBe(true);
    expect(texts()).toContain('VPN is off');
  });

  it('tries another server once when a page fails, then shows the choice', async () => {
    mockNative.nextServer.mockResolvedValue(US.key);
    await open();
    await found(DE);
    await found(US);
    const error = { url: 'https://example.com/', description: 'net::ERR_CONNECTION_CLOSED', code: -6 };
    await act(async () => mockWebView.props.onError({ nativeEvent: error }));
    await flush();
    expect(mockNative.nextServer).toHaveBeenCalledTimes(1);
    expect(mockWebView.reload).toHaveBeenCalledTimes(1);
    await act(async () => mockWebView.props.onError({ nativeEvent: error }));
    await flush();
    expect(mockNative.nextServer).toHaveBeenCalledTimes(1);
  });

  it('says it is trying again while every server is dead, then reloads once', async () => {
    mockNative.nextServer.mockResolvedValue(null);
    await open();
    await found(DE);
    const error = { url: 'https://example.com/', description: 'net::ERR_CONNECTION_CLOSED', code: -6 };
    // No spare server: this starts a new search.
    await act(async () => mockWebView.props.onError({ nativeEvent: error }));
    await flush();
    const page = () => JSON.stringify(mockWebView.props.renderError('', -6, error.description).props);
    expect(JSON.parse(page())).toMatchObject({ finding: true });
    expect(mockWebView.reload).not.toHaveBeenCalled();
    await found(US);
    await flush(150);
    expect(JSON.parse(page())).toMatchObject({ finding: false });
    expect(mockWebView.reload).toHaveBeenCalledTimes(1);
  });

  it('reloads a failed page after the app itself found new servers', async () => {
    await open();
    await found(DE);
    const now = jest.spyOn(Date, 'now').mockReturnValue(Date.now() + 60000);
    await emit({ type: 'exhausted' });
    now.mockRestore();
    const error = { url: 'https://example.com/', description: 'net::ERR_TUNNEL_CONNECTION_FAILED', code: -6 };
    await act(async () => mockWebView.props.onError({ nativeEvent: error }));
    await found(US);
    await flush(150);
    expect(mockWebView.reload).toHaveBeenCalledTimes(1);
  });

  it('names a country the lists leave out', async () => {
    await open();
    await found({ ...DE, country: 'BE' });
    expect(texts()).toContain('🇧🇪  Belgium');
  });

  it('offers a way on when no server works', async () => {
    await open();
    await act(async () => finishFind(0));
    await flush();
    expect(texts()).toContain('No free server answered');
    expect(mockWebView.mounts).toBe(0);
    await press('Browse without VPN');
    expect(mockWebView.props).not.toBeNull();
    expect(mockStorage['@vpn_browser_enabled']).toBe('0');
  });

  it('searches only the chosen country', async () => {
    await open();
    await found(US);
    await press('VPN: 🇺🇸  United States');
    await press('Germany');
    expect(lastFind()[1]).toEqual([DE.key]);
    expect(lastFind()[2]).toMatchObject({ country: 'DE', avoid: null });
    expect(mockStorage['@vpn_browser_location']).toBe('DE');
  });

  it('ignores servers from a search that was replaced', async () => {
    await open();
    const oldRun = lastFind()[0];
    await act(async () => {
      vpn.setVpnLocation('DE');
      vpn.connectVpn({ restart: true });
    });
    await flush(5);
    await emit({ type: 'found', runId: oldRun, ...US });
    expect(mockNative.start).not.toHaveBeenCalled();
  });

  it('tries servers that worked before first', async () => {
    mockStorage['@vpn_browser_good_servers'] = JSON.stringify([
      { key: DE.key, country: 'DE', at: Date.now() },
      { key: 'http://192.0.2.77:1', country: 'FR', at: Date.now() - 48 * 3600 * 1000 },
    ]);
    await open();
    expect(lastFind()[1]).toEqual([DE.key, US.key]);
  });
});

describe('isConnectionError', () => {
  it.each([
    ['net::ERR_CONNECTION_CLOSED', true],
    ['net::ERR_TUNNEL_CONNECTION_FAILED', true],
    ['net::ERR_PROXY_CONNECTION_FAILED', true],
    ['SSL error: The certificate authority is not trusted', true],
    ['net::ERR_CLEARTEXT_NOT_PERMITTED', false],
    ['net::ERR_UNKNOWN_URL_SCHEME', false],
  ])('%s → %s', (text, expected) => {
    expect(isConnectionError(text)).toBe(expected);
  });

  // The iPhone words an error in the phone's language; its number decides.
  it.each([
    ['La connexion réseau a été perdue.', -1005, 'NSURLErrorDomain', true],
    ['An SSL error has occurred and a secure connection to the server cannot be made.', -1200, 'NSURLErrorDomain', true],
    ['The request timed out.', -1001, 'NSURLErrorDomain', true],
    ['Could not connect to the server.', -1004, 'NSURLErrorDomain', true],
    ['The operation couldn’t be completed.', 310, 'kCFErrorDomainCFNetwork', true],
    ['The Internet connection appears to be offline.', -1009, 'NSURLErrorDomain', false],
    ['unsupported URL', -1002, 'NSURLErrorDomain', false],
    ['Frame load interrupted', 102, 'WebKitErrorDomain', false],
  ])('iPhone: %s (%s) → %s', (text, code, domain, expected) => {
    expect(isConnectionError(text, code, domain)).toBe(expected);
  });

  it('knows a page without a secure version on both phones', () => {
    expect(isInsecurePageError('net::ERR_CLEARTEXT_NOT_PERMITTED', -1)).toBe(true);
    expect(isInsecurePageError('App Transport Security…', -1022, 'NSURLErrorDomain')).toBe(true);
    expect(isConnectionError('App Transport Security…', -1022, 'NSURLErrorDomain')).toBe(false);
    expect(isInsecurePageError('The network connection was lost.', -1005, 'NSURLErrorDomain')).toBe(false);
  });
});
