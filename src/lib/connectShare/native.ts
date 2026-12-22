import { DeviceEventEmitter, NativeModules, Platform } from 'react-native';

/**
 * Connect Share's Android module (android/.../nearby/NearbyShareModule.kt).
 * Elsewhere (iPhone, web build) it is missing: nearby sharing is then off and
 * only live sharing through the server is offered.
 */
export type LocalAddress = { ip: string; prefix: number; iface: string; hotspot: boolean };
export type NativeNetwork = {
  type: 'wifi' | 'hotspot' | 'ethernet' | 'cellular' | 'none';
  ssid: string | null;
  wifiEnabled: boolean;
  hotspot: boolean;
  internet: boolean;
  ips: LocalAddress[];
};
export type NfcState = { supported: boolean; enabled: boolean; hce: boolean; reader: boolean };
export type NativeInfo = {
  deviceName: string;
  network: NativeNetwork;
  nfc: NfcState;
  receiver: { running: boolean; port: number };
  sdk: number;
};
export type PickedFile = { uri: string; name: string; size: number; mime: string };
export type NativeEvent = { type: string; [key: string]: any };
export type EndStatus = 'done' | 'failed' | 'cancelled' | 'declined' | 'expired';

type Module = {
  getInfo(): Promise<string>;
  getNetwork(): Promise<string>;
  startReceiver(card: Record<string, string>, key: string): Promise<number>;
  stopReceiver(): void;
  answerOffer(tid: string, accept: boolean, reason: string | null): Promise<boolean>;
  setBeacon(payload: Record<string, string | number> | null, listen: boolean): void;
  probe(ips: string[], port: number, key: string, timeoutMs: number): Promise<string | null>;
  sendLan(options: Record<string, unknown>): Promise<EndStatus>;
  sendLive(options: Record<string, unknown>): Promise<EndStatus>;
  receiveLive(options: Record<string, unknown>): Promise<EndStatus>;
  cancel(tid: string): void;
  getTransfers(): Promise<string>;
  describeFiles(uris: string[]): Promise<string>;
  pickFiles(kind: 'media' | 'files'): Promise<string>;
  thumbnail(uri: string, size: number): Promise<string | null>;
  openFile(uri: string, mime: string | null): Promise<boolean>;
  openSettings(kind: 'wifi' | 'hotspot' | 'nfc' | 'location'): void;
  nfcState(): Promise<string>;
  setNfcTicket(ticket: string | null): void;
  setNfcReader(enabled: boolean, hello: string | null): Promise<boolean>;
};

const mod: Module | null =
  Platform.OS === 'android' ? ((NativeModules.ConnectNearbyShare as Module) || null) : null;

export const nearbySupported = Boolean(mod);

const parse = <T,>(text: string | null | undefined, fallback: T): T => {
  if (!text) return fallback;
  try {
    return JSON.parse(text) as T;
  } catch {
    return fallback;
  }
};

export function onNativeEvent(listener: (event: NativeEvent) => void): () => void {
  if (!mod) return () => {};
  const sub = DeviceEventEmitter.addListener('ConnectNearbyShare', (raw: unknown) => {
    const event = typeof raw === 'string' ? parse<NativeEvent | null>(raw, null) : (raw as NativeEvent);
    if (event && typeof event.type === 'string') listener(event);
  });
  return () => sub.remove();
}

const NO_NETWORK: NativeNetwork = { type: 'none', ssid: null, wifiEnabled: false, hotspot: false, internet: false, ips: [] };
const NO_NFC: NfcState = { supported: false, enabled: false, hce: false, reader: false };

export const native = {
  async info(): Promise<NativeInfo | null> {
    if (!mod) return null;
    return parse<NativeInfo | null>(await mod.getInfo(), null);
  },
  async network(): Promise<NativeNetwork> {
    if (!mod) return NO_NETWORK;
    return parse<NativeNetwork>(await mod.getNetwork(), NO_NETWORK);
  },
  async nfc(): Promise<NfcState> {
    if (!mod) return NO_NFC;
    return parse<NfcState>(await mod.nfcState(), NO_NFC);
  },
  startReceiver: (card: Record<string, string>, key: string) => (mod ? mod.startReceiver(card, key) : Promise.resolve(0)),
  stopReceiver: () => mod?.stopReceiver(),
  answerOffer: (tid: string, accept: boolean, reason?: string) =>
    mod ? mod.answerOffer(tid, accept, reason || null) : Promise.resolve(false),
  setBeacon: (payload: Record<string, string | number> | null, listen: boolean) => mod?.setBeacon(payload, listen),
  async probe(ips: string[], port: number, key: string, timeoutMs = 1500): Promise<{ ip: string } | null> {
    if (!mod || !ips.length || !port || !key) return null;
    return parse<{ ip: string } | null>(await mod.probe(ips, port, key, timeoutMs), null);
  },
  sendLan: (options: Record<string, unknown>) => (mod ? mod.sendLan(options) : Promise.resolve<EndStatus>('failed')),
  sendLive: (options: Record<string, unknown>) => (mod ? mod.sendLive(options) : Promise.resolve<EndStatus>('failed')),
  receiveLive: (options: Record<string, unknown>) =>
    mod ? mod.receiveLive(options) : Promise.resolve<EndStatus>('failed'),
  cancel: (tid: string) => mod?.cancel(tid),
  async transfers(): Promise<any[]> {
    if (!mod) return [];
    return parse<any[]>(await mod.getTransfers(), []);
  },
  async describe(uris: string[]): Promise<PickedFile[]> {
    if (!mod || !uris.length) return [];
    return parse<PickedFile[]>(await mod.describeFiles(uris), []);
  },
  async pick(kind: 'media' | 'files'): Promise<PickedFile[]> {
    if (!mod) return [];
    return parse<PickedFile[]>(await mod.pickFiles(kind), []);
  },
  thumbnail: (uri: string, size = 192) => (mod ? mod.thumbnail(uri, size) : Promise.resolve(null)),
  openFile: (uri: string, mime?: string) => (mod ? mod.openFile(uri, mime || null) : Promise.resolve(false)),
  openSettings: (kind: 'wifi' | 'hotspot' | 'nfc' | 'location') => mod?.openSettings(kind),
  setNfcTicket: (ticket: string | null) => mod?.setNfcTicket(ticket),
  setNfcReader: (enabled: boolean, hello: string | null) =>
    mod ? mod.setNfcReader(enabled, hello) : Promise.resolve(false),
};
