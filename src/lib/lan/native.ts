import { DeviceEventEmitter, NativeModules, Platform } from 'react-native';
import type { LanEvent, LanNative } from '../ludo/lan/native';
import { fromBase64, toBase64, useNativeX25519 } from './crypto';

/**
 * The sockets of "Connect without internet": Android's lan/LanLinkModule.kt,
 * on iPhone ConnectLanLinkModule.swift. The same calls as Ludo nearby
 * (lib/ludo/lan/native.ts), in a module of its own.
 */
export interface LanLinkNative extends LanNative {
  /**
   * Android: keeps the app reachable while it is off screen without internet.
   * awake: a friend is here now, so the phone must not sleep in between.
   */
  keepAlive(on: boolean, awake?: boolean, title?: string, text?: string): void;
}

const NAME = 'ConnectLanLink';

const loadModule = (): any => {
  if (Platform.OS === 'android') return NativeModules[NAME] || null;
  if (Platform.OS !== 'ios') return null;
  try {
    const core = require('expo-modules-core') as typeof import('expo-modules-core');
    return core.requireOptionalNativeModule(NAME);
  } catch {
    return null;
  }
};

const mod = loadModule();

// The key exchange in JavaScript takes a phone about a second; natively it is instant.
if (typeof mod?.x25519 === 'function') {
  useNativeX25519((secret, open) => {
    const out = fromBase64(String(mod.x25519(toBase64(secret), toBase64(open)) || ''));
    return out?.length === 32 ? out : null;
  });
}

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
  if (event.type === 'open') return { type: 'open', conn: event.conn, ip: String(event.ip || '') };
  if (event.type === 'line') return typeof event.text === 'string' ? { type: 'line', conn: event.conn, text: event.text } : null;
  if (event.type === 'close') return { type: 'close', conn: event.conn };
  return null;
};

const quietly = (call: () => unknown) => {
  try {
    const result = call() as Promise<unknown> | undefined;
    if (result && typeof result.then === 'function') result.then(undefined, () => {});
  } catch {
    /* best effort */
  }
};

let alive = false;
let releaseTask: (() => void) | null = null;
/** Runs while the Android service does (index.js): as long as it lasts, timers work off the screen. */
export const lanLinkHeadlessTask = () =>
  new Promise<void>((resolve) => {
    releaseTask?.();
    releaseTask = alive ? resolve : null;
    if (!alive) resolve();
  });

export const lanLinkNative: LanLinkNative = {
  supported: Boolean(mod),
  async listen(port) {
    return mod ? Number(await mod.listen(port)) || 0 : 0;
  },
  stopListening() {
    if (mod) quietly(() => mod.stopListening());
  },
  async connect(ip, port, timeoutMs = 4000) {
    if (!mod) throw new Error('Not available here');
    return String(await mod.connect(ip, port, timeoutMs));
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
  async scan(ips, port, hello, timeoutMs = 700) {
    if (!mod || !ips.length) return [];
    try {
      const found: unknown = JSON.parse(await mod.scan(ips, port, hello, timeoutMs));
      return Array.isArray(found) ? found.filter((e: any) => typeof e?.ip === 'string' && typeof e?.reply === 'string') : [];
    } catch {
      return [];
    }
  },
  keepAlive(on, awake = false, title = '', text = '') {
    alive = on;
    if (!on) {
      releaseTask?.();
      releaseTask = null;
    }
    if (typeof mod?.keepAlive === 'function') quietly(() => mod.keepAlive(on, awake, title, text));
  },
  onEvent(listener) {
    if (!mod) return () => {};
    const handle = (raw: unknown) => {
      const event = toEvent(raw);
      if (event) listener(event);
    };
    const sub = Platform.OS === 'ios' ? mod.addListener(NAME, (raw: any) => handle(raw?.payload)) : DeviceEventEmitter.addListener(NAME, handle);
    return () => sub.remove();
  },
};
