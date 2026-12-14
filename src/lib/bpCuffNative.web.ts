/**
 * The app's web build has no Bluetooth module, so Metro never bundles
 * react-native-ble-manager there: the Blood pressure screen offers typed-in
 * readings only. (The website, connect-bd.online/blood-pressure, reads cuffs
 * through Web Bluetooth.)
 */
export type { CuffDevice, ParsedCuffReading, ReadyResult } from './bpCuffNative';

export class CuffError extends Error {
  code: 'not-cuff' | 'connect' | 'notify';
  constructor(code: CuffError['code'], message: string) {
    super(message);
    this.code = code;
  }
}

export const isCuffBluetoothAvailable = () => false;

export async function prepareBluetooth() {
  return {
    ok: false,
    reason: 'unsupported' as const,
    message: "This version of the app can't connect to Bluetooth cuffs. Type the reading in instead.",
  };
}

export function scanForCuffs(_onFound: unknown, onEnd: () => void) {
  onEnd();
  return { stop: () => {} };
}

export async function connectToCuff(): Promise<{ disconnect: () => void }> {
  throw new CuffError('connect', "This version of the app can't connect to Bluetooth cuffs.");
}
