import { useCallback, useEffect, useRef, useState } from 'react';
import api from '../api';
import { useSocket } from '../../contexts/SocketContext';
import type { ChessInvite } from './types';

const normalize = (invite: ChessInvite): ChessInvite => ({ ...invite, from: invite.from || invite.by, by: invite.by || invite.from });

/** Clears the bell's notification of an invitation that has been answered. */
export const resolveChessInvite = (gameId: string, inviterId?: string | null) => {
  api.post('/notification/resolve-chess-invite', { gameId, inviterId }).catch(() => null);
};

/**
 * Open chess invites for this player. The server keeps them until they are
 * accepted, declined or withdrawn. `latest` is one that just arrived.
 */
export const useChessInvites = ({
  me,
  currentGameId,
  focused,
  playSound,
}: {
  me: string;
  currentGameId: string | null;
  /** This is the chess screen in front: the menu stays open behind a game. */
  focused: boolean;
  playSound: (name: string) => void;
}) => {
  const { emit, on, off, isConnected } = useSocket();
  const [invites, setInvites] = useState<ChessInvite[]>([]);
  const [latest, setLatest] = useState<ChessInvite | null>(null);
  const live = useRef({ currentGameId, focused, playSound });
  live.current = { currentGameId, focused, playSound };

  useEffect(() => {
    if (!me) return undefined;
    const here = (invite: ChessInvite) => String(invite.gameId) === String(live.current.currentGameId);
    const onList = (payload: { invites?: ChessInvite[] }) => {
      const list = (Array.isArray(payload?.invites) ? payload.invites : []).map(normalize).filter((invite) => !here(invite));
      setInvites(list);
      setLatest((prev) => (prev && list.some((invite) => invite.gameId === prev.gameId) ? prev : null));
    };
    const onOne = (payload: ChessInvite) => {
      if (!payload?.gameId || (payload.to && String(payload.to) !== String(me))) return;
      const invite = normalize(payload);
      if (here(invite)) return;
      setInvites((prev) => [invite, ...prev.filter((one) => one.gameId !== invite.gameId)]);
      setLatest(invite);
      if (live.current.focused) live.current.playSound('offer');
    };
    on('chess:invites', onList);
    on('chess:invite', onOne);
    return () => {
      off('chess:invites', onList);
      off('chess:invite', onOne);
    };
  }, [me, on, off]);

  useEffect(() => {
    if (me && isConnected) emit('chess:invites:get', {});
  }, [me, isConnected, emit]);

  const forget = useCallback((gameId: string) => {
    setInvites((prev) => prev.filter((invite) => invite.gameId !== gameId));
    setLatest((prev) => (prev?.gameId === gameId ? null : prev));
  }, []);
  const decline = useCallback(
    (invite: ChessInvite) => {
      forget(invite.gameId);
      emit('chess:invites:dismiss', { gameId: invite.gameId });
      resolveChessInvite(invite.gameId, invite.from);
    },
    [emit, forget],
  );

  return { invites, latest, decline, forget };
};
export type ChessInvites = ReturnType<typeof useChessInvites>;
