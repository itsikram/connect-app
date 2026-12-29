import { useCallback, useEffect, useState } from 'react';
import type { GameId } from '../games';
import { keepAskingGameServer } from '../keepAskingGameServer';
import { useLudoRequest } from '../ludo/useServerGame';

export interface GameRoomInfo {
  game: GameId;
  gameId: string;
  code: string;
  locked: boolean;
  isHost: boolean;
  /** Set on this screen: the server never says it again. */
  password?: string;
}
export interface RoomAnswer {
  ok: boolean;
  error?: string;
  message?: string;
  room?: GameRoomInfo | null;
  game?: GameId;
  gameId?: string;
}
type Emit = (event: string, data: any, ack?: (...args: any[]) => void) => void;
export type RoomRequest = (event: string, payload?: Record<string, any>) => Promise<RoomAnswer>;

export const useRoomRequest = (emit: Emit) => useLudoRequest(emit) as unknown as RoomRequest;

/**
 * The room of an online game that waits for players: its ID, and whether it has
 * a password. `open`: this player sits in the waiting room and is connected.
 * Games on this phone and nearby ones have none.
 */
export const useGameRoom = ({ emit, game, gameId, open }: { emit: Emit; game: GameId; gameId: string; open: boolean }) => {
  const request = useRoomRequest(emit);
  const [room, setRoom] = useState<GameRoomInfo | null>(null);
  const [password, setKept] = useState('');

  useEffect(() => {
    if (!open || !gameId) return undefined;
    let stale = false;
    const stop = keepAskingGameServer(async () => {
      const result = await request('room:get', { game, gameId });
      if (!stale && result?.ok) setRoom(result.room || null);
      return result;
    });
    return () => {
      stale = true;
      stop();
    };
  }, [request, game, gameId, open]);

  /** "" takes the password away. */
  const setPassword = useCallback(
    async (next: string) => {
      const result = await request('room:password', { game, gameId, password: next });
      if (result?.ok && result.room) {
        setRoom(result.room);
        setKept(next);
      }
      return result;
    },
    [request, game, gameId],
  );

  return { room: open && room ? { ...room, password } : null, setPassword };
};
