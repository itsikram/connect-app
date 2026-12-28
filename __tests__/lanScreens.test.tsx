// What people see without internet: the number to compare, who is on this
// Wi-Fi, and a call page that needs no download.
import React, { createRef } from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';

const mockLan: any = {
  supported: true, status: { on: true, network: true, searching: false, remotes: [] }, listeners: new Set<() => void>(),
  subscribe: (fn: () => void) => (mockLan.listeners.add(fn), () => mockLan.listeners.delete(fn)),
  getStatus: () => mockLan.status,
  ask: jest.fn(), answer: jest.fn(), setBrowsing: jest.fn(), start: jest.fn(), stop: jest.fn(), setBlocked: jest.fn(), updateMe: jest.fn(),
  setServerOnline: jest.fn(), setShown: jest.fn(), keepReachable: jest.fn(), networkChanged: jest.fn(), knownPeople: () => [],
};
const mockSocket: any = { isConnected: false };
const mockNet: any = {};
jest.mock('../src/lib/lan/service', () => ({ get lan() { return mockLan; } }));
jest.mock('@react-native-async-storage/async-storage', () => require('@react-native-async-storage/async-storage/jest/async-storage-mock'));
jest.mock('../src/contexts/SocketContext', () => ({ useSocket: () => mockSocket }));
jest.mock('../src/contexts/ThemeContext', () => ({ useTheme: () => ({ colors: { text: { primary: '#fff', secondary: '#ccc', tertiary: '#999' } } }) }));
jest.mock('../src/lib/appLockState', () => ({ useAppLockShown: () => false }));
jest.mock('../src/lib/serverUrl', () => ({ resolveApiBaseUrl: async () => 'https://server.test' }));
jest.mock('../src/services/socketService', () => ({ __esModule: true, default: { isSocketConnected: () => true, dropDeadConnection: jest.fn() } }));
jest.mock('react-redux', () => ({ useSelector: (pick: any) => pick({ profile: { _id: 'me', fullName: 'Me', profilePic: '', blockedUsers: ['x', { _id: 'y' }] }, chat: { chats: [{ person: { _id: 'rafi', fullName: 'Rafi Khan', profilePic: '' }, messages: [] }] } }) }));
jest.mock('@react-navigation/native', () => ({ useIsFocused: () => true }));
jest.mock('@react-native-community/netinfo', () => ({ __esModule: true, default: { addEventListener: (fn: any) => ((mockNet.tell = fn), () => {}) } }));
jest.mock('../src/components/ProfileImage', () => 'ProfileImage');
jest.mock('../src/components/SystemBarsModal', () => ({ __esModule: true, default: ({ visible, children }: any) => (visible ? children : null) }));
jest.mock('../src/components/glass/GlassSheet', () => ({ __esModule: true, default: ({ children }: any) => children }));
jest.mock('../src/components/glass/GlassCard', () => ({ __esModule: true, default: ({ children }: any) => children }));
jest.mock('../src/components/glass/GlassButton', () => 'GlassButton');
jest.mock('react-native-webview', () => ({ WebView: 'WebView' }));
jest.mock('../src/lib/callRecordingFiles', () => ({ writeChunk: jest.fn() }));
jest.mock('../src/lib/callRecordingSession', () => ({ handlePageGone: jest.fn(), handlePageRecordingState: jest.fn() }));
jest.mock('../src/lib/callCaptions', () => ({ emitCaptionAudio: jest.fn() }));
const mockSentToPage: string[] = [];
jest.mock('../src/lib/callPageCommands', () => ({ runInCallPage: (_holder: any, js: string) => mockSentToPage.push(js) }));

import AgoraWebEngine, { type AgoraWebEngineHandle } from '../src/components/AgoraWebEngine';
import LanHost from '../src/components/lan/LanHost';
import NearbyPhones from '../src/components/lan/NearbyPhones';
import { lanAllowed } from '../src/lib/lan/allowed';
import { setLanLine } from '../src/lib/lan/line';
import socketService from '../src/services/socketService';

const says = (tree: ReactTestRenderer) => JSON.stringify(tree.toJSON());
const show = (remotes: any[], more = {}) =>
  act(() => {
    mockLan.status = { on: true, network: true, searching: false, ...more, remotes };
    mockLan.listeners.forEach((fn: () => void) => fn());
  });
const amy = (more = {}) => ({ key: 'k1', person: { profileId: 'amy', name: 'Amy', pic: '' }, linked: false, online: false, pairing: null, code: '4821', ...more });
const press = (tree: ReactTestRenderer, props: object) => act(() => tree.root.findByProps(props).props.onPress());

beforeAll(() => lanAllowed.set(true));

test('Messages without internet: who is here, connect, then chat', () => {
  const onChat = jest.fn();
  let tree!: ReactTestRenderer;
  act(() => void (tree = create(<NearbyPhones online={false} onChat={onChat} />)));
  expect(says(tree)).toContain('Nobody with Connect open on this Wi-Fi yet.');
  expect(mockLan.setBrowsing).toHaveBeenLastCalledWith(true);
  show([], { network: false });
  expect(says(tree)).toContain('turn on a hotspot');
  show([amy()]);
  press(tree, { accessibilityLabel: 'Connect to Amy' });
  expect(mockLan.ask).toHaveBeenCalledWith('k1');
  show([amy({ linked: true })]);
  press(tree, { accessibilityLabel: 'Chat with Amy' });
  expect(onChat).toHaveBeenCalledWith(expect.objectContaining({ profileId: 'amy' }));
  act(() => tree.update(<NearbyPhones online onChat={onChat} />));
  expect(tree.toJSON()).toBeNull(); // with internet it takes no room
  expect(mockLan.setBrowsing).toHaveBeenLastCalledWith(false);
  act(() => tree.unmount());
});

