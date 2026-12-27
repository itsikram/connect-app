import { DeviceEventEmitter, NativeModules, Platform } from 'react-native';

/**
 * Connect Share's native side: the Android module
 * (android/.../nearby/NearbyShareModule.kt) or the iPhone one
 * (modules/connect-nearby-share/ios). Both speak the same local-network
 * protocol, so the phones send to each other. Where neither is built in
 * (Expo Go, the web build) sharing is off.
 *
 * iPhone differences: no NFC and no Wi-Fi broadcast (Apple allows neither
 * for this), so nearby phones are found through the server; files are
 * picked with the system pickers here in JavaScript; received photos and
 * videos also go to the Photos app.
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
  /** Letters and digits from the system's secure random source. */
  randomText?(length: number): string;
};

type Subscription = { remove(): void };
type IosModule = Module & {
  addListener(event: string, listener: (event: { payload?: string }) => void): Subscription;
};

function loadIosModule(): IosModule | null {
  if (Platform.OS !== 'ios') return null;
  try {
    // Loaded only on iPhone; builds without the module (Expo Go) get null.
    const core = require('expo-modules-core') as typeof import('expo-modules-core');
    return core.requireOptionalNativeModule<IosModule>('ConnectNearbyShare');
  } catch {
    return null;
  }
}

const iosMod = loadIosModule();
const mod: Module | null =
  Platform.OS === 'android' ? ((NativeModules.ConnectNearbyShare as Module) || null) : iosMod;

export const nearbySupported = Boolean(mod);
/** iPhones cannot tap with NFC or use the Wi-Fi broadcast; the screen says so. */
export const isIphone = Platform.OS === 'ios';

const parse = <T,>(text: string | null | undefined, fallback: T): T => {
  if (!text) return fallback;
  try {
    return JSON.parse(text) as T;
  } catch {
    return fallback;
  }
};

export function onNativeEvent(listener: (event: NativeEvent) => void): () => void {
  if (iosMod) {
    const sub = iosMod.addListener('ConnectNearbyShare', (raw) => {
      const event = parse<NativeEvent | null>(raw?.payload, null);
      if (!event || typeof event.type !== 'string') return;
      if (event.type === 'file') addToPhotos(event);
      listener(event);
    });
    return () => sub.remove();
  }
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
  /** Android: a share waits for the other phone, keep the share service up. */
  setBusy: (busy: boolean) => {
    if (Platform.OS === 'android') (mod as (Module & { setBusy?: (busy: boolean) => void }) | null)?.setBusy?.(busy);
  },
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
    if (iosMod) return pickOnIphone(kind);
    return parse<PickedFile[]>(await mod.pickFiles(kind), []);
  },
  thumbnail: (uri: string, size = 192) => (mod ? mod.thumbnail(uri, size) : Promise.resolve(null)),
  openFile: (uri: string, mime?: string) => (mod ? mod.openFile(uri, mime || null) : Promise.resolve(false)),
  openSettings: (kind: 'wifi' | 'hotspot' | 'nfc' | 'location') => mod?.openSettings(kind),
  setNfcTicket: (ticket: string | null) => mod?.setNfcTicket(ticket),
  setNfcReader: (enabled: boolean, hello: string | null) =>
    mod ? mod.setNfcReader(enabled, hello) : Promise.resolve(false),
  /** JavaScript here has no secure random source of its own; null when the phone cannot help. */
  randomText(length: number): string | null {
    try {
      const text = mod?.randomText?.(length);
      return typeof text === 'string' && /^[A-Za-z0-9]+$/.test(text) && text.length === length ? text : null;
    } catch {
      return null;
    }
  },
};

// ------------------------------------------------------------------ iPhone

const nameFromUri = (uri: string) => {
  const last = decodeURIComponent(uri.split('?')[0].split('/').pop() || '');
  return last || 'file';
};

/** The system pickers; sizes they leave out come from the native module. */
async function pickOnIphone(kind: 'media' | 'files'): Promise<PickedFile[]> {
  let picked: PickedFile[] = [];
  if (kind === 'media') {
    const ImagePicker = require('expo-image-picker') as typeof import('expo-image-picker');
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images', 'videos'],
      allowsMultipleSelection: true,
      selectionLimit: 0,
      quality: 1,
      exif: false,
      // The original file, not a re-encoded copy.
      preferredAssetRepresentationMode: ImagePicker.UIImagePickerPreferredAssetRepresentationMode.Current,
      videoExportPreset: ImagePicker.VideoExportPreset.Passthrough,
    });
    if (result.canceled || !result.assets) return [];
    picked = result.assets.map((asset) => ({
      uri: asset.uri,
      name: asset.fileName || nameFromUri(asset.uri),
      size: Number(asset.fileSize) || 0,
      mime: asset.mimeType || '',
    }));
  } else {
    const DocumentPicker = require('expo-document-picker') as typeof import('expo-document-picker');
    const result = await DocumentPicker.getDocumentAsync({ multiple: true, copyToCacheDirectory: true, type: '*/*' });
    if (result.canceled || !result.assets) return [];
    picked = result.assets.map((asset) => ({
      uri: asset.uri,
      name: asset.name || nameFromUri(asset.uri),
      size: Number(asset.size) || 0,
      mime: asset.mimeType || '',
    }));
  }
  const described = await native.describe(picked.map((file) => file.uri)).catch(() => [] as PickedFile[]);
  const pathOf = (uri: string) => {
    try {
      return decodeURIComponent(uri.replace(/^file:\/\//, ''));
    } catch {
      return uri;
    }
  };
  const byPath = new Map(described.map((file) => [pathOf(file.uri), file]));
  return picked.map((file) => {
    const known = byPath.get(pathOf(file.uri));
    return {
      ...file,
      size: file.size || known?.size || 0,
      mime: file.mime || known?.mime || 'application/octet-stream',
    };
  });
}

const savedToPhotos = new Set<string>();

/** Received photos and videos also go to the Photos app (they stay in Files › Connect › Connect Share). */
function addToPhotos(event: NativeEvent) {
  const uri = String(event.uri || '');
  const mime = String(event.mime || '');
  if (!uri || savedToPhotos.has(uri) || !/^(image|video)\//.test(mime)) return;
  savedToPhotos.add(uri);
  try {
    const { saveToDeviceGallery } = require('../downloads') as typeof import('../downloads');
    saveToDeviceGallery(uri).catch(() => {});
  } catch {
    /* the file is still in Files */
  }
}
