// Facebook screen downloader: a Download pill shows while a video is on screen,
// the page script reads the video's link + caption, the sheet lets the user
// edit the caption, and the background job saves / posts it.
import React from 'react';
import renderer, { act, ReactTestRenderer } from 'react-test-renderer';

// The first render loads the whole screen tree, which is slow on a cold cache.
jest.setTimeout(60000);

const mockNavigation = { canGoBack: jest.fn(() => true), goBack: jest.fn(), navigate: jest.fn() };
const mockWebView = { props: null as any, injectJavaScript: jest.fn() };
const mockStartFb = jest.fn((..._args: any[]) => ({ status: 'running' }));
const mockInfo = jest.fn();
const mockToast = { showToast: jest.fn(), showError: jest.fn(), showInfo: jest.fn(), showSuccess: jest.fn() };

jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: { getItem: jest.fn(async () => null), setItem: jest.fn(async () => {}), removeItem: jest.fn(async () => {}) },
}));
jest.mock('react-native-safe-area-context', () => require('react-native-safe-area-context/jest/mock').default);
jest.mock('react-native-vector-icons/MaterialIcons', () => 'Icon', { virtual: true });
jest.mock('expo-clipboard', () => ({ setStringAsync: jest.fn(async () => true) }));
jest.mock('@react-navigation/native', () => {
  const ReactActual = require('react');
  return {
    useNavigation: () => mockNavigation,
    useFocusEffect: (effect: () => void | (() => void)) => ReactActual.useEffect(effect, [effect]),
  };
});
jest.mock('../src/contexts/ToastContext', () => ({ useToast: () => mockToast }));
jest.mock('../src/components/VoiceTextInput', () => {
  const { TextInput } = require('react-native');
  return { __esModule: true, default: TextInput };
});
jest.mock('../src/components/YoutubeDownloadUI', () => ({
  YoutubeDownloadBanner: () => null,
  useBackgroundDownloadJobs: () => [],
  useBackgroundDownloadToasts: () => {},
}));
jest.mock('../src/lib/ytDownloadManager', () => ({
  startBackgroundFacebookDownload: (...args: any[]) => mockStartFb(...args),
}));
jest.mock('../src/lib/config', () => ({ __esModule: true, default: { SOCKET_BASE_URL: 'http://srv' } }));
jest.mock('../src/lib/fbDownload', () => {
  const actual = jest.requireActual('../src/lib/fbDownload');
  return { ...actual, fetchFacebookVideoInfo: (...args: any[]) => mockInfo(...args) };
});
jest.mock('../src/lib/api', () => ({ __esModule: true, default: { get: jest.fn(), post: jest.fn() } }));
jest.mock('react-native-webview', () => {
  const ReactActual = require('react');
  const WebView = ReactActual.forwardRef((props: any, ref: any) => {
    mockWebView.props = props;
    ReactActual.useImperativeHandle(ref, () => ({
      goBack: jest.fn(),
      goForward: jest.fn(),
      reload: jest.fn(),
      injectJavaScript: mockWebView.injectJavaScript,
    }));
    return null;
  });
  return { __esModule: true, default: WebView, WebView };
});

import { Text, TextInput, TouchableOpacity } from 'react-native';
import { ThemeProvider } from '../src/contexts/ThemeContext';
import FacebookScreen from '../src/screens/FacebookScreen';

const mounted: ReactTestRenderer[] = [];
async function flush(ms = 0) {
  await act(async () => {
    await new Promise(resolve => setTimeout(resolve, ms));
  });
}
async function mount() {
  let tree!: ReactTestRenderer;
  await act(async () => {
    tree = renderer.create(
      <ThemeProvider>
        <FacebookScreen />
      </ThemeProvider>,
    );
  });
  mounted.push(tree);
  await flush();
  return tree;
}
const texts = (tree: ReactTestRenderer) =>
  tree.root.findAllByType(Text).map(node => [].concat(node.props.children).join(''));
const button = (tree: ReactTestRenderer, label: string) =>
  tree.root.findAll(
    node => node.type === TouchableOpacity && texts({ root: node } as any).some(t => t === label),
  )[0];
