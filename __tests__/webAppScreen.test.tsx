// Web app screens (YouTube, Facebook, Google apps, browser...): no header,
// a draggable Connect button opens a menu with page controls plus each
// screen's own shortcuts.
import React from 'react';
import renderer, { act, ReactTestInstance, ReactTestRenderer } from 'react-test-renderer';

const mockStorage: Record<string, string> = {};
const mockNavigation = {
  canGoBack: jest.fn(() => true),
  goBack: jest.fn(),
  navigate: jest.fn(),
  replace: jest.fn(),
};
const mockWebView = {
  props: null as any,
  goBack: jest.fn(),
  goForward: jest.fn(),
  reload: jest.fn(),
  injectJavaScript: jest.fn(),
};
const mockToast = jest.fn();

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
    useNavigation: () => mockNavigation,
    useFocusEffect: (effect: () => void | (() => void)) =>
      ReactActual.useEffect(effect, [effect]),
  };
});
jest.mock('../src/contexts/ToastContext', () => ({
  useToast: () => ({ showToast: mockToast }),
}));
jest.mock('../src/components/VoiceTextInput', () => {
  const { TextInput } = require('react-native');
  return { __esModule: true, default: TextInput };
});
jest.mock('../src/lib/ytDownload', () => ({
  extractYouTubeVideoId: (url: string) => /[?&]v=([\w-]{11})/.exec(url)?.[1] ?? null,
}));
jest.mock('../src/lib/ytDownloadManager', () => ({ isBackgroundDownloadActive: () => false }));
jest.mock('../src/components/YoutubeDownloadUI', () => ({
  YoutubeDownloadBanner: () => null,
  YoutubeDownloadSheet: (props: any) => {
    const { Text } = require('react-native');
    return props.visible ? <Text>download-sheet:{props.videoId}</Text> : null;
  },
  useBackgroundDownloadJobs: () => [],
  useBackgroundDownloadToasts: () => {},
}));
jest.mock('react-native-webview', () => {
  const ReactActual = require('react');
  const WebView = ReactActual.forwardRef((props: any, ref: any) => {
    mockWebView.props = props;
    ReactActual.useImperativeHandle(ref, () => ({
      goBack: mockWebView.goBack,
      goForward: mockWebView.goForward,
      reload: mockWebView.reload,
      injectJavaScript: mockWebView.injectJavaScript,
    }));
    return null;
  });
  return { __esModule: true, default: WebView, WebView };
});

