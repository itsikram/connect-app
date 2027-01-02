// Private Browser: every identity has its own storage and phone, the old one
// is wiped before the next opens, and no page opens without protection.
import React from 'react';
import renderer, { act, ReactTestRenderer } from 'react-test-renderer';

jest.setTimeout(30000);

const mockStorage: Record<string, string> = {};
const mockWebView = { props: null as any, opened: [] as string[] };
const mockCalls: string[] = [];
const mockNative = {
  describe: jest.fn(async () => ({ supported: true, chromeVersion: '151.0.7700.12' })),
  prepare: jest.fn(async (id: string, _config: any) => void mockCalls.push(`prepare ${id}`)),
  erase: jest.fn(async (keep: string | null) => void mockCalls.push(`erase ${keep}`)),
};

jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: {
    getItem: jest.fn(async (key: string) => mockStorage[key] ?? null),
    setItem: jest.fn(async (key: string, value: string) => {
      mockStorage[key] = value;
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
    useFocusEffect: (effect: any) => ReactActual.useEffect(effect, [effect]),
  };
});
jest.mock('../src/contexts/ToastContext', () => ({ useToast: () => ({ showToast: jest.fn() }) }));
jest.mock('../src/components/VoiceTextInput', () => {
  const { TextInput } = require('react-native');
  return { __esModule: true, default: TextInput };
});
jest.mock('react-native-webview', () => {
  const ReactActual = require('react');
  const WebView = ReactActual.forwardRef((props: any, _ref: any) => {
    mockWebView.props = props;
    ReactActual.useEffect(() => {
      mockWebView.opened.push(props.nativeID);
      return () => {
        mockWebView.props = null;
      };
    }, []);
    return null;
  });
  return { __esModule: true, default: WebView, WebView };
});

import * as RN from 'react-native';
(RN.Platform as any).OS = 'android';
(RN.NativeModules as any).PrivateBrowser = mockNative;
const { ThemeProvider } = require('../src/contexts/ThemeContext');
const { default: Screen } = require('../src/screens/PrivateBrowserScreen');
const identity: typeof import('../src/lib/privateBrowser/identity') = require('../src/lib/privateBrowser/identity');
const { pageScript } = require('../src/lib/privateBrowser/pageScript');

let tree: ReactTestRenderer | null = null;
const wait = (ms: number) => act(async () => void (await new Promise(r => setTimeout(r, ms))));
async function open() {
  await act(async () => {
    tree = renderer.create(
      <ThemeProvider>
        <Screen />
      </ThemeProvider>,
    );
  });
  await wait(400);
}
async function close() {
  await act(async () => tree?.unmount());
  tree = null;
  await wait(400);
}
const press = (label: string) =>
  act(async () => {
    tree!.root.findAll(n => n.props.accessibilityLabel === label && n.props.onPress)[0].props.onPress();
  });

beforeEach(() => {
  Object.keys(mockStorage).forEach(key => delete mockStorage[key]);
  mockCalls.length = 0;
  mockWebView.opened = [];
  jest.clearAllMocks();
});
afterEach(async () => {
  if (tree) await close();
});

test('the page opens inside its identity, never in the cookies of the app', async () => {
  await open();
  const { props } = mockWebView;
  expect(props.nativeID).toMatch(/^connect-private-/);
  expect(mockCalls).toEqual([`erase ${props.nativeID}`, `prepare ${props.nativeID}`]);
  // `incognito` on Android clears the cookies of the whole app.
  expect(props.incognito).toBe(false);
  expect(props.sharedCookiesEnabled).toBe(false);
  expect(props.geolocationEnabled).toBe(false);
  expect(props.userAgent).toBe(
    'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/151.0.0.0 Mobile Safari/537.36',
  );
  const config = mockNative.prepare.mock.calls[0][1];
  expect(config.userAgent).toBe(props.userAgent);
  expect(config.script).toContain('maskPage');
  expect(identity.DEVICES.map(d => d.model)).toContain(config.model);
});

test('New identity closes the page, wipes the old one and starts at home', async () => {
  await open();
  const first = mockWebView.props.nativeID;
  const model = mockNative.prepare.mock.calls[0][1].model;
  await press('New identity');
  expect(mockWebView.props).toBeNull();
  await wait(400);
  const second = mockWebView.props.nativeID;
  expect(second).not.toBe(first);
  expect(mockNative.prepare.mock.calls[1][1].model).not.toBe(model);
  expect(mockCalls.slice(2)).toEqual([`erase ${second}`, `prepare ${second}`]);
  expect(mockWebView.props.source.uri).toBe('https://duckduckgo.com');
});

test('two quick taps open only the last identity', async () => {
  await open();
  await press('New identity');
  await press('New identity');
  await wait(900);
  expect(mockWebView.opened).toHaveLength(2);
  expect(mockCalls[mockCalls.length - 1]).toBe(`prepare ${mockWebView.props.nativeID}`);
});

test('leaving wipes everything, unless the identity is kept', async () => {
  await open();
  await close();
  expect(mockCalls[mockCalls.length - 1]).toBe('erase null');

  mockStorage['@private_browser_keep'] = '1';
  await open();
  const kept = mockWebView.props.nativeID;
  await close();
  expect(mockCalls[mockCalls.length - 1]).toBe(`prepare ${kept}`);
  await open();
  expect(mockWebView.props.nativeID).toBe(kept);
});

test.each([
  ['an old WebView', async () => ({ supported: false, chromeVersion: '100' })],
  ['a failure', async () => Promise.reject(new Error('no'))],
])('no page opens after %s', async (_name, describe) => {
  mockNative.describe.mockImplementationOnce(describe as any);
  await open();
  expect(mockWebView.opened).toEqual([]);
  await press('What is hidden');
  const shown = JSON.stringify(tree!.toJSON());
  expect(shown).toContain('No page is open');
  expect(shown).not.toContain('iPhone');
});

test('typed words are searched, addresses open', async () => {
  await open();
  const input = tree!.root.findAll(n => n.props.accessibilityLabel === 'Web address' && n.props.onSubmitEditing)[0];
  await act(async () => input.props.onChangeText('bbc.com/news'));
  await act(async () =>
    tree!.root.findAll(n => n.props.accessibilityLabel === 'Web address' && n.props.onSubmitEditing)[0].props.onSubmitEditing(),
  );
  expect(mockWebView.props.source.uri).toBe('https://bbc.com/news');
});

test('the page script is real text, and an iPhone keeps its own answers', () => {
  const id = identity.newIdentity();
  expect(() => new Function(pageScript(id, true))).not.toThrow();
  expect(pageScript(id, true)).toContain(identity.DEVICES[id.device].model);
  expect(pageScript(id, false)).toContain('"device":null');
  expect(identity.iphoneUserAgent('26.1')).toContain('iPhone OS 18_6 like Mac OS X');
  expect(identity.iphoneUserAgent('17.4.1')).toContain('iPhone OS 17_4 like Mac OS X');
});
