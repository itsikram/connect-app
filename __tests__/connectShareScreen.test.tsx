// Connect Share end to end on the PC: the real engine and screen, with the
// Android module and the server's socket faked. Covers finding phones (server
// list + Wi-Fi check), sending over the local network, the "join the same
// network" sheet that goes on by itself, receiving with Accept, live sending
// to a connect, visibility and NFC off.
import React from 'react';
import { Alert, Text } from 'react-native';
import renderer, { act } from 'react-test-renderer';

jest.mock('../src/lib/connectShare/native', () => {
  const listeners: Set<any> = new Set();
  const fake = {
    info: jest.fn(async () => ({
      deviceName: 'Pixel 8',
      network: {
        type: 'wifi',
        ssid: 'Home WiFi',
        wifiEnabled: true,
        hotspot: false,
        internet: true,
        ips: [{ ip: '192.168.1.10', prefix: 24, iface: 'wlan0', hotspot: false }],
      },
      nfc: { supported: true, enabled: false, hce: true, reader: false },
      receiver: { running: false, port: 0 },
      sdk: 35,
    })),
    network: jest.fn(async () => ({
      type: 'wifi',
      ssid: 'Home WiFi',
      wifiEnabled: true,
      hotspot: false,
      internet: true,
      ips: [{ ip: '192.168.1.10', prefix: 24, iface: 'wlan0', hotspot: false }],
    })),
    nfc: jest.fn(async () => ({ supported: true, enabled: false, hce: true, reader: false })),
    startReceiver: jest.fn(async () => 53317),
    stopReceiver: jest.fn(),
    answerOffer: jest.fn(async () => true),
    setBeacon: jest.fn(),
    probe: jest.fn(async () => null),
    sendLan: jest.fn(),
    sendLive: jest.fn(),
    receiveLive: jest.fn(),
    cancel: jest.fn(),
    transfers: jest.fn(async () => []),
    describe: jest.fn(async () => []),
    pick: jest.fn(async () => []),
    thumbnail: jest.fn(async () => null),
    openFile: jest.fn(async () => true),
    openSettings: jest.fn(),
    setNfcTicket: jest.fn(),
    setNfcReader: jest.fn(async () => false),
  };
  return {
    nearbySupported: true,
    native: fake,
    onNativeEvent: (fn: any) => {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    __emit: (e: any) => listeners.forEach((fn: any) => fn(e)),
  };
});

jest.mock('../src/services/socketService', () => {
  const handlers: Map<string, Set<any>> = new Map();
  const sent: any[] = [];
  let replies: Record<string, any> = {};
  return {
    __esModule: true,
    default: {
      on: (name: string, fn: any) => {
        if (!handlers.has(name)) handlers.set(name, new Set());
        handlers.get(name)!.add(fn);
      },
      off: (name: string, fn: any) => handlers.get(name)?.delete(fn),
      emit: (name: string, data: any, ack?: any) => {
        sent.push([name, data]);
        const answer = replies[name];
        if (ack && answer) Promise.resolve().then(() => ack(answer(data)));
      },
      isSocketConnected: () => true,
    },
    __server: {
      sent,
      fire: (name: string, data: any) => handlers.get(name)?.forEach((fn: any) => fn(data)),
      reply: (next: Record<string, any>) => {
        replies = next;
      },
    },
  };
});

jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: {
    getItem: jest.fn(async (key: string) => (key === 'authToken' ? 'token-1' : null)),
    setItem: jest.fn(async () => {}),
    removeItem: jest.fn(async () => {}),
  },
}));
jest.mock('@react-native-community/netinfo', () => ({ __esModule: true, default: { addEventListener: () => () => {} } }));
jest.mock('../src/lib/config', () => ({ __esModule: true, default: { SOCKET_BASE_URL: 'https://server.test' } }));
jest.mock('../src/lib/serverUrl', () => ({ resolveApiBaseUrl: async () => 'https://server.test' }));
jest.mock('../src/lib/connectShare/outbox', () => ({ cleanOutbox: jest.fn(), takeSharedFiles: jest.fn() }));
jest.mock('../src/lib/navigationService', () => ({ navigate: jest.fn() }));
jest.mock('../src/lib/api', () => ({
  connectAPI: {
    getConnectList: jest.fn(async () => ({
      data: [
        { _id: 'p2', fullName: 'Bina Akter' },
        { _id: 'p4', fullName: 'Dipu Roy' },
      ],
    })),
  },
}));
jest.mock('react-redux', () => ({
  useSelector: (fn: any) =>
    fn({ profile: { _id: 'me', fullName: 'Ikram Hossain', profilePic: '' }, presence: { activeConnects: ['p2'] } }),
}));
jest.mock('react-native-safe-area-context', () => require('react-native-safe-area-context/jest/mock').default);
const mockRoute: { params: any } = { params: {} };
const mockSetParams = jest.fn((params: any) => {
  mockRoute.params = { ...mockRoute.params, ...params };
});
jest.mock('@react-navigation/native', () => ({
  useNavigation: () => ({ navigate: jest.fn(), setParams: mockSetParams }),
  useRoute: () => mockRoute,
  useFocusEffect: (effect: any) => require('react').useEffect(effect, [effect]),
}));
jest.mock('react-native-vector-icons/MaterialIcons', () => 'Icon', { virtual: true });
jest.mock('../src/contexts/ThemeContext', () => ({
  useTheme: () => {
    const tone = { primary: '#111111', secondary: '#777777', tertiary: '#333333', elevated: '#222222' };
    return {
      isDarkMode: true,
      colors: {
        primary: '#12C8EA',
        background: tone,
        surface: tone,
        text: tone,
        border: tone,
        status: { success: '#22C55E', warning: '#F59E0B', error: '#EF4444' },
      },
    };
  },
}));
jest.mock('../src/components/ProfileImage', () => 'ProfileImage');
jest.mock('../src/components/ScreenHeader', () => {
  const R = require('react');
  const { Text, View } = require('react-native');
  return ({ title, subtitle, right }: any) => R.createElement(View, null, R.createElement(Text, null, title), R.createElement(Text, null, subtitle), right);
});
jest.mock('../src/components/glass/GlassIconButton', () => {
  const R = require('react');
  const { Pressable } = require('react-native');
  return ({ children, ...rest }: any) => R.createElement(Pressable, rest, children);
});
jest.mock('../src/components/glass/motion', () => ({ useReduceMotion: () => true }));
jest.mock('../src/components/share/ShareSheetFrame', () => {
  const R = require('react');
  const { Pressable, Text, View } = require('react-native');
  return ({ title, onClose, children }: any) =>
    R.createElement(
      View,
      { testID: 'sheet' },
      R.createElement(Text, null, title),
      R.createElement(Pressable, { onPress: onClose, accessibilityLabel: 'Cancel' }),
      children,
    );
});

