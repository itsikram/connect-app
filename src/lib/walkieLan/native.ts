import { DeviceEventEmitter, NativeModules, Platform } from 'react-native';
import type { LanEvent, LanNative } from '../ludo/lan/native';

/**
 * The sockets of the walkie-talkie with no internet: Android's
 * walkie/WalkieLanModule.kt, on iPhone ConnectWalkieLanModule.swift. The same
 * calls as Ludo nearby (lib/ludo/lan/native.ts), in a module of its own, so a
 * game and a walkie-talkie never see each other's connections.
 */
export type WalkieLanNative = Omit<LanNative, 'onEvent'> & {
  onEvent(listener: (event: LanEvent | { type: 'call' }) => void): () => void;
  /** While on, a phone or Connect call that starts is reported once. */
  watchCalls(on: boolean): void;
};

const NAME = 'ConnectWalkieLan';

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

const toEvent = (raw: unknown): any => {
  let event: any = raw;
  if (typeof raw === 'string') {
    try {
      event = JSON.parse(raw);
    } catch {
      return null;
    }
  }
  if (event?.type === 'call') return { type: 'call' };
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
    /* closing is best effort */
  }
};

export const walkieLanNative: WalkieLanNative = {
  supported: Boolean(mod),
  async listen(port) {
    if (!mod) return 0;
    return Number(await mod.listen(port)) || 0;
  },
  stopListening() {
    if (mod) quietly(() => mod.stopListening());
  },
  async connect(ip, port, timeoutMs = 4000) {
    if (!mod) throw new Error('Nearby walkie-talkie is not available here');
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
      return Array.isArray(found)
        ? found.filter((e: any) => typeof e?.ip === 'string' && typeof e?.reply === 'string')
        : [];
    } catch {
      return [];
    }
  },
  watchCalls(on) {
    if (mod) quietly(() => mod.watchCalls(on));
  },
  onEvent(listener) {
    if (!mod) return () => {};
    const handle = (raw: unknown) => {
      const event = toEvent(raw);
      if (event) listener(event);
    };
    const sub =
      Platform.OS === 'ios'
        ? mod.addListener(NAME, (raw: any) => handle(raw?.payload))
        : DeviceEventEmitter.addListener(NAME, handle);
    return () => sub.remove();
  },
};
