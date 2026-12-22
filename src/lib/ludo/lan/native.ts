import { DeviceEventEmitter, NativeModules, Platform } from 'react-native';

/**
 * Ludo on the local network, native side: the Android module
 * (android/.../ludo/LudoLanModule.kt) or the iPhone one
 * (modules/connect-nearby-share/ios/ConnectLudoLanModule.swift). Both pass
 * the same lines of text over plain TCP sockets, so iPhones and Android
 * phones on one Wi-Fi or hotspot play together with no internet. Where
 * neither is built in (Expo Go, the web build) `supported` is false and
 * every call does nothing.
 *
 * Raw sockets on purpose, like Connect Share: the app forbids clear-text
 * HTTP, so fetch() to an address on the Wi-Fi does not work on Android.
 *
 * One message is one line: `send` adds the "\n", so the text itself must
 * not hold a line break (JSON.stringify never makes one). A line can be up
 * to 512 KB; a `scan` reply up to 16 KB.
 *
 * Each connection's events come in order: `open` (only for connections the
 * server accepted), its `line`s, then `close` exactly once.
 */
export type LanEvent =
  | { type: 'open'; conn: string; ip: string }
  | { type: 'line'; conn: string; text: string }
  | { type: 'close'; conn: string };

export interface LanNative {
  supported: boolean;
  /**
   * Starts the server on `port`, or on one of the next nine when it is
   * taken, and resolves the port it got (the current one when already
   * listening). Resolves 0 where there is no native module; rejects when no
   * port could be opened.
   */
  listen(port: number): Promise<number>;
  /** Stops the server and closes the connections it accepted. */
  stopListening(): void;
  /** Resolves the new connection's id; rejects (code `connect_failed`) when nobody answers in time. */
  connect(ip: string, port: number, timeoutMs?: number): Promise<string>;
  /** True once the line is written; false (never a rejection) when the connection is closed or the write failed. */
  send(conn: string, text: string): Promise<boolean>;
  /** Lines already given to `send` still go out first, for up to a second. */
  close(conn: string): void;
  /**
   * Sends `hello` as one line to every address and collects the first line
   * each one answers with. Never rejects. The phones asked see this as a
   * normal connection: `open`, a `line` with the hello, then `close`.
   */
  scan(ips: string[], port: number, hello: string, timeoutMs?: number): Promise<{ ip: string; reply: string }[]>;
  onEvent(listener: (event: LanEvent) => void): () => void;
}

type Module = TapModule & {
  listen(port: number): Promise<number>;
  // No result on Android; a promise on iPhone, where these are queued calls.
  stopListening(): void | Promise<void>;
  connect(ip: string, port: number, timeoutMs: number): Promise<string>;
  send(conn: string, text: string): Promise<boolean>;
  close(conn: string): void | Promise<void>;
  scan(ips: string[], port: number, hello: string, timeoutMs: number): Promise<string>;
};

/** Tap to join. Android has the card and the reader, iPhone has the scan; builds before it have none. */
type TapModule = {
  nfcState?(): Promise<string>;
  nfcSetCard?(card: string | null): void;
  nfcSetReader?(enabled: boolean, hello: string | null, breaks: boolean): Promise<boolean>;
  nfcOpenSettings?(): void;
  nfcScan?(hello: string, prompt: string, doneText: string): Promise<string>;
  nfcCancel?(): void | Promise<void>;
};

type Subscription = { remove(): void };
type IosModule = Module & {
  addListener(event: string, listener: (event: { payload?: string }) => void): Subscription;
};

const NAME = 'ConnectLudoLan';
const CONNECT_TIMEOUT_MS = 4000;
const SCAN_TIMEOUT_MS = 700;

function loadIosModule(): IosModule | null {
  if (Platform.OS !== 'ios') return null;
  try {
    // Loaded only on iPhone; builds without the module (Expo Go) get null.
    const core = require('expo-modules-core') as typeof import('expo-modules-core');
    return core.requireOptionalNativeModule<IosModule>(NAME);
  } catch {
    return null;
  }
}