import ConnectShareScreen from '../src/screens/ConnectShareScreen';
import ConnectShareHost from '../src/components/connectShare/ConnectShareHost';
import { getShareState, stopConnectShare } from '../src/lib/connectShare/engine';

const { native: fake, __emit: rawEmitNative } = require('../src/lib/connectShare/native');
const { __server: server } = require('../src/services/socketService');

// Events from the phone module and the server, as React sees them.
const emitNative = async (event: any) => {
  await act(async () => {
    rawEmitNative(event);
  });
};
const fire = async (name: string, data: any) => {
  await act(async () => {
    server.fire(name, data);
  });
};

jest.setTimeout(60000);

const flush = async (ms = 0) => {
  await act(async () => {
    if (ms) jest.advanceTimersByTime(ms);
    for (let i = 0; i < 8; i += 1) await Promise.resolve();
  });
};

const texts = (tree: renderer.ReactTestRenderer) =>
  tree.root.findAll((n) => n.type === Text).map((n) => {
    const kids = ([] as any[]).concat(n.props.children);
    return kids.map((k) => (typeof k === 'string' || typeof k === 'number' ? String(k) : '')).join('');
  });
const hasText = (tree: renderer.ReactTestRenderer, text: string) => texts(tree).some((t) => t.includes(text));
const byLabel = (tree: renderer.ReactTestRenderer, label: string) => {
  const found = tree.root.findAll((n) => n.props?.accessibilityLabel === label && typeof n.props?.onPress === 'function');
  if (!found.length) throw new Error(`Nothing labelled "${label}"`);
  return found[0];
};
const press = async (tree: renderer.ReactTestRenderer, label: string) => {
  await act(async () => {
    byLabel(tree, label).props.onPress();
  });
  await flush();
};
const sentEvents = (name: string) => server.sent.filter(([event]: any) => event === name).map(([, data]: any) => data);

