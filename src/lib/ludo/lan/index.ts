// Ludo on the local network, as the screen uses it: one session for the app,
// its status as a hook, and the link (emit/on/off) a board should talk to.
import { useMemo, useSyncExternalStore } from 'react';
import { useSocket } from '../../../contexts/SocketContext';
import { isLanGameId } from './gameHost';
import { lanNative } from './native';
import { lanAddresses } from './network';
import { createLanSession, type LanSession, type LanStatus } from './session';

export { isLanGameId } from './gameHost';
export { lanNetwork, type LanNetwork } from './network';
export type { LanIdentity, LanRoom, LanStatus } from './session';
export { useGuestTap, useHostTap, type TapMode } from './useTap';

let session: LanSession | null = null;

/** The app's one local-network session (a phone hosts or joins one match at a time). */
export const getLanSession = (): LanSession => {
  if (!session) session = createLanSession({ native: lanNative, addresses: lanAddresses });
  return session;
};

export const useLanStatus = (): LanStatus => {
  const lan = getLanSession();
  return useSyncExternalStore(lan.subscribe, lan.getStatus, lan.getStatus);
};

/**
 * What a board talks to: the phone hosting the match for a nearby game,
 * otherwise the Connect server. Both answer the same events.
 */
export const useLudoLink = (gameId?: string | null) => {
  const socket = useSocket();
  const status = useLanStatus();
  const nearby = isLanGameId(gameId);
  return useMemo(() => {
    if (!nearby) {
      return { emit: socket.emit, on: socket.on, off: socket.off, isConnected: socket.isConnected, nearby: false, gone: false, status };
    }
    const lan = getLanSession();
    const mine = status.role !== 'none' && status.gameId === gameId;
    return {
      emit: lan.emit,
      on: lan.on,
      off: lan.off,
      isConnected: mine && status.connected,
      nearby: true,
      // The match lived on a phone and that session is over.
      gone: !mine,
      status,
    };
  }, [nearby, socket.emit, socket.on, socket.off, socket.isConnected, status, gameId]);
};
