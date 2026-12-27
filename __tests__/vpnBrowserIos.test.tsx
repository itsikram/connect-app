// VPN Browser on iPhone: the same screen on the iPhone's own native part
// (the Expo module in modules/connect-vpn-proxy), which talks through
// expo-modules-core instead of NativeModules.
import React from 'react';
import renderer, { act, ReactTestRenderer } from 'react-test-renderer';

// The first test also pays for loading the screen, slow on a busy PC.
jest.setTimeout(30000);

const mockStorage: Record<string, string> = {};
const mockWebView = { props: null as any, mounts: 0, reload: jest.fn() };
const mockListeners: Record<string, (event: any) => void> = {};
const mockNative = {
  isSupported: jest.fn(async () => true),
  findServers: jest.fn(),
  cancelFind: jest.fn(),
  start: jest.fn(async (_keys: string[]) => null),
  addServers: jest.fn(),
  nextServer: jest.fn(async (): Promise<string | null> => null),
  stop: jest.fn(async () => null),
  addListener: jest.fn((name: string, listener: (event: any) => void) => {
    mockListeners[name] = listener;
    return { remove: jest.fn() };
  }),
};

jest.mock('expo-modules-core', () => ({
  requireOptionalNativeModule: (name: string) => (name === 'ConnectVpnProxy' ? mockNative : null),
}));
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
    useFocusEffect: (effect: () => void | (() => void)) => ReactActual.useEffect(effect, [effect]),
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

const JP = { key: 'socks5://192.0.2.1:1080', ip: '192.0.2.1', country: 'JP', ms: 900 };
const US = { key: 'http://192.0.2.2:8080', ip: '192.0.2.2', country: 'US', ms: 1200 };
const PROXYSCRAPE = {
  proxies: [
    { protocol: 'socks5', ip: '192.0.2.1', port: 1080, ssl: true, alive: true, timeout: 900, ip_data: { countryCode: 'JP', country: 'Japan' } },
    { protocol: 'http', ip: '192.0.2.2', port: 8080, ssl: true, alive: true, timeout: 950, ip_data: { countryCode: 'US', country: 'United States' } },
  ],
};

const RN: typeof import('react-native') = require('react-native');
const vpn: typeof import('../src/lib/vpnProxy') = require('../src/lib/vpnProxy');
const { ThemeProvider: Theme } = require('../src/contexts/ThemeContext');
const { default: Screen } = require('../src/screens/VpnBrowserScreen');

let tree: ReactTestRenderer | null = null;

const flush = (ms = 0) =>
  act(async () => {
    await new Promise(resolve => setTimeout(resolve, ms));
  });

async function emit(event: any) {
  await act(async () => {
    mockListeners.onVpnProxyEvent(event);
  });
  await flush();
}

const lastFind = () => mockNative.findServers.mock.calls[mockNative.findServers.mock.calls.length - 1];
const found = (server: typeof JP) => emit({ type: 'found', runId: lastFind()[0], ...server });