const iosMod = loadIosModule();
const mod: Module | null = Platform.OS === 'android' ? ((NativeModules[NAME] as Module) || null) : iosMod;

/** The native side sends each event as a JSON string. */
const toEvent = (raw: unknown): LanEvent | null => {
  let event: any = raw;
  if (typeof raw === 'string') {
    try {
      event = JSON.parse(raw);
    } catch {
      return null;
    }
  }
  if (!event || typeof event.conn !== 'string' || !event.conn) return null;
  if (event.type === 'open') return { type: 'open', conn: event.conn, ip: typeof event.ip === 'string' ? event.ip : '' };
  if (event.type === 'line') return typeof event.text === 'string' ? { type: 'line', conn: event.conn, text: event.text } : null;
  if (event.type === 'close') return { type: 'close', conn: event.conn };
  return null;
};

/** For calls with nothing to wait for: a failure inside them must not become an unhandled rejection. */
const quietly = (call: () => unknown) => {
  try {
    const result = call() as Promise<unknown> | undefined;
    if (result && typeof result.then === 'function') result.then(undefined, () => {});
  } catch {
    /* closing is best effort */
  }
};

const failed = (code: string, message: string) => Object.assign(new Error(message), { code });

export const lanNative: LanNative = {
  supported: Boolean(mod),

  async listen(port) {
    if (!mod) return 0;
    return Number(await mod.listen(Math.round(port))) || 0;
  },

  stopListening() {
    if (mod) quietly(() => mod.stopListening());
  },

  async connect(ip, port, timeoutMs = CONNECT_TIMEOUT_MS) {
    if (!mod) throw failed('connect_failed', 'Playing nearby is not available here');
    const conn = await mod.connect(ip, Math.round(port), Math.round(timeoutMs));
    if (typeof conn !== 'string' || !conn) throw failed('connect_failed', 'Could not connect');
    return conn;
  },

  async send(conn, text) {
    if (!mod || !conn) return false;
    try {
      return (await mod.send(conn, text)) === true;
    } catch {
      return false;
    }
  },

  close(conn) {
    if (mod && conn) quietly(() => mod.close(conn));
  },

  async scan(ips, port, hello, timeoutMs = SCAN_TIMEOUT_MS) {
    if (!mod || !ips.length) return [];
    try {
      const found: unknown = JSON.parse(await mod.scan(ips, Math.round(port), hello, Math.round(timeoutMs)));
      if (!Array.isArray(found)) return [];
      return found
        .filter((entry) => entry && typeof entry.ip === 'string' && typeof entry.reply === 'string')
        .map((entry) => ({ ip: entry.ip as string, reply: entry.reply as string }));
    } catch {
      return [];
    }
  },

  onEvent(listener) {
    if (iosMod) {
      const sub = iosMod.addListener(NAME, (raw) => {
        const event = toEvent(raw?.payload);
        if (event) listener(event);
      });
      return () => sub.remove();
    }
    if (!mod) return () => {};
    const sub = DeviceEventEmitter.addListener(NAME, (raw: unknown) => {
      const event = toEvent(raw);
      if (event) listener(event);
    });
    return () => sub.remove();
  },
};

// ------------------------------------------------------------ tap to join

/**
 * NFC for "tap phones to join" (./tap.ts says what the phones tell each other).
 *  - Android answers as a card (`setCard`) and reads other phones
 *    (`setReader`); what happens arrives through `onEvent`.
 *  - An iPhone can only read, one scan at a time under Apple's own sheet
 *    (`scan`), and only in a build signed with a paid Apple developer
 *    account: a sideloaded build has `sideload` set and no NFC.
 */
export type TapEvent =
  /** This phone read the other phone's card. */
  | { type: 'card'; text: string }
  /** The other phone read this one and wrote its card to it. */
  | { type: 'tapped'; text: string }
  /** not_a_phone, not_ready (the other phone is not in Ludo nearby), not_connect, lost */
  | { type: 'error'; code: string };

