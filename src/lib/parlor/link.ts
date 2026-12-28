// The three ways to a game's host: the server (socket), the table on this phone
// (computer and Pass and play, no internet), or a phone nearby.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useMemo } from 'react';
import { useSocket } from '../../contexts/SocketContext';
import { accountDataVersion } from '../accountDataVersion';
import { useLanStatusOf } from '../ludo/lan';
import { CONFIG } from './config';
import { parlorLan } from './lan';
import { gameRules } from './shared';
import type { ParlorKey, ParlorLink } from './types';

const { createDeviceTable, isDeviceGame } = require('./device');

/** Device games belong to the phone's account data, not to a profile that may not have loaded. */
export const DEVICE_PLAYER = 'device-player';
/** Listed in lib/accountData.ts, so each account keeps its own. */
export const storageKey = (key: ParlorKey) => `parlor.games.${key}`;

const tables = new Map<string, any>();

/** The one table on this phone for a game; a new one after the account changed. */
export const deviceTable = (key: ParlorKey): ParlorLink & { close: () => void } => {
  const name = `${key}:${accountDataVersion()}`;
  let table = tables.get(name);
  if (!table) {
    table = createDeviceTable({
      game: gameRules(key),
      profileId: DEVICE_PLAYER,
      storage: {
        load: () => AsyncStorage.getItem(storageKey(key)).then((text) => JSON.parse(text || '[]')),
        save: (records: unknown) => AsyncStorage.setItem(storageKey(key), JSON.stringify(records)),
      },
    });
    table.kind = 'device';
    table.gone = false;
    tables.set(name, table);
  }
  return table;
};

/** For tests: forget the tables, as a fresh start of the app does. */
export const resetDeviceTables = () => {
  tables.forEach((table) => table.close());
  tables.clear();
};

export const linkKind = (key: ParlorKey, gameId?: string | null): ParlorLink['kind'] => {
  if (isDeviceGame(gameId)) return 'device';
  return String(gameId || '').startsWith(CONFIG[key].lanPrefix) ? 'nearby' : 'online';
};

/** What the screen of one game talks to. All three answer the same events. */
export const useParlorLink = (key: ParlorKey, gameId?: string | null): ParlorLink => {
  const socket = useSocket();
  const lan = parlorLan(key);
  const status = useLanStatusOf(lan);
  const kind = linkKind(key, gameId);
  return useMemo(() => {
    if (kind === 'device') return deviceTable(key);
    if (kind === 'online') {
      return { kind, emit: socket.emit, on: socket.on, off: socket.off, isConnected: socket.isConnected, gone: false };
    }
    const mine = status.role !== 'none' && status.gameId === gameId;
    return { kind, emit: lan.emit, on: lan.on, off: lan.off, isConnected: mine && status.connected, gone: !mine };
  }, [kind, key, lan, socket.emit, socket.on, socket.off, socket.isConnected, status, gameId]);
};