const deferred = () => {
  let resolve!: (value: string) => void;
  const promise = new Promise<string>((r) => (resolve = r));
  return { promise, resolve };
};

let tree: renderer.ReactTestRenderer;

beforeEach(async () => {
  jest.useFakeTimers();
  server.sent.length = 0;
  server.reply({});
  jest.clearAllMocks();
  // Bina is on this Wi-Fi; Chand is not (yet).
  let chandHere = false;
  fake.probe.mockImplementation(async (ips: string[]) => {
    if (ips.includes('192.168.1.20')) return { ip: '192.168.1.20' };
    if (ips.includes('10.0.0.3') && chandHere) return { ip: '10.0.0.3' };
    return null;
  });
  (global as any).chandJoins = () => {
    chandHere = true;
  };
  await act(async () => {
    // As in App.tsx: the screen sits in the navigator, the host after it.
    tree = renderer.create(
      <>
        <ConnectShareScreen />
        <ConnectShareHost />
      </>,
    );
  });
  await flush();
  await flush();
});

afterEach(async () => {
  await act(async () => tree.unmount());
  stopConnectShare();
  jest.useRealTimers();
});

describe('files shared from another app', () => {
  const open = async (files: any[]) => {
    mockRoute.params = { files };
    await act(async () => {
      tree.update(
        <>
          <ConnectShareScreen />
          <ConnectShareHost />
        </>,
      );
    });
    await flush();
    await flush();
  };
  const picked = () => getShareState().selection.map(({ uri, name, size, mime }) => ({ uri, name, size, mime }));

  it('are ready to send, with their own name, and are taken only once', async () => {
    const film = { uri: 'content://gallery/7', name: 'ঈদের দিন.mp4', size: 2_000_000_000, mime: 'video/mp4' };
    await open([film]);
    expect(picked()).toEqual([film]);
    expect(fake.describe).not.toHaveBeenCalled();
    expect(mockSetParams).toHaveBeenCalledWith({ files: undefined });
    expect(hasText(tree, 'ঈদের দিন.mp4') || texts(tree).some((t) => t.includes('1 item'))).toBe(true);
    await open([film]);
    expect(picked()).toHaveLength(1);
  });

  it('are measured when the other app gave no size, and left out when unreadable', async () => {
    fake.describe.mockImplementation(async ([uri]: string[]) => (uri === 'content://a/ok' ? [{ uri, name: 'x', size: 321, mime: 'x/y' }] : []));
    await open([
      { uri: 'content://a/ok', name: 'list.pdf', size: 0, mime: 'application/pdf' },
      { uri: 'content://a/gone', name: 'gone.pdf', size: 0, mime: 'application/pdf' },
    ]);
    expect(picked()).toEqual([{ uri: 'content://a/ok', name: 'list.pdf', size: 321, mime: 'application/pdf' }]);
    expect(hasText(tree, 'One file could not be read')).toBe(true);
    fake.describe.mockImplementation(async () => []);
  });
});

