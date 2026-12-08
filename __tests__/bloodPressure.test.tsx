// Menu → Blood pressure: the copy of the website's module, typed-in readings,
// and a Bluetooth cuff through a fake react-native-ble-manager.
import React from 'react';
import renderer, { act } from 'react-test-renderer';
import { PermissionsAndroid, Platform } from 'react-native';

const mockStorage: Record<string, string> = {};

jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: {
    getItem: jest.fn(async (key: string) => mockStorage[key] ?? null),
    setItem: jest.fn(async (key: string, value: string) => {
      mockStorage[key] = value;
    }),
  },
}));
jest.mock('react-native-vector-icons/MaterialIcons', () => 'Icon', { virtual: true });
jest.mock('@react-navigation/native', () => ({
  useNavigation: () => ({ canGoBack: () => true, goBack: jest.fn() }),
  useIsFocused: () => true,
}));
jest.mock('react-native-ble-manager', () => {
  const listeners: Record<string, ((payload: any) => void)[]> = {};
  const on = (name: string) => (cb: (payload: any) => void) => {
    (listeners[name] = listeners[name] || []).push(cb);
    return { remove: () => (listeners[name] = listeners[name].filter((x) => x !== cb)) };
  };
  const api = {
    start: jest.fn(async () => {}),
    checkState: jest.fn(async () => 'on'),
    enableBluetooth: jest.fn(async () => {}),
    scan: jest.fn(async () => {}),
    stopScan: jest.fn(async () => {}),
    connect: jest.fn(async () => {}),
    disconnect: jest.fn(async () => {}),
    retrieveServices: jest.fn(async () => ({ characteristics: [] as any[] })),
    write: jest.fn(async () => {}),
    startNotification: jest.fn(async () => {}),
    createBond: jest.fn(async () => {}),
    onDiscoverPeripheral: on('discover'),
    onStopScan: on('stop'),
    onDidUpdateValueForCharacteristic: on('value'),
    onDisconnectPeripheral: on('disconnect'),
    emit: (name: string, payload: any) => (listeners[name] || []).slice().forEach((cb) => cb(payload)),
    listenerCount: (name: string) => (listeners[name] || []).length,
  };
  return {
    __esModule: true,
    default: api,
    BleState: {
      Unknown: 'unknown',
      Resetting: 'resetting',
      Unsupported: 'unsupported',
      Unauthorized: 'unauthorized',
      On: 'on',
      Off: 'off',
      TurningOn: 'turning_on',
      TurningOff: 'turning_off',
    },
  };
});

import { ThemeProvider } from '../src/contexts/ThemeContext';
import BloodPressureScreen, { STORAGE_KEY } from '../src/screens/BloodPressureScreen';
import { prepareBluetooth } from '../src/lib/bpCuffNative';

declare const __dirname: string;
const fs = require('fs');
const path = require('path');
const { render } = require('../scripts/sync-blood-pressure.js');
const ble = require('react-native-ble-manager').default;

const le16 = (v: number) => [v & 0xff, (v >> 8) & 0xff];
const measurement = (sys: number, dia: number, pulse: number) => [
  0x04,
  ...le16(sys),
  ...le16(dia),
  ...le16(0x07ff),
  ...le16(pulse),
];
const BP_CHARACTERISTICS = [
  { service: '1810', characteristic: '2a35', properties: { Indicate: 'Indicate' } },
  { service: '1810', characteristic: '2a36', properties: { Notify: 'Notify' } },
  { service: '1810', characteristic: '2a08', properties: { Write: 'Write' } },
  { service: '1810', characteristic: '2a49', properties: { Read: 'Read' } },
];

const texts = (tree: renderer.ReactTestRenderer) =>
  tree.root
    .findAll((node) => (node.type as unknown) === 'Text')
    .map((node) => node.children.map((c) => (typeof c === 'string' ? c : '')).join(''))
    .join('\n');
const press = async (tree: renderer.ReactTestRenderer, label: string | RegExp) => {
  const matches = (node: any) =>
    typeof node.props?.onPress === 'function' &&
    (typeof label === 'string' ? texts({ root: node } as any).includes(label) : label.test(texts({ root: node } as any)));
  const button = tree.root.findAll(matches)[0];
  if (!button) throw new Error(`No button ${label}`);
  await act(async () => {
    await button.props.onPress();
  });
};
const type = async (tree: renderer.ReactTestRenderer, label: string, value: string) => {
  const input = tree.root.findAll(
    (node) => typeof node.props?.onChangeText === 'function' && String(node.props.accessibilityLabel || '').startsWith(label),
  )[0];
  await act(async () => {
    input.props.onChangeText(value);
  });
};
const mounted: renderer.ReactTestRenderer[] = [];
const mount = async () => {
  let tree!: renderer.ReactTestRenderer;
  await act(async () => {
    tree = renderer.create(
      <ThemeProvider>
        <BloodPressureScreen />
      </ThemeProvider>,
    );
  });
  mounted.push(tree);
  return tree;
};

