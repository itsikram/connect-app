// Ludo on the local network, as the screen uses it: one session for the app,
// its status as a hook, and the link (emit/on/off) a board should talk to.
// Chess builds its own with the same pieces (src/lib/chess/lan.ts).
import { useMemo, useSyncExternalStore } from 'react';
import { useSocket } from '../../../contexts/SocketContext';
import { native as phone } from '../../connectShare/native';
import { isLanGameId } from './gameHost';
import { lanNative } from './native';
import { lanAddresses } from './network';
import { createLanSession, createLanTurn, plainRandomKey, type LanGame, type LanSession, type LanStatus } from './session';

export { isLanGameId } from './gameHost';
export { lanNetwork, type LanNetwork } from './network';
export type { LanGame, LanIdentity, LanRoom, LanSession, LanStatus } from './session';
export { useGuestTap, useHostTap, type TapMode } from './useTap';

// One match at a time on this phone, whichever game it is.
const turn = createLanTurn();
const randomKey = () => phone.randomText(24) || plainRandomKey();
const sessions = new Map<LanGame | undefined, LanSession>();

/** The app's one local-network session of a game (Ludo when none is named). */
export const lanSessionOf = (game?: LanGame): LanSession => {
  let session = sessions.get(game);
  if (!session) {
    session = createLanSession({ native: lanNative, addresses: lanAddresses, turn, randomKey, ...(game ? { game } : {}) });
    sessions.set(game, session);
  }
  return session;
};

/** The other game this phone is hosting or playing nearby, if any: a new match ends it. */
export const otherLanGame = (session: LanSession): LanSession | null =>
  [...sessions.values()].find((other) => other !== session && other.getStatus().role !== 'none') || null;

export const useLanStatusOf = (session: LanSession): LanStatus =>
  useSyncExternalStore(session.subscribe, session.getStatus, session.getStatus);

/**
 * What a board talks to: the phone hosting the match for a nearby game,
 * otherwise the Connect server. Both answer the same events.
 */
export const useGameLink = (session: LanSession, gameId?: string | null) => {
  const socket = useSocket();
  const status = useLanStatusOf(session);
  const nearby = session.game.isGameId(gameId);
  return useMemo(() => {
    if (!nearby) {
      return { emit: socket.emit, on: socket.on, off: socket.off, isConnected: socket.isConnected, nearby: false, gone: false, status };
    }
    const mine = status.role !== 'none' && status.gameId === gameId;
    return {
      emit: session.emit,
      on: session.on,
      off: session.off,
      isConnected: mine && status.connected,
      nearby: true,
      // The match lived on a phone and that session is over.
      gone: !mine,
      status,
    };
  }, [nearby, session, socket.emit, socket.on, socket.off, socket.isConnected, status, gameId]);
};

export const getLanSession = () => lanSessionOf();
export const useLanStatus = () => useLanStatusOf(getLanSession());
export const useLudoLink = (gameId?: string | null) => useGameLink(getLanSession(), gameId);
