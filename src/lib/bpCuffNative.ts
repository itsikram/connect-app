/**
 * App side of a Bluetooth blood pressure cuff, through react-native-ble-manager.
 * The cuff's data format (standard Blood Pressure Profile, GATT service
 * 0x1810) is read by bloodPressure.ts, the same code the website uses.
 * The app's web build uses bpCuffNative.web.ts instead.
 */
import { PermissionsAndroid, Platform } from 'react-native';
import type BleManagerInstance from 'react-native-ble-manager';
import {
  encodeCurrentTime,
  encodeDateTime,
  parseBloodPressureMeasurement,
  parseCuffPressure,
  sameBleUuid,
} from './bloodPressure';

const SERVICE = '1810';
const MEASUREMENT = '2a35';
const CUFF_PRESSURE = '2a36';
const DATE_TIME = '2a08';
const TIME_SERVICE = '1805';
const CURRENT_TIME = '2a2b';

// BleState values of react-native-ble-manager, kept here so that importing
// this file never loads the library.
const STATE = {
  unknown: 'unknown',
  unsupported: 'unsupported',
  unauthorized: 'unauthorized',
  off: 'off',
  turningOff: 'turning_off',
};

type Ble = typeof BleManagerInstance;
let ble: Ble | null | undefined;

/**
 * The library throws as soon as it's imported when its native module isn't in
 * the build (Expo Go, an APK built before it was added), so it's loaded on
 * first use, never at app start.
 */
function loadBle(): Ble | null {
  if (ble === undefined) {
    try {
      ble = require('react-native-ble-manager').default as Ble;
    } catch {
      ble = null;
    }
  }
  return ble;
}

export const isCuffBluetoothAvailable = () => loadBle() !== null;

export type CuffDevice = { id: string; name: string; cuff: boolean };
export type ParsedCuffReading = NonNullable<ReturnType<typeof parseBloodPressureMeasurement>>;

// The app builds without strictNullChecks, where a union on `ok` doesn't
// narrow; keep one shape.
export type ReadyResult = {
  ok: boolean;
  reason?: 'permission' | 'blocked' | 'off' | 'unsupported';
  message?: string;
};

let started: Promise<void> | null = null;
const start = () => {
  if (!started) {
    started = loadBle()!.start({ showAlert: false }).catch((error: unknown) => {
      started = null;
      throw error;
    });
  }
  return started;
};

const androidVersion = () => (typeof Platform.Version === 'number' ? Platform.Version : parseInt(String(Platform.Version), 10));

async function askAndroidPermissions(): Promise<ReadyResult> {
  const wanted =
    androidVersion() >= 31
      ? [PermissionsAndroid.PERMISSIONS.BLUETOOTH_SCAN, PermissionsAndroid.PERMISSIONS.BLUETOOTH_CONNECT]
      : [PermissionsAndroid.PERMISSIONS.ACCESS_FINE_LOCATION];
  const results = await PermissionsAndroid.requestMultiple(wanted);
  const values = wanted.map((p) => results[p]);
  if (values.every((v) => v === PermissionsAndroid.RESULTS.GRANTED)) return { ok: true };
  const needs = androidVersion() >= 31 ? 'Nearby devices' : 'Location';
  if (values.some((v) => v === PermissionsAndroid.RESULTS.NEVER_ASK_AGAIN))
    return {
      ok: false,
      reason: 'blocked',
      message: `Connect needs the ${needs} permission to find your cuff. Turn it on in the app settings.`,
    };
  return { ok: false, reason: 'permission', message: `Allow ${needs} so Connect can find your cuff.` };
}

/** Permissions, then Bluetooth on. Asks the user where needed. */
export async function prepareBluetooth(): Promise<ReadyResult> {
  const BleManager = loadBle();
  if (!BleManager)
    return {
      ok: false,
      reason: 'unsupported',
      message: "This version of the app can't connect to Bluetooth cuffs. Type the reading in instead.",
    };
  if (Platform.OS === 'android') {
    const allowed = await askAndroidPermissions();
    if (!allowed.ok) return allowed;
  }
  try {
    await start();
  } catch {
    return { ok: false, reason: 'unsupported', message: "Bluetooth couldn't be started on this phone." };
  }
  let state: string = STATE.unknown;
  try {
    state = await BleManager.checkState();
  } catch {
    /* checked again below by trying */
  }
  if (state === STATE.unsupported)
    return { ok: false, reason: 'unsupported', message: "This phone doesn't support Bluetooth Low Energy." };
  if (state === STATE.unauthorized)
    return { ok: false, reason: 'blocked', message: 'Allow Bluetooth for Connect in Settings to read your cuff.' };
  if (state === STATE.off || state === STATE.turningOff) {
    if (Platform.OS === 'android') {
      try {
        await BleManager.enableBluetooth();
        return { ok: true };
      } catch {
        /* the user said no */
      }
    }
    return { ok: false, reason: 'off', message: 'Turn Bluetooth on, then try again.' };
  }
  return { ok: true };
}