const phonesNearby = async () => {
  await fire('share:nearby', {
    devices: [
      {
        profileId: 'p2',
        name: 'Bina Akter',
        deviceId: 's2',
        deviceName: 'Galaxy A55',
        platform: 'android',
        connect: true,
        sameSubnet: true,
        lan: { ips: ['192.168.1.20'], port: 53317, key: 'key2' },
      },
      {
        profileId: 'p3',
        name: 'Chand Mia',
        deviceId: 's3',
        deviceName: 'Redmi 13',
        platform: 'android',
        connect: false,
        sameSubnet: false,
        lan: { ips: ['10.0.0.3'], port: 53317, key: 'key3' },
      },
    ],
  });
  await flush(2600); // one discovery round: the Wi-Fi check of both
  await flush();
};

const pickPhoto = async () => {
  fake.pick.mockResolvedValueOnce([{ uri: 'content://media/1', name: 'beach.jpg', size: 3 * 1024 * 1024, mime: 'image/jpeg' }]);
  await press(tree, 'Choose photos and videos');
};

test('opens receive mode: receiver, server hello, Wi-Fi name, NFC off', async () => {
  expect(fake.startReceiver).toHaveBeenCalledTimes(1);
  expect(fake.startReceiver.mock.calls[0][0]).toMatchObject({ pid: 'me', name: 'Ikram Hossain', device: 'Pixel 8' });
  const hello = sentEvents('share:hello').pop();
  expect(hello).toMatchObject({ visibility: 'everyone', lan: { ips: [{ ip: '192.168.1.10', prefix: 24 }], port: 53317 } });
  expect(fake.setBeacon).toHaveBeenLastCalledWith(expect.objectContaining({ pid: 'me', port: 53317 }), true);
  expect(fake.setNfcTicket).toHaveBeenLastCalledWith(expect.stringContaining('"o":53317'));
  expect(hasText(tree, 'Wi-Fi · Home WiFi')).toBe(true);
  expect(hasText(tree, 'NFC is off')).toBe(true);
  await press(tree, 'Turn on NFC');
  expect(fake.openSettings).toHaveBeenCalledWith('nfc');
  expect(hasText(tree, 'Looking for phones near you')).toBe(true);
});

test('leaves room for the status bar once, and lines up like the other menu screens', () => {
  // The app (App.tsx) already pads every screen below the status bar. This one
  // did it again, which left an empty band above the title on iPhones.
  const { SafeAreaView: PadsAgain } = require('react-native-safe-area-context');
  expect(tree.root.findAllByType(PadsAgain)).toHaveLength(0);
  const { ScrollView, StyleSheet } = require('react-native');
  const content = StyleSheet.flatten(tree.root.findAllByType(ScrollView)[0].props.contentContainerStyle);
  expect(content).toMatchObject({ padding: 16, gap: 12 });
  // The header's buttons start where the content does, not at the screen's edge.
  const RealHeader = jest.requireActual('../src/components/ScreenHeader').default;
  let header!: renderer.ReactTestRenderer;
  act(() => {
    header = renderer.create(<RealHeader title="Connect Share" onBack={() => {}} />);
  });
  const row: any = header.toJSON();
  expect(StyleSheet.flatten(row.props.style).paddingHorizontal).toBe(content.padding);
  act(() => header.unmount());
});

test('shows nearby people with their profile and whether they can be reached', async () => {
  await phonesNearby();
  expect(hasText(tree, 'Bina Akter')).toBe(true);
  expect(hasText(tree, 'Chand Mia')).toBe(true);
  expect(hasText(tree, 'NEARBY · 2')).toBe(true);
  expect(hasText(tree, 'Same Wi-Fi')).toBe(true);
  expect(hasText(tree, 'Other network')).toBe(true);
  expect(hasText(tree, 'Connect')).toBe(true);
  // Nothing picked yet: Send is off.
  expect(byLabel(tree, 'Pick files first to send').props.disabled).toBe(true);
});

