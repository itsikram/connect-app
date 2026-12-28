// Games against the computer and two on one phone, as the screens use them:
// one host per game for the app, the saved games as a hook, and the link a
// board talks to. See host.ts.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { AppState } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useGameLink } from '../ludo/lan';
import type { LanSession } from '../ludo/lan/session';
import { createDeviceGames, type DeviceGame, type DeviceGames } from './host';

export { isDeviceSetup, type DeviceGame, type DeviceGames } from './host';

const all = new Map<DeviceGame, DeviceGames>();

export const deviceGamesOf = (spec: DeviceGame): DeviceGames => {
  let games = all.get(spec);
  if (!games) {
    const made = createDeviceGames({ spec, storage: AsyncStorage });
    games = made;
    all.set(spec, made);
    AppState.addEventListener('change', (state) => {
      if (state !== 'active') void made.flush();
    });
  }
  return games;
};

/** This person's saved games on this phone, newest first; null until they are read. */
export const useDeviceGames = <T,>(spec: DeviceGame, me: string, focused: boolean) => {
  const games = deviceGamesOf(spec);
  const [list, setList] = useState<T[] | null>(null);
  const refresh = useCallback(async () => {
    void games.open(me);
    setList((await games.list()) as T[]);
  }, [games, me]);
  useEffect(() => {
    if (!me || !focused) return undefined;
    let here = true;
    const update = () => void games.list().then((next) => here && setList(next as T[]));
    void games.open(me);
    update();
    const changed = `${spec.game.prefix}:device-games`;
    games.on(changed, update);
    return () => {
      here = false;
      games.off(changed, update);
    };
  }, [games, spec, me, focused]);
  return { games, list, refresh };
};

/** The saved games of this phone and those of the server, newest first. */
export const allGames = <T extends { updatedAt?: number }>(here: T[] | null, server: T[] | null): T[] | null => {
  if (!here && !server) return null;
  return [...(here || []), ...(server || [])].sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
};

/**
 * What a board talks to: this phone itself for a game that lives here,
 * otherwise what useGameLink gives (a nearby phone or the Connect server).
 */
export const useAnyGameLink = (session: LanSession, spec: DeviceGame, gameId: string | null | undefined, me: string) => {
  const link = useGameLink(session, gameId);
  const games = deviceGamesOf(spec);
  const here = games.isMine(gameId);
  if (here && me) void games.open(me);
  const own = useMemo(
    () => ({ emit: games.emit, on: games.on, off: games.off, isConnected: true, nearby: false, gone: false, status: link.status, here: true }),
    [games, link.status],
  );
  const other = useMemo(() => ({ ...link, here: false }), [link]);
  return here ? own : other;
};