/**
 * Looks for nearby Bluetooth devices. Cuffs that advertise the blood pressure
 * service are marked; some only show their name, so named devices are listed
 * too.
 */
export function scanForCuffs(
  onFound: (device: CuffDevice) => void,
  onEnd: () => void,
  seconds = 20,
): { stop: () => void } {
  const BleManager = loadBle()!;
  let ended = false;
  const end = () => {
    if (ended) return;
    ended = true;
    found.remove();
    stopped.remove();
    onEnd();
  };
  const found = BleManager.onDiscoverPeripheral((peripheral) => {
    const advertised = peripheral.advertising?.serviceUUIDs || [];
    const cuff = advertised.some((uuid) => sameBleUuid(uuid, SERVICE));
    const name = peripheral.name || peripheral.advertising?.localName || '';
    if (!cuff && !name) return;
    onFound({ id: peripheral.id, name: name || 'Blood pressure cuff', cuff });
  });
  const stopped = BleManager.onStopScan(end);
  BleManager.scan({ serviceUUIDs: [], seconds, allowDuplicates: false }).catch(end);
  return {
    stop: () => {
      BleManager.stopScan().catch(() => {});
      end();
    },
  };
}

export class CuffError extends Error {
  code: 'not-cuff' | 'connect' | 'notify';
  constructor(code: CuffError['code'], message: string) {
    super(message);
    this.code = code;
  }
}

type Handlers = {
  onPressure?: (mmHg: number) => void;
  onReading: (reading: ParsedCuffReading) => void;
  onDisconnect?: () => void;
};

/**
 * Connects, sets the cuff's clock where it allows it, and listens. Cuffs send
 * the finished reading, often followed by their memory, and usually
 * disconnect by themselves afterwards.
 */
export async function connectToCuff(device: CuffDevice, handlers: Handlers): Promise<{ disconnect: () => void }> {
  const BleManager = loadBle()!;
  const { id } = device;
  try {
    await BleManager.connect(id);
  } catch {
    throw new CuffError('connect', `Couldn't connect to ${device.name}. Make sure its Bluetooth symbol is blinking and try again.`);
  }
  let closed = false;
  const subscriptions: { remove: () => void }[] = [];
  const cleanup = () => {
    closed = true;
    subscriptions.splice(0).forEach((s) => s.remove());
  };
  const disconnect = () => {
    if (closed) return;
    cleanup();
    BleManager.disconnect(id).catch(() => {});
  };
  try {
    const info = await BleManager.retrieveServices(id);
    const has = (service: string, characteristic: string) =>
      (info.characteristics || []).some(
        (c) => sameBleUuid(c.service, service) && sameBleUuid(c.characteristic, characteristic),
      );
    if (!has(SERVICE, MEASUREMENT))
      throw new CuffError(
        'not-cuff',
        `${device.name} isn't a blood pressure cuff Connect can read (it doesn't use the standard Bluetooth blood pressure profile).`,
      );

    subscriptions.push(
      BleManager.onDidUpdateValueForCharacteristic(({ peripheral, characteristic, value }) => {
        if (peripheral !== id || closed) return;
        if (sameBleUuid(characteristic, MEASUREMENT)) {
          const reading = parseBloodPressureMeasurement(value, Date.now());
          if (reading) handlers.onReading(reading);
        } else if (sameBleUuid(characteristic, CUFF_PRESSURE)) {
          const mmHg = parseCuffPressure(value);
          if (mmHg !== null && handlers.onPressure) handlers.onPressure(mmHg);
        }
      }),
      BleManager.onDisconnectPeripheral(({ peripheral }) => {
        if (peripheral !== id || closed) return;
        cleanup();
        if (handlers.onDisconnect) handlers.onDisconnect();
      }),
    );

    const now = new Date();
    try {
      if (has(SERVICE, DATE_TIME)) await BleManager.write(id, SERVICE, DATE_TIME, encodeDateTime(now));
      else if (has(TIME_SERVICE, CURRENT_TIME))
        await BleManager.write(id, TIME_SERVICE, CURRENT_TIME, encodeCurrentTime(now));
    } catch {
      /* the cuff keeps its own time */
    }
    if (has(SERVICE, CUFF_PRESSURE)) await BleManager.startNotification(id, SERVICE, CUFF_PRESSURE).catch(() => {});
    try {
      await BleManager.startNotification(id, SERVICE, MEASUREMENT);
    } catch {
      // Many cuffs only send readings to a paired phone.
      if (Platform.OS !== 'android') throw new CuffError('notify', `${device.name} didn't allow reading. Pair it and try again.`);
      try {
        await BleManager.createBond(id);
        await BleManager.startNotification(id, SERVICE, MEASUREMENT);
      } catch {
        throw new CuffError(
          'notify',
          `${device.name} didn't allow reading. Put it in pairing mode (see its manual) and connect again.`,
        );
      }
    }
  } catch (error) {
    disconnect();
    if (error instanceof CuffError) throw error;
    throw new CuffError('connect', `Couldn't read ${device.name}. Turn it off and on and try again.`);
  }
  return { disconnect };
}