import { Linking, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { SafeAreaInsetsContext } from 'react-native-safe-area-context';
import {
  PaddedEdgesInsetsProvider,
  RealSafeAreaInsetsProvider,
} from '../src/components/SystemBarsModal';
import { ThemeProvider } from '../src/contexts/ThemeContext';
import YouTubeScreen from '../src/screens/YouTubeScreen';
import GoogleMapsScreen from '../src/screens/GoogleMapsScreen';
import VpnBrowserScreen, { browserInputToUrl } from '../src/screens/VpnBrowserScreen';

const AREA = { width: 360, height: 700 };
// Where the button's area sits in the window (below the status bar).
const AREA_WINDOW_Y = 24;

async function flush(ms = 0) {
  await act(async () => {
    await new Promise(resolve => setTimeout(resolve, ms));
  });
}

const mounted: ReactTestRenderer[] = [];

async function mount(element: React.ReactElement) {
  let tree!: ReactTestRenderer;
  await act(async () => {
    tree = renderer.create(<ThemeProvider>{element}</ThemeProvider>);
  });
  mounted.push(tree);
  // Lay out every full-size area (the button's overlay and the menu's).
  await layout(tree);
  return tree;
}

async function layout(tree: ReactTestRenderer) {
  const withLayout = tree.root.findAll(
    node => typeof node.type === 'string' && typeof node.props.onLayout === 'function',
  );
  await act(async () => {
    withLayout.forEach(node =>
      node.props.onLayout({ nativeEvent: { layout: { x: 0, y: 0, ...AREA } } }),
    );
  });
  await flush();
}

function fab(tree: ReactTestRenderer): ReactTestInstance {
  return tree.root.find(
    node =>
      typeof node.type === 'string' &&
      node.props.accessibilityLabel === 'Open Connect menu',
  );
}

function touchEvent(pageX: number, pageY: number, active = true, timestamp = 0) {
  const touch = {
    touchActive: active,
    startPageX: 300,
    startPageY: 400,
    startTimeStamp: 0,
    currentPageX: pageX,
    currentPageY: pageY,
    currentTimeStamp: timestamp,
    // PanResponder adds up current - previous for each move.
    previousPageX: 300,
    previousPageY: 400,
    previousTimeStamp: timestamp,
  };
  return {
    nativeEvent: { touches: active ? [touch] : [], changedTouches: [touch], timestamp },
    touchHistory: {
      numberActiveTouches: active ? 1 : 0,
      indexOfSingleActiveTouch: 0,
      mostRecentTimeStamp: timestamp,
      touchBank: [touch],
    },
  };
}

async function drag(tree: ReactTestRenderer, dx: number, dy: number) {
  const handlers = fab(tree).props;
  await act(async () => {
    handlers.onResponderGrant(touchEvent(300, 400));
    if (dx || dy) handlers.onResponderMove(touchEvent(300 + dx, 400 + dy, true, 16));
    handlers.onResponderRelease(touchEvent(300 + dx, 400 + dy, false, 32));
  });
  await flush();
}

async function openMenu(tree: ReactTestRenderer) {
  await drag(tree, 0, 0);
  await layout(tree);
}

function texts(tree: ReactTestRenderer): string[] {
  return tree.root
    .findAllByType(Text)
    .map(node => [].concat(node.props.children).join(''));
}

function action(tree: ReactTestRenderer, label: string): ReactTestInstance {
  return tree.root.find(
    node => node.type === TouchableOpacity && node.props.accessibilityLabel === label,
  );
}

async function press(tree: ReactTestRenderer, label: string) {
  await act(async () => {
    action(tree, label).props.onPress();
  });
  // Actions run just after the menu starts closing.
  await flush(80);
}

afterEach(async () => {
  await act(async () => {
    mounted.splice(0).forEach(tree => tree.unmount());
  });
});

beforeEach(() => {
  jest.clearAllMocks();
  // The preset's mocked View never answers measureInWindow; report the
  // button area's window frame like a device would.
  (View as any).prototype.measureInWindow = (
    cb: (x: number, y: number, w: number, h: number) => void,
  ) => cb(0, AREA_WINDOW_Y, AREA.width, AREA.height);
  Object.keys(mockStorage).forEach(key => delete mockStorage[key]);
});

describe('web app screens', () => {
  it('shows the page with no header bar, only the floating Connect button', async () => {
    const tree = await mount(<YouTubeScreen />);

    expect(mockWebView.props.source).toEqual({ uri: 'https://m.youtube.com' });
    // The old YouTube header held back/forward/refresh/home/download icons.
    expect(tree.root.findAll(node => (node.type as unknown) === 'Icon')).toHaveLength(0);
    expect(fab(tree)).toBeTruthy();
    expect(texts(tree)).not.toContain('Navigate');
  });

  it('tapping the button opens a menu with page controls and the screen shortcuts', async () => {
    const tree = await mount(<YouTubeScreen />);
    await openMenu(tree);

    const shown = texts(tree);
    expect(shown).toEqual(
      expect.arrayContaining([
        'YouTube',
        'Navigate',
        'Back',
        'Forward',
        'Reload',
        'YouTube home',
        'Download video',
        'My downloads',
        'Subscriptions',
        'Shorts',
        'History',
        'Watch later',
        'Page',
        'Share',
        'Copy link',
        'Open in browser',
        'Close YouTube',
      ]),
    );
    // No page history yet, so Back and Forward are off.
    expect(action(tree, 'Back').props.disabled).toBe(true);
    expect(action(tree, 'Forward').props.disabled).toBe(true);
  });

  it('opens the menu beside the button, above it when the button sits low', async () => {
    const tree = await mount(<YouTubeScreen />);
    await openMenu(tree);

    // Default spot: right edge, low on the screen. The close mirror sits on
    // the button (the modal and the button area share a window origin here).
    const mirror = tree.root.find(
      node =>
        node.type === TouchableOpacity &&
        node.props.accessibilityLabel === 'Close menu' &&
        [].concat(node.props.style).some((s: any) => s && s.left !== undefined),
    );
    const mirrorStyle = Object.assign({}, ...[].concat(mirror.props.style));
    expect(mirrorStyle.left).toBe(AREA.width - 54 - 10);
    expect(mirrorStyle.top).toBeGreaterThan(AREA.height / 2);

    const card = tree.root.find(
      node =>
        typeof node.type !== 'string' &&
        [].concat(node.props.style).some((s: any) => s && s.maxHeight !== undefined),
    );
    const cardStyle = Object.assign({}, ...[].concat(card.props.style));
    expect(cardStyle.bottom).toBeDefined();
    expect(cardStyle.top).toBeUndefined();
  });

  it('keeps the menu clear of the status and navigation bars', async () => {
    // The app shell pads the bars and reports 0 insets to its screens, while
    // the menu covers the whole window and has to leave room for them itself.
    const bars = { top: 24, right: 0, bottom: 48, left: 0 };
    const tree = await mount(
      <SafeAreaInsetsContext.Provider value={bars}>
        <RealSafeAreaInsetsProvider>
          <PaddedEdgesInsetsProvider edges={['top', 'bottom', 'left', 'right']}>
            <YouTubeScreen />
          </PaddedEdgesInsetsProvider>
        </RealSafeAreaInsetsProvider>
      </SafeAreaInsetsContext.Provider>,
    );
    const cardStyle = () => {
      const card = tree.root.find(
        node =>
          typeof node.type !== 'string' &&
          [].concat(node.props.style).some((s: any) => s && s.maxHeight !== undefined),
      );
      return Object.assign({}, ...[].concat(card.props.style)) as any;
    };

    await openMenu(tree);
    const above = cardStyle();
    expect(AREA.height - above.bottom - above.maxHeight).toBeGreaterThanOrEqual(bars.top);
    await press(tree, 'Copy link');

    await drag(tree, 0, -2000);
    await openMenu(tree);
    const below = cardStyle();
    expect(below.top + below.maxHeight).toBeLessThanOrEqual(AREA.height - bars.bottom);
  });

  it('shortcuts open their page in the WebView and page controls drive it', async () => {
    const tree = await mount(<YouTubeScreen />);
    await openMenu(tree);
    await press(tree, 'Subscriptions');
    expect(mockWebView.props.source).toEqual({
      uri: 'https://m.youtube.com/feed/subscriptions',
    });

    await act(async () => {
      mockWebView.props.onNavigationStateChange({
        url: 'https://m.youtube.com/watch?v=abc123XYZ00',
        title: 'Some video - YouTube',
        canGoBack: true,
        canGoForward: false,
        loading: false,
      });
    });
    await openMenu(tree);
    expect(action(tree, 'Back').props.disabled).toBe(false);
    await press(tree, 'Back');
    expect(mockWebView.goBack).toHaveBeenCalledTimes(1);

    await press(tree, 'Reload');
    expect(mockWebView.reload).toHaveBeenCalledTimes(1);

    await openMenu(tree);
    await press(tree, 'Download video');
    expect(texts(tree)).toContain('download-sheet:abc123XYZ00');

    await openMenu(tree);
    await press(tree, 'Copy link');
    expect(require('expo-clipboard').setStringAsync).toHaveBeenCalledWith(
      'https://m.youtube.com/watch?v=abc123XYZ00',
    );

    await openMenu(tree);
    await press(tree, 'My downloads');
    expect(mockNavigation.navigate).toHaveBeenCalledWith('Downloads');

    await openMenu(tree);
    await press(tree, 'Close YouTube');
    expect(mockNavigation.goBack).toHaveBeenCalledTimes(1);
  });

  it('the menu search box opens a YouTube search', async () => {
    const tree = await mount(<YouTubeScreen />);
    await openMenu(tree);
    const input = tree.root.findByType(TextInput);
    expect(input.props.placeholder).toBe('Search YouTube');
    await act(async () => input.props.onChangeText('lofi beats'));
    await act(async () => tree.root.findByType(TextInput).props.onSubmitEditing());
    await flush(80);
    expect(mockWebView.props.source).toEqual({
      uri: 'https://m.youtube.com/results?search_query=lofi%20beats',
    });
  });

  it('dragging moves the button, snaps it to the nearest side and remembers it', async () => {
    const tree = await mount(<GoogleMapsScreen />);
    await drag(tree, -250, -300);

    const saved = JSON.parse(mockStorage['connect.webAppFab.position']);
    expect(saved.side).toBe('left');
    expect(saved.yRatio).toBeGreaterThanOrEqual(0);
    expect(saved.yRatio).toBeLessThan(0.62);
    // A drag is not a tap: no menu.
    expect(texts(tree)).not.toContain('Navigate');

    // Up high, the menu now opens below the button.
    await openMenu(tree);
    const card = tree.root.find(
      node =>
        typeof node.type !== 'string' &&
        [].concat(node.props.style).some((s: any) => s && s.maxHeight !== undefined),
    );
    const cardStyle = Object.assign({}, ...[].concat(card.props.style));
    expect(cardStyle.top).toBeDefined();
    expect(cardStyle.left).toBe(10);
  });

  it('Google screens get their own shortcuts and a switcher to the other Google apps', async () => {
    const tree = await mount(<GoogleMapsScreen />);
    await openMenu(tree);
    const shown = texts(tree);
    expect(shown).toEqual(
      expect.arrayContaining(['Maps', 'Directions', 'Restaurants', 'Google apps', 'Gmail', 'Drive', 'Photos']),
    );
    expect(tree.root.findAll(n => n.type === TouchableOpacity && n.props.accessibilityLabel === 'Maps')).toHaveLength(0);

    await press(tree, 'Gmail');
    expect(mockNavigation.replace).toHaveBeenCalledWith('GoogleMail');
  });

  it('a site that jumps to another app stays in its page; phone numbers still open', async () => {
    const opened = jest.spyOn(Linking, 'openURL').mockResolvedValue(true as never);
    await mount(<GoogleMapsScreen />);
    const loads = (url: string) => mockWebView.props.onShouldStartLoadWithRequest({ url });

    expect(['https://www.google.com/maps', 'http://a.test', 'about:blank', 'blob:https://a.test/1'].map(loads)).toEqual([true, true, true, true]);
    expect(loads('intent://www.google.com/maps#Intent;scheme=https;package=com.google.android.apps.maps;end;')).toBe(false);
    expect(loads('market://details?id=com.google.android.apps.maps')).toBe(false);
    expect(opened).not.toHaveBeenCalled();
    expect(loads('tel:+8801700000000')).toBe(false);
    expect(opened).toHaveBeenCalledWith('tel:+8801700000000');
    opened.mockRestore();
  });

  it('the browser keeps its address bar inside the menu', async () => {
    const tree = await mount(<VpnBrowserScreen />);
    await openMenu(tree);
    const input = tree.root.findByType(TextInput);
    expect(input.props.value).toBe('https://www.google.com');
    await act(async () => input.props.onChangeText('example.com/path'));
    await act(async () => tree.root.findByType(TextInput).props.onSubmitEditing());
    await flush(80);
    expect(mockWebView.props.source).toEqual({ uri: 'https://example.com/path' });
  });

  it('the browser still works, and says so, without the native VPN part', async () => {
    const tree = await mount(<VpnBrowserScreen />);
    await flush(5);
    expect(mockWebView.props.source).toEqual({ uri: 'https://www.google.com' });
    expect(texts(tree).join(' ')).toMatch(/VPN (needs a newer version|is not available)/);
  });
});

describe('browserInputToUrl', () => {
  it.each([
    ['example.com', 'https://example.com'],
    ['http://example.com/a', 'http://example.com/a'],
    ['localhost:3000', 'https://localhost:3000'],
    ['192.168.0.1/admin', 'https://192.168.0.1/admin'],
    ['cricket score today', 'https://www.google.com/search?q=cricket%20score%20today'],
    ['react.js', 'https://react.js'],
    ['hello', 'https://www.google.com/search?q=hello'],
  ])('%s → %s', (input, expected) => {
    expect(browserInputToUrl(input)).toBe(expected);
  });
});