test('sends over the local network, with progress, to a phone on the same Wi-Fi', async () => {
  await phonesNearby();
  await pickPhoto();
  expect(hasText(tree, '1 item · 3 MB')).toBe(true);
  const run = deferred();
  fake.sendLan.mockReturnValueOnce(run.promise);
  await press(tree, 'Send to Bina Akter');
  expect(fake.sendLan).toHaveBeenCalledTimes(1);
  const options = fake.sendLan.mock.calls[0][0];
  expect(options).toMatchObject({ ip: '192.168.1.20', port: 53317, key: 'key2', files: [{ uri: 'content://media/1', name: 'beach.jpg' }] });
  // The server is told, so Bina's phone can check it is really me.
  expect(sentEvents('share:offer').pop()).toMatchObject({ tid: options.tid, to: 'p2', via: 'lan' });
  expect(hasText(tree, 'Waiting for them to accept')).toBe(true);

  await emitNative({ type: 'accepted', tid: options.tid });
  await emitNative({ type: 'progress', tid: options.tid, bytes: 1024 * 1024, speed: 1024 * 1024, state: 'transferring' });
  await flush();
  expect(hasText(tree, 'Sending')).toBe(true);
  expect(hasText(tree, '1 MB of 3 MB · 1 MB/s · 2 s left')).toBe(true);

  await act(async () => run.resolve('done'));
  await flush();
  expect(hasText(tree, 'Sent')).toBe(true);
  expect(hasText(tree, 'Sent to Bina')).toBe(true);
  expect(getShareState().history[0]).toMatchObject({ status: 'done', direction: 'send', via: 'lan' });
});

test('asks to join the same network, then sends by itself once they can reach each other', async () => {
  await phonesNearby();
  await pickPhoto();
  fake.sendLan.mockReturnValueOnce(new Promise(() => {}));
  await press(tree, 'Send to Chand Mia');
  expect(fake.sendLan).not.toHaveBeenCalled();
  expect(hasText(tree, 'Join the same network')).toBe(true);
  expect(hasText(tree, 'Join the same Wi-Fi as Chand')).toBe(true);
  // Chand is not a connect: no internet way offered.
  expect(hasText(tree, 'Send over the internet instead')).toBe(false);
  await press(tree, 'Wi-Fi');
  expect(fake.openSettings).toHaveBeenCalledWith('wifi');

  (global as any).chandJoins();
  await flush(3100);
  await flush();
  expect(fake.sendLan).toHaveBeenCalledTimes(1);
  expect(fake.sendLan.mock.calls[0][0]).toMatchObject({ ip: '10.0.0.3', key: 'key3' });
  expect(hasText(tree, 'Join the same network')).toBe(false);
  expect(hasText(tree, 'Connected to Chand over Wi-Fi')).toBe(true);
});

test('a connect on another network can get the files over the internet instead', async () => {
  await fire('share:nearby', {
    devices: [
      {
        profileId: 'p2',
        name: 'Bina Akter',
        deviceId: 's2',
        deviceName: 'Galaxy A55',
        connect: true,
        lan: { ips: ['172.20.0.9'], port: 53317, key: 'key2b' },
      },
    ],
  });
  await flush(2600);
  await pickPhoto();
  await press(tree, 'Send to Bina Akter');
  expect(hasText(tree, 'Join the same network')).toBe(true);
  server.reply({ 'share:offer': () => ({ ok: true }) });
  await press(tree, 'Send to Bina Akter over the internet instead. Uses mobile data.');
  expect(sentEvents('share:offer').pop()).toMatchObject({ to: 'p2', via: 'live', files: [{ name: 'beach.jpg' }] });
  expect(hasText(tree, 'Join the same network')).toBe(false);
  expect(hasText(tree, 'Waiting for them to accept')).toBe(true);
});