test('the number is shown on both phones, and each person answers', () => {
  let tree!: ReactTestRenderer;
  act(() => void (tree = create(<LanHost />)));
  expect(mockLan.start).toHaveBeenCalledWith({ profileId: 'me', name: 'Me', pic: '' });
  expect(mockLan.setBlocked).toHaveBeenCalledWith(['x', 'y']);
  show([amy()]);
  expect(tree.toJSON()).toBeNull(); // nobody asked
  show([amy({ pairing: 'asked', code: '' })]);
  expect(tree.toJSON()).toBeNull(); // the phones still make the number
  show([amy({ pairing: 'asked' })]);
  expect(says(tree)).toContain('Amy wants to connect without internet');
  expect(says(tree)).toContain('4821');
  press(tree, { testID: 'lan-yes' });
  expect(mockLan.answer).toHaveBeenLastCalledWith('k1', true);
  show([amy({ pairing: 'confirmed' })]);
  expect(says(tree)).toContain('Waiting for ');
  expect(tree.root.findAllByProps({ testID: 'lan-yes' })).toHaveLength(0);
  press(tree, { testID: 'lan-no' });
  expect(mockLan.answer).toHaveBeenLastCalledWith('k1', false);
  show([amy({ linked: true })]);
  expect(tree.toJSON()).toBeNull();
  act(() => tree.unmount());
  expect(mockLan.stop).toHaveBeenCalled();
});

test('somebody I already chat with has the name I know, whatever their phone says', () => {
  let tree!: ReactTestRenderer;
  act(() => void (tree = create(<><LanHost /><NearbyPhones online={false} onChat={jest.fn()} /></>)));
  show([amy({ person: { profileId: 'rafi', name: 'Amy', pic: '' }, pairing: 'asked' })]);
  expect(says(tree)).toContain('Rafi Khan wants to connect without internet');
  expect(tree.root.findAllByProps({ accessibilityLabel: 'Connect to Rafi Khan' }).length).toBeGreaterThan(0);
  expect(says(tree)).not.toContain('Amy');
  show([]);
  act(() => tree.unmount());
});

test('the Wi-Fi lost its internet: the dead server connection is let go, not after one slow answer', async () => {
  const fetchMock = jest.fn();
  (globalThis as any).fetch = fetchMock;
  let tree!: ReactTestRenderer;
  act(() => void (tree = create(<LanHost />)));
  const net = (ip: string) => act(async () => void mockNet.tell({ type: 'wifi', isConnected: true, isInternetReachable: true, details: { ipAddress: ip } }));
  await net('192.168.1.5');
  expect(fetchMock).not.toHaveBeenCalled(); // the state at the start is no change
  fetchMock.mockRejectedValueOnce(new Error('slow')).mockResolvedValueOnce({ ok: true });
  await net('192.168.1.6');
  await act(async () => {});
  expect(socketService.dropDeadConnection).not.toHaveBeenCalled();
  fetchMock.mockRejectedValue(new Error('offline'));
  await net('192.168.1.7');
  await act(async () => {});
  expect(socketService.dropDeadConnection).toHaveBeenCalledTimes(1);
  act(() => tree.unmount());
});

test('a call on this Wi-Fi opens the page that needs no download, and passes on what the pages say', () => {
  jest.useFakeTimers();
  const sent: any[] = [];
  let hear: any = null;
  setLanLine({
    viaLan: () => true, subscribe: () => () => {}, isLocalCall: (ch) => ch === 'near',
    sendSignal: (ch, data) => sent.push([ch, data]), onSignal: (fn) => ((hear = fn), () => (hear = null)),
  });
  const ref = createRef<AgoraWebEngineHandle>();
  let tree!: ReactTestRenderer;
  const engine = (visible: boolean) => <AgoraWebEngine ref={ref} isAudio visible={visible} foreground />;
  act(() => void (tree = create(engine(true))));
  const page = () => tree.root.findByType('WebView' as any).props;
  const fromPage = (message: object) => act(() => page().onMessage({ nativeEvent: { data: JSON.stringify(message) } }));
  expect(page().source.html).toContain('AgoraRTC_N-4.24.0');
  act(() => ref.current!.preview(true, 'far'));
  expect(page().source.html).toContain('AgoraRTC_N-4.24.0');

  act(() => ref.current!.preview(true, 'near'));
  act(() => ref.current!.join({ appId: 'local', token: '', channelName: 'near', uid: 3, isAudio: true }));
  expect(page().source.html).toContain('createLanRtc');
  expect(page().source.html).not.toContain('download.agora.io/sdk');
  fromPage({ type: 'ready', lan: false }); // the old page, late
  expect(mockSentToPage).toHaveLength(0);
  fromPage({ type: 'ready', lan: true });
  expect(mockSentToPage.map((js) => /"type":"(\w+)"/.exec(js)![1])).toEqual(['preview', 'join']);
  expect(mockSentToPage.join('')).not.toContain('"far"');

  fromPage({ type: 'lan-signal', channelName: 'near', data: { t: 'hello' } });
  expect(sent).toEqual([['near', { t: 'hello' }]]);
  act(() => hear({ from: 'amy', channelName: 'near', data: { t: 'bye' }, ip: '192.168.1.9' }));
  expect(mockSentToPage[2]).toContain('"type":"lanSignal","channelName":"near","data":{"t":"bye"},"ip":"192.168.1.9"');

  // Over: the usual page is loaded again for the next call.
  act(() => tree.update(engine(false)));
  act(() => void jest.advanceTimersByTime(6000));
  expect(page().source.html).toContain('AgoraRTC_N-4.24.0');
  act(() => tree.unmount());
  jest.useRealTimers();
});