export interface TapState {
  /** This phone has NFC. */
  supported: boolean;
  /** And it is switched on. */
  enabled: boolean;
  /** It can answer as a card (Android only). */
  hce: boolean;
}

export interface TapScan {
  card?: string;
  /** This phone's own card reached the other phone. */
  written?: boolean;
  /** cancelled, timeout, busy, unavailable, not_ready, not_connect, lost, failed */
  error?: string;
}

export interface TapNative {
  kind: 'android' | 'ios' | 'none';
  /** An iPhone build that Apple does not let use NFC (signed with a free Apple ID). */
  sideload: boolean;
  state(): Promise<TapState>;
  setCard(card: string | null): void;
  setReader(on: boolean, hello: string | null, breaks: boolean): Promise<boolean>;
  scan(hello: string, prompt: string, doneText: string): Promise<TapScan>;
  cancelScan(): void;
  openSettings(): void;
  onEvent(listener: (event: TapEvent) => void): () => void;
}

const NO_TAP: TapState = { supported: false, enabled: false, hce: false };

const sideloadBuild = (() => {
  if (Platform.OS !== 'ios') return false;
  try {
    return require('expo-constants').default?.expoConfig?.extra?.sideload === true;
  } catch {
    return false;
  }
})();

const tapKind: TapNative['kind'] =
  Platform.OS === 'android' && typeof mod?.nfcSetReader === 'function'
    ? 'android'
    : Platform.OS === 'ios' && !sideloadBuild && typeof mod?.nfcScan === 'function'
      ? 'ios'
      : 'none';

const toTapEvent = (raw: unknown): TapEvent | null => {
  let event: any = raw;
  if (typeof raw === 'string') {
    try {
      event = JSON.parse(raw);
    } catch {
      return null;
    }
  }
  if (!event || typeof event.text !== 'string') return null;
  if (event.type === 'nfcCard') return { type: 'card', text: event.text };
  if (event.type === 'nfcTapped') return { type: 'tapped', text: event.text };
  if (event.type === 'nfcError') return { type: 'error', code: event.text };
  return null;
};

export const tapNative: TapNative = {
  kind: tapKind,
  sideload: sideloadBuild,

  async state() {
    if (tapKind === 'none' || !mod?.nfcState) return NO_TAP;
    try {
      const state = JSON.parse(await mod.nfcState());
      return { supported: state?.supported === true, enabled: state?.enabled === true, hce: state?.hce === true };
    } catch {
      return NO_TAP;
    }
  },

  setCard(card) {
    if (tapKind === 'android') quietly(() => mod!.nfcSetCard!(card || null));
  },

  async setReader(on, hello, breaks) {
    if (tapKind !== 'android') return false;
    try {
      return (await mod!.nfcSetReader!(on, hello || null, breaks)) === true;
    } catch {
      return false;
    }
  },

  async scan(hello, prompt, doneText) {
    if (tapKind !== 'ios') return { error: 'unavailable' };
    try {
      const result = JSON.parse(await mod!.nfcScan!(hello, prompt, doneText));
      if (typeof result?.card === 'string' && result.card) return { card: result.card, written: result.written === true };
      return { error: typeof result?.error === 'string' ? result.error : 'failed' };
    } catch {
      return { error: 'failed' };
    }
  },

  cancelScan() {
    if (tapKind === 'ios') quietly(() => mod!.nfcCancel!());
  },

  openSettings() {
    if (tapKind === 'android') quietly(() => mod!.nfcOpenSettings!());
  },

  onEvent(listener) {
    if (tapKind !== 'android') return () => {};
    const sub = DeviceEventEmitter.addListener(NAME, (raw: unknown) => {
      const event = toTapEvent(raw);
      if (event) listener(event);
    });
    return () => sub.remove();
  },
};