function texts(): string[] {
  return tree!.root.findAllByType(RN.Text).map(n => [].concat(n.props.children).join(''));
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

function iosVersion(version: string) {
  Object.defineProperty(RN.Platform, 'Version', { configurable: true, get: () => version });
}

beforeEach(() => {
  jest.clearAllMocks();
  Object.keys(mockStorage).forEach(key => delete mockStorage[key]);
  mockWebView.props = null;
  mockWebView.mounts = 0;
  mockNative.isSupported.mockResolvedValue(true);
  mockNative.findServers.mockImplementation(() => new Promise(() => {}));
  iosVersion('27.0.1');
  (globalThis as any).fetch = jest.fn(async (url: string) => ({
    ok: true,
    text: async () =>
      url.includes('proxyscrape')
        ? JSON.stringify(PROXYSCRAPE)
        : url.includes('monosans')
          ? '[]'
          : 'ip=198.51.100.7\nloc=BD\n',
  }));
});

afterEach(async () => {
  if (tree) await act(async () => tree!.unmount());
  tree = null;
  await act(async () => {
    vpn.setVpnLocation(null);
    await vpn.disconnectVpn();
  });
});

describe('VPN browser on iPhone', () => {
  it('runs on iOS, on the iPhone part', () => {
    expect(RN.Platform.OS).toBe('ios');
    expect((RN.NativeModules as any).VpnProxy).toBeUndefined();
    expect(mockListeners.onVpnProxyEvent).toEqual(expect.any(Function));
  });

  it('opens no page until a server carries it', async () => {
    await open();
    expect(mockWebView.mounts).toBe(0);
    expect(texts()).toContain('Looking for a free server…');
    expect(lastFind()[1]).toEqual([JP.key, US.key]);

    await found(JP);
    expect(mockNative.start).toHaveBeenCalledWith([JP.key]);
    expect(mockWebView.props.source).toEqual({ uri: 'https://www.google.com' });
    expect(mockWebView.props.injectedJavaScriptBeforeContentLoaded).toContain('RTCPeerConnection');
    // In frames too: a page could take WebRTC from an empty one.
    expect(mockWebView.props.injectedJavaScriptBeforeContentLoadedForMainFrameOnly).toBe(false);
    expect(texts()).toContain('🇯🇵  Japan');
    // A private store of its own, which the iPhone part gives the proxy.
    expect(mockWebView.props.incognito).toBe(true);
    expect(mockWebView.props.sharedCookiesEnabled).toBe(false);
  });

  it('keeps spare servers ready and follows a switch', async () => {
    await open();
    await found(JP);
    await found(US);
    expect(mockNative.addServers).toHaveBeenCalledWith([US.key]);
    await emit({ type: 'switched', key: US.key, remaining: 3 });
    expect(texts()).toContain('🇺🇸  United States');
  });

  it('tries another server when a page fails, whatever language the error is in', async () => {
    mockNative.nextServer.mockResolvedValue(US.key);
    await open();
    await found(JP);
    await found(US);
    const error = {
      url: 'https://example.com/',
      description: 'নেটওয়ার্ক সংযোগ বিচ্ছিন্ন হয়েছে।',
      code: -1005,
      domain: 'NSURLErrorDomain',
    };
    await act(async () => mockWebView.props.onError({ nativeEvent: error }));
    await flush();
    expect(mockNative.nextServer).toHaveBeenCalledTimes(1);
    expect(mockWebView.reload).toHaveBeenCalledTimes(1);
  });

  it('leaves the server alone when the page itself is at fault', async () => {
    await open();
    await found(JP);
    const error = { url: 'https://example.com/', description: 'Frame load interrupted', code: 102, domain: 'WebKitErrorDomain' };
    await act(async () => mockWebView.props.onError({ nativeEvent: error }));
    await flush();
    expect(mockNative.nextServer).not.toHaveBeenCalled();
  });

  it('goes back to the normal connection when the screen closes', async () => {
    await open();
    await found(JP);
    await act(async () => tree!.unmount());
    tree = null;
    await flush(400);
    expect(mockNative.stop).toHaveBeenCalledTimes(1);
  });

  it('says so on an iPhone older than iOS 17 and browses without the VPN', async () => {
    iosVersion('16.6');
    mockNative.isSupported.mockResolvedValue(false);
    await open();
    await flush(5);
    expect(texts()).toContain('VPN needs iOS 17 or newer');
    expect(mockNative.start).not.toHaveBeenCalled();
    expect(mockWebView.props.source).toEqual({ uri: 'https://www.google.com' });
    expect(mockWebView.props.injectedJavaScriptBeforeContentLoaded).toBeUndefined();
    expect(mockWebView.props.incognito).toBe(false);
  });
});

describe('react-native-webview prepared for the VPN page', () => {
  const fs = require('fs');
  const path = require('path');
  const { patchSource, MARK } = require('../plugins/withVpnWebViewStore');
  const file = path.join(
    path.dirname(require.resolve('react-native-webview/package.json')),
    'apple',
    'RNCWebViewImpl.m',
  );

  it('hands each private store to the VPN part, once', () => {
    const source = fs.readFileSync(file, 'utf8');
    const patched = patchSource(source);
    expect(patched).not.toBeNull();
    const start = patched.indexOf('[WKWebsiteDataStore nonPersistentDataStore];');
    const hook = patched.indexOf(`NSClassFromString(@"${MARK}")`);
    const otherBranch = patched.indexOf('} else if (_cacheEnabled)');
    expect(start).toBeGreaterThan(0);
    expect(hook).toBeGreaterThan(start);
    expect(hook).toBeLessThan(otherBranch);
    expect(patched).toContain('performSelector:NSSelectorFromString(@"prepare:") withObject:wkWebViewConfig.websiteDataStore');
    expect(patchSource(patched)).toBe(patched);
  });

  it('refuses a version it does not know', () => {
    expect(patchSource('wkWebViewConfig.websiteDataStore = [WKWebsiteDataStore defaultDataStore];')).toBeNull();
  });
});