test('receives: asks first, checks the sender with the server, saves, opens', async () => {
  server.reply({ 'share:verify': () => ({ ok: true, from: { profileId: 'p2', name: 'Bina Akter', profilePic: '' } }) });
  await emitNative({
    type: 'offer',
    tid: 'csIncoming1',
    from: { profileId: 'p2', name: 'Bina Akter', deviceName: 'Galaxy A55' },
    files: [{ name: 'notes.pdf', size: 5000, mime: 'application/pdf' }],
    total: 5000,
  });
  await flush();
  await flush();
  expect(hasText(tree, 'Files for you')).toBe(true);
  expect(hasText(tree, 'wants to send you notes.pdf')).toBe(true);
  expect(hasText(tree, 'Verified sender')).toBe(true);

  await press(tree, 'Accept files from Bina Akter');
  expect(fake.answerOffer).toHaveBeenCalledWith('csIncoming1', true);
  expect(hasText(tree, 'Files for you')).toBe(false);
  expect(hasText(tree, 'Receiving')).toBe(true);

  await emitNative({ type: 'file', tid: 'csIncoming1', index: 0, uri: 'content://media/saved/9' });
  await emitNative({ type: 'end', tid: 'csIncoming1', status: 'done', files: [{ uri: 'content://media/saved/9' }] });
  await flush();
  expect(hasText(tree, 'Received notes.pdf from Bina')).toBe(true);
  await press(tree, 'Open notes.pdf');
  expect(fake.openFile).toHaveBeenCalledWith('content://media/saved/9', 'application/pdf');
});

test('declining tells the other phone, and an unchecked sender gets a warning', async () => {
  server.reply({ 'share:verify': () => ({ ok: false }) });
  await emitNative({
    type: 'offer',
    tid: 'csIncoming2',
    from: { profileId: 'p9', name: 'Stranger' },
    files: [{ name: 'a.apk', size: 10, mime: 'application/vnd.android.package-archive' }],
    total: 10,
  });
  await flush();
  await flush(2100); // asked twice
  await flush();
  expect(hasText(tree, 'Not verified')).toBe(true);
  expect(hasText(tree, 'Only accept if you know whose phone this is')).toBe(true);
  await press(tree, 'Decline');
  expect(fake.answerOffer).toHaveBeenCalledWith('csIncoming2', false, 'declined');
  expect(hasText(tree, 'Files for you')).toBe(false);
});

// ---- other people on the same Wi-Fi who are up to no good

/** Everyone answers a probe; the fake phones too. */
const everyoneAnswers = () => fake.probe.mockImplementation(async (ips: string[]) => ({ ip: ips[0] }));
const beacon = (over: any = {}) =>
  emitNative({ type: 'peer', key: 'key2', ip: '192.168.1.66', port: 53317, profileId: 'p2', name: 'Bina Akter', deviceName: 'Galaxy A55', ...over });
const offerFrom = (tid: string, over: any = {}) =>
  emitNative({
    type: 'offer',
    tid,
    ip: '192.168.1.66',
    from: { profileId: 'p2', name: 'Bina Akter', deviceName: 'Galaxy A55' },
    files: [{ name: 'notes.pdf', size: 5000, mime: 'application/pdf' }],
    total: 5000,
    ...over,
  });
const myOtherPhone = {
  profileId: 'me',
  name: 'Ikram Hossain',
  deviceId: 's9',
  deviceName: 'Tablet',
  own: true,
  sameSubnet: true,
  lan: { ips: ['192.168.1.30'], port: 53317, key: 'key9' },
};

test('files for a connect go to the address the server knows, not to a copy of their phone', async () => {
  everyoneAnswers();
  await phonesNearby();
  await beacon();
  await flush(2600);
  expect(hasText(tree, 'NEARBY · 3')).toBe(true);
  expect(hasText(tree, 'Not verified')).toBe(true);
  await pickPhoto();
  fake.sendLan.mockReturnValue(new Promise(() => {}));
  await press(tree, 'Send to Bina Akter');
  expect(fake.sendLan.mock.calls[0][0]).toMatchObject({ ip: '192.168.1.20', key: 'key2' });
  // The copy is a row of its own; only a person can choose it.
  await press(tree, 'Send to Bina Akter, not verified');
  expect(fake.sendLan.mock.calls[1][0]).toMatchObject({ ip: '192.168.1.66' });
});