beforeEach(() => {
  Object.keys(mockStorage).forEach((key) => delete mockStorage[key]);
  jest.clearAllMocks();
  ble.checkState.mockImplementation(async () => 'on');
  ble.retrieveServices.mockImplementation(async () => ({ characteristics: BP_CHARACTERISTICS }));
});

afterEach(async () => {
  await act(async () => {
    mounted.splice(0).forEach((tree) => tree.unmount());
  });
});

describe('shared module', () => {
  const webFile = path.join(__dirname, '..', '..', 'web', 'src', 'utils', 'bloodPressure.js');

  (fs.existsSync(webFile) ? test : test.skip)('is the current copy of the website module', () => {
    const generated = render(fs.readFileSync(webFile, 'utf8'));
    const current = fs
      .readFileSync(path.join(__dirname, '..', 'src', 'lib', 'bloodPressure.ts'), 'utf8')
      .replace(/\r\n/g, '\n');
    // Out of date? Run: node scripts/sync-blood-pressure.js
    expect(current).toBe(generated);
  });
});

describe('screen', () => {
  // The first render loads the whole screen; on a cold Jest cache that alone
  // can pass the default 5 s.
  jest.setTimeout(120000);

  test('typed-in readings: checks, category, the 7-day average, saved and deleted', async () => {
    const tree = await mount();
    expect(texts(tree)).toContain('--/--');

    await type(tree, 'Top number', '80');
    await type(tree, 'Bottom number', '120');
    await press(tree, 'Save reading');
    expect(texts(tree)).toContain('must be bigger than the bottom one');

    await type(tree, 'Top number', '128');
    await type(tree, 'Bottom number', '82');
    await type(tree, 'Pulse', '70');
    await press(tree, 'Save reading');
    let shown = texts(tree);
    expect(shown).toContain('128/82');
    expect(shown).toContain('High, stage 1');
    expect(shown).toContain('take a second reading in a minute');
    expect(shown).toContain('at least two readings');

    await type(tree, 'Top number', '124');
    await type(tree, 'Bottom number', '76');
    await press(tree, 'Save reading');
    shown = texts(tree);
    expect(shown).toContain('Elevated');
    expect(shown).toContain('126/79');
    expect(shown).toContain('Average of 2 readings');
    const saved = JSON.parse(mockStorage[STORAGE_KEY]);
    expect(saved.map((r: any) => [r.systolic, r.diastolic, r.pulse, r.source])).toEqual([
      [124, 76, null, 'manual'],
      [128, 82, 70, 'manual'],
    ]);

    const remove = tree.root.findAll((node) => String(node.props?.accessibilityLabel || '').startsWith('Delete 124/76'))[0];
    await act(async () => {
      remove.props.onPress();
    });
    expect(JSON.parse(mockStorage[STORAGE_KEY])).toHaveLength(1);
  });

  test('a Bluetooth cuff: found, connected, clock set, live pressure, reading saved once, disconnects', async () => {
    const tree = await mount();
    await press(tree, 'Find cuff');
    expect(ble.start).toHaveBeenCalled();
    expect(ble.scan).toHaveBeenCalled();
    expect(texts(tree)).toContain('Looking for your cuff');

    await act(async () => {
      ble.emit('discover', { id: 'AA:BB', name: 'Headphones', advertising: {} });
      ble.emit('discover', { id: 'CC:DD', name: 'BP7150', advertising: { serviceUUIDs: ['1810'] } });
      ble.emit('discover', { id: 'EE:FF', advertising: {} }); // no name, no service: not listed
    });
    let shown = texts(tree);
    expect(shown).toContain('BP7150');
    expect(shown).toContain('Headphones');
    expect(shown).toContain('Blood pressure cuff');
    // Cuffs first.
    expect(shown.indexOf('BP7150')).toBeLessThan(shown.indexOf('Headphones'));

    await press(tree, /^BP7150/);
    expect(ble.stopScan).toHaveBeenCalled();
    expect(ble.connect).toHaveBeenCalledWith('CC:DD');
    expect(ble.write).toHaveBeenCalledWith('CC:DD', '1810', '2a08', expect.any(Array));
    expect(ble.write.mock.calls[0][3]).toHaveLength(7);
    expect(ble.startNotification).toHaveBeenCalledWith('CC:DD', '1810', '2a36');
    expect(ble.startNotification).toHaveBeenCalledWith('CC:DD', '1810', '2a35');
    expect(texts(tree)).toContain('Connected to BP7150');

    await act(async () => {
      ble.emit('value', {
        peripheral: 'CC:DD',
        service: '1810',
        characteristic: '00002a36-0000-1000-8000-00805f9b34fb',
        value: [0x00, ...le16(154), ...le16(0x07ff), ...le16(0x07ff)],
      });
    });
    expect(texts(tree)).toContain('cuff pressure 154 mmHg');

    await act(async () => {
      ble.emit('value', { peripheral: 'CC:DD', service: '1810', characteristic: '2a35', value: measurement(141, 92, 77) });
      ble.emit('value', { peripheral: 'CC:DD', service: '1810', characteristic: '2a35', value: measurement(141, 92, 77) });
      ble.emit('value', { peripheral: 'XX', service: '1810', characteristic: '2a35', value: measurement(160, 100, 80) });
    });
    shown = texts(tree);
    expect(shown).toContain('141/92');
    expect(shown).toContain('High, stage 2');
    expect(shown).toContain('Got a new reading from BP7150');
    expect(shown).toContain('from BP7150');
    const saved = JSON.parse(mockStorage[STORAGE_KEY]);
    expect(saved).toHaveLength(1);
    expect(saved[0]).toMatchObject({ systolic: 141, diastolic: 92, pulse: 77, source: 'cuff', device: 'BP7150' });

    await act(async () => {
      ble.emit('disconnect', { peripheral: 'CC:DD' });
    });
    expect(texts(tree)).toContain('Done: 1 new reading from BP7150.');
    expect(ble.listenerCount('value')).toBe(0);
    expect(texts(tree)).toContain('Find cuff');
  });

  test('a device without the blood pressure service, and Bluetooth turned off', async () => {
    ble.retrieveServices.mockImplementation(async () => ({
      characteristics: [{ service: '180d', characteristic: '2a37', properties: {} }],
    }));
    const tree = await mount();
    await press(tree, 'Find cuff');
    await act(async () => {
      ble.emit('discover', { id: 'HR', name: 'Chest strap', advertising: {} });
    });
    await press(tree, /^Chest strap/);
    expect(texts(tree)).toContain("isn't a blood pressure cuff Connect can read");
    expect(ble.disconnect).toHaveBeenCalledWith('HR');

    ble.checkState.mockImplementation(async () => 'off');
    await press(tree, 'Find cuff');
    expect(texts(tree)).toContain('Turn Bluetooth on, then try again.');
    expect(ble.scan).toHaveBeenCalledTimes(1);
  });

  test('a cuff that only sends to a paired phone is paired on Android', async () => {
    const os = Object.getOwnPropertyDescriptor(Platform, 'OS');
    const version = Object.getOwnPropertyDescriptor(Platform, 'Version');
    Object.defineProperty(Platform, 'OS', { configurable: true, get: () => 'android' });
    Object.defineProperty(Platform, 'Version', { configurable: true, get: () => 34 });
    const ask = jest.spyOn(PermissionsAndroid, 'requestMultiple');
    try {
      ask.mockResolvedValueOnce({
        'android.permission.BLUETOOTH_SCAN': 'granted',
        'android.permission.BLUETOOTH_CONNECT': 'never_ask_again',
      } as any);
      expect(await prepareBluetooth()).toMatchObject({ ok: false, reason: 'blocked' });
      ask.mockResolvedValueOnce({
        'android.permission.BLUETOOTH_SCAN': 'denied',
        'android.permission.BLUETOOTH_CONNECT': 'denied',
      } as any);
      expect(await prepareBluetooth()).toMatchObject({ ok: false, reason: 'permission' });

      ask.mockResolvedValue({
        'android.permission.BLUETOOTH_SCAN': 'granted',
        'android.permission.BLUETOOTH_CONNECT': 'granted',
      } as any);
      ble.startNotification.mockImplementation(async (_id: string, _s: string, c: string) => {
        if (c === '2a35' && !ble.createBond.mock.calls.length) throw 'Insufficient authentication';
      });
      const tree = await mount();
      await press(tree, 'Find cuff');
      expect(ask.mock.calls[ask.mock.calls.length - 1][0]).toEqual([
        'android.permission.BLUETOOTH_SCAN',
        'android.permission.BLUETOOTH_CONNECT',
      ]);
      await act(async () => {
        ble.emit('discover', { id: 'CC:DD', name: 'BP7150', advertising: { serviceUUIDs: ['00001810-0000-1000-8000-00805f9b34fb'] } });
      });
      await press(tree, /^BP7150/);
      expect(ble.createBond).toHaveBeenCalledWith('CC:DD');
      expect(texts(tree)).toContain('Connected to BP7150');
    } finally {
      ask.mockRestore();
      ble.startNotification.mockImplementation(async () => {});
      if (os) Object.defineProperty(Platform, 'OS', os);
      if (version) Object.defineProperty(Platform, 'Version', version);
    }
  });
});