async function pageSays(message: object) {
  await act(async () => {
    mockWebView.props.onMessage({ nativeEvent: { data: JSON.stringify(message) } });
  });
  await flush();
}

const GRABBED = {
  pageUrl: 'https://m.facebook.com/reel/1234567890123/',
  videoUrl: 'https://video.fdac.fna.fbcdn.net/o1/v/t2/AQN_hd.mp4?oe=1',
  videoId: '1234567890123',
  caption: 'Sunset over the river 🌅\n#travel',
  author: 'Some Page',
  thumbnail: '',
};

afterEach(async () => {
  await act(async () => {
    mounted.splice(0).forEach(tree => tree.unmount());
  });
});
beforeEach(() => jest.clearAllMocks());

describe('Facebook downloader', () => {
  it('injects the page script and shows Download only while a video is on screen', async () => {
    const tree = await mount();
    expect(mockWebView.props.injectedJavaScript).toContain('__connectFbGrab');
    expect(texts(tree)).not.toContain('Download');
    await pageSays({ type: 'fb-video', visible: true });
    expect(texts(tree)).toContain('Download');
    await pageSays({ type: 'fb-video', visible: false });
    expect(texts(tree)).not.toContain('Download');
  });

  it('reads the video, lets the caption be edited, and posts with the edited caption', async () => {
    const tree = await mount();
    await pageSays({ type: 'fb-video', visible: true });
    await act(async () => button(tree, 'Download').props.onPress());
    expect(mockWebView.injectJavaScript).toHaveBeenCalledWith(expect.stringContaining('window.__connectFbGrab()'));
    expect(texts(tree)).toContain('Finding the video on this page…');

    await pageSays({ type: 'fb-grab', ok: true, data: GRABBED });
    const input = tree.root.findByType(TextInput);
    expect(input.props.value).toBe(GRABBED.caption);
    expect(texts(tree)).toContain('HD with sound, ready to save');
    expect(mockInfo).not.toHaveBeenCalled();

    await act(async () => input.props.onChangeText('My own caption'));
    await act(async () => button(tree, 'Download & post').props.onPress());
    expect(mockStartFb).toHaveBeenCalledWith({
      pageUrl: GRABBED.pageUrl,
      videoUrl: GRABBED.videoUrl,
      videoId: GRABBED.videoId,
      caption: 'My own caption',
      title: 'My own caption',
      thumbnail: GRABBED.thumbnail || '',
      saveToDevice: true,
      postAsWatch: true,
    });
  });

  it('fills an empty caption from the server and can save to the phone only', async () => {
    mockInfo.mockResolvedValue({ caption: 'Caption from Facebook', thumbnail: 'https://x.fbcdn.net/t.jpg' });
    const tree = await mount();
    await pageSays({ type: 'fb-video', visible: true });
    await act(async () => button(tree, 'Download').props.onPress());
    await pageSays({ type: 'fb-grab', ok: true, data: { ...GRABBED, caption: '', videoUrl: '' } });
    await flush();
    expect(mockInfo).toHaveBeenCalledWith(GRABBED.pageUrl);
    expect(tree.root.findByType(TextInput).props.value).toBe('Caption from Facebook');
    expect(texts(tree)).toContain('Will be fetched by Connect');

    // Untick "Post to Watch".
    await act(async () => button(tree, 'Post to Watch with this caption').props.onPress());
    await act(async () => button(tree, 'Download').props.onPress());
    expect(mockStartFb).toHaveBeenCalledWith(
      expect.objectContaining({ caption: 'Caption from Facebook', saveToDevice: true, postAsWatch: false, videoUrl: '' }),
    );
  });

  it('explains when there is no video on screen', async () => {
    const tree = await mount();
    await pageSays({ type: 'fb-video', visible: true });
    await act(async () => button(tree, 'Download').props.onPress());
    await pageSays({ type: 'fb-grab', ok: false, error: 'no-video' });
    expect(texts(tree).join(' ')).toMatch(/No video on screen/);
    expect(mockStartFb).not.toHaveBeenCalled();
  });
});