test('files that wait for a shared network are not sent by themselves to a phone nobody vouches for', async () => {
  await phonesNearby();
  await pickPhoto();
  await press(tree, 'Send to Chand Mia');
  expect(hasText(tree, 'Join the same network')).toBe(true);
  fake.probe.mockImplementation(async (ips: string[]) => (ips.includes('192.168.1.66') ? { ip: '192.168.1.66' } : null));
  const seen = async () => {
    await beacon({ key: 'key3', profileId: 'p3', name: 'Chand Mia' });
    await flush(3100);
    await flush();
  };
  await seen();
  await seen();
  expect(getShareState().needNetwork).not.toBeNull(); // the server gets a moment to confirm
  for (let i = 0; i < 4 && getShareState().needNetwork; i += 1) await seen();
  expect(fake.sendLan).not.toHaveBeenCalled();
  // Without internet it may well be Chand: the person decides.
  expect(hasText(tree, 'Join the same network')).toBe(false);
  expect(hasText(tree, 'not verified. Tap Send if you know it is their phone.')).toBe(true);
  fake.sendLan.mockReturnValueOnce(new Promise(() => {}));
  await press(tree, 'Send to Chand Mia, not verified');
  expect(fake.sendLan.mock.calls[0][0]).toMatchObject({ ip: '192.168.1.66', key: 'key3' });
});

test('only my own other phone is accepted without a question', async () => {
  server.reply({ 'share:verify': () => ({ ok: true, from: { profileId: 'me', name: 'Ikram Hossain' } }) });
  // The server vouches for the share, but this is not the address of my phone.
  await fire('share:nearby', { devices: [myOtherPhone] });
  await offerFrom('csPretend1');
  await flush(2100);
  await flush();
  expect(fake.answerOffer).not.toHaveBeenCalled();
  expect(hasText(tree, 'Files for you')).toBe(true);
  expect(hasText(tree, 'Not verified')).toBe(true);
  await press(tree, 'Decline');
  fake.answerOffer.mockClear();
  // An own phone the server does not list: vouched for, but it still asks.
  await fire('share:nearby', { devices: [] });
  await offerFrom('csPretend2');
  await flush();
  await flush();
  expect(fake.answerOffer).not.toHaveBeenCalled();
  await press(tree, 'Decline');
  fake.answerOffer.mockClear();

  await fire('share:nearby', { devices: [myOtherPhone] });
  await offerFrom('csMine0001', { ip: '192.168.1.30' });
  await flush();
  await flush();
  expect(fake.answerOffer).toHaveBeenCalledWith('csMine0001', true);
});

test('the server\'s word counts only for the files it was told about', async () => {
  const reply = { ok: true, from: { profileId: 'p2', name: 'Bina Akter' }, files: [{ name: 'notes.pdf', size: 4000 }] };
  server.reply({ 'share:verify': () => reply });
  await offerFrom('csOther0001');
  await flush(2100);
  await flush();
  expect(hasText(tree, 'Not verified')).toBe(true);
  await press(tree, 'Decline');
  reply.files[0].size = 5000;
  await offerFrom('csSame00001');
  await flush();
  await flush();
  expect(hasText(tree, 'Verified sender')).toBe(true);
});

test('"Tap + Wi-Fi" shows only after a tap this phone felt itself', async () => {
  await offerFrom('csNoTap0001', { nfc: true });
  await flush();
  expect(hasText(tree, 'Tap + Wi-Fi')).toBe(false);
  await press(tree, 'Decline');
  await emitNative({ type: 'nfcTapped', from: { p: 'p2', n: 'Bina', d: 'Galaxy' } });
  await offerFrom('csTap000001');
  await flush();
  expect(hasText(tree, 'Tap + Wi-Fi')).toBe(true);
  await press(tree, 'Decline');
  // One tap, one offer.
  await offerFrom('csTap000002', { nfc: true });
  await flush();
  expect(hasText(tree, 'Tap + Wi-Fi')).toBe(false);
});

test('an app that came as a photo asks before it opens', async () => {
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  const apk = 'application/vnd.android.package-archive';
  await offerFrom('csApp000001', { files: [{ name: 'beach.jpg', size: 10, mime: apk }] });
  await flush();
  expect(hasText(tree, 'wants to send you beach.jpg.apk')).toBe(true);
  await press(tree, 'Accept files from Bina Akter');
  await emitNative({ type: 'end', tid: 'csApp000001', status: 'done', files: [{ uri: 'content://media/saved/3' }] });
  await flush();
  await press(tree, 'Open beach.jpg.apk');
  expect(fake.openFile).not.toHaveBeenCalled();
  expect(alert).toHaveBeenCalledWith('Install an app?', expect.stringContaining('beach.jpg.apk is an app'), expect.any(Array));
  const buttons = alert.mock.calls[0][2] as any[];
  await act(async () => buttons.find((b) => b.text === 'Open').onPress());
  expect(fake.openFile).toHaveBeenCalledWith('content://media/saved/3', apk);
  alert.mockRestore();
});

test('a flood of offers and of broadcasts stops at a limit', async () => {
  for (let i = 0; i < 9; i += 1) await offerFrom(`csFlood000${i}`);
  expect(getShareState().incoming).toHaveLength(5);
  expect(fake.answerOffer.mock.calls).toEqual([5, 6, 7, 8].map((i) => [`csFlood000${i}`, false, 'busy']));
  await offerFrom('csBroken001', { files: 'nope' });
  expect(getShareState().incoming).toHaveLength(5);
  for (let i = 0; i < 70; i += 1) await beacon({ key: `flood${i}` });
  await beacon({ key: 'badport', port: 99999 });
  await beacon({ key: { toString: 1 } });
  expect(getShareState().nearby).toHaveLength(50);
});

test('online: sends to an online connect through the server', async () => {
  await press(tree, 'Online: connects anywhere');
  await flush();
  expect(hasText(tree, 'Bina Akter')).toBe(true);
  expect(hasText(tree, 'Dipu Roy')).toBe(true);
  await pickPhoto();
  // Dipu is offline.
  expect(byLabel(tree, 'Dipu Roy is offline').props.disabled).toBe(true);
  server.reply({ 'share:offer': () => ({ ok: true }) });
  fake.sendLive.mockResolvedValueOnce('done');
  await press(tree, 'Send to Bina Akter over the internet');
  const offer = sentEvents('share:offer').pop();
  expect(offer).toMatchObject({ to: 'p2', via: 'live' });
  // Bina accepts on her phone; the files go up, and the server says when she has them.
  await fire('share:answered', { tid: offer.tid, accept: true, deviceName: 'Galaxy A55' });
  await flush();
  await flush();
  expect(fake.sendLive).toHaveBeenCalledWith(expect.objectContaining({ tid: offer.tid, base: 'https://server.test', token: 'token-1' }));
  expect(hasText(tree, 'Delivering')).toBe(true);
  await fire('share:closed', { tid: offer.tid, reason: 'done' });
  await flush();
  expect(hasText(tree, 'Sent to Bina')).toBe(true);
});

test('who can see me: hidden stops the Wi-Fi broadcast but keeps NFC', async () => {
  await press(tree, 'Who can see you: Everyone nearby');
  expect(hasText(tree, 'Who can see you')).toBe(true);
  fake.setBeacon.mockClear();
  await press(tree, 'Hidden. Nobody finds you in the list. You can still send, and receive by tapping phones.');
  expect(fake.setBeacon).toHaveBeenLastCalledWith(null, true);
  expect(sentEvents('share:hello').pop()).toMatchObject({ visibility: 'hidden' });
  expect(fake.setNfcTicket).toHaveBeenLastCalledWith(expect.any(String));
});

test('leaving the screen stops receive mode', async () => {
  await act(async () => tree.unmount());
  expect(fake.stopReceiver).toHaveBeenCalled();
  expect(fake.setBeacon).toHaveBeenLastCalledWith(null, false);
  expect(sentEvents('share:bye').length).toBe(1);
  // Re-render so afterEach can unmount.
  await act(async () => {
    tree = renderer.create(<ConnectShareHost />);
  });
});
