import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { createBoardFeed } from './boardFeed';
import { useLudoRequest } from '../ludo/useServerGame';
import type { ChessAnswer, ChessInvite, ChessLevel, ChessState, ChessStep } from './types';

// How long to wait before asking again for a game that did not open.
const JOIN_AGAIN_MS = 4000;

/** What a game talks to: the Connect server, or the phone that hosts a nearby game. */
export interface ChessLink {
  emit: (event: string, data: any, ack?: (...args: any[]) => void) => void;
  on: (event: string, callback: (...args: any[]) => void) => void;
  off: (event: string, callback?: (...args: any[]) => void) => void;
  isConnected: boolean;
}

export interface JoinInfo {
  status: 'joining' | 'ready' | 'not_found' | 'error';
  seat: number;
  canJoin: boolean;
  invite: ChessInvite | null;
  message?: string;
}

/**
 * One chess game on screen: joins its room (again after every reconnect),
 * follows `chess:state`, and offers the player's actions.
 */
export const useChessMatch = ({
  link,
  gameId,
  onEvent,
  onRemoved,
}: {
  link: ChessLink;
  gameId: string;
  onEvent?: (kind: string, detail?: any) => void;
  onRemoved?: (reason: string) => void;
}) => {
  const { emit, on, off, isConnected } = link;
  const request = useLudoRequest(emit) as unknown as (event: string, payload?: any) => Promise<ChessAnswer>;
  const [, render] = useReducer((n: number) => n + 1, 0);
  const live = useRef({ onEvent, onRemoved });
  live.current = { onEvent, onRemoved };

  const [feed] = useState(() =>
    createBoardFeed({
      onChange: () => render(),
      onEvent: (kind, detail) => live.current.onEvent?.(kind, detail),
    }),
  );
  useEffect(() => () => feed.dispose(), [feed]);

  const [joinInfo, setJoinInfo] = useState<JoinInfo>({ status: 'joining', seat: -1, canJoin: false, invite: null });

  useEffect(() => {
    const mine = (fn: (payload: any) => void) => (payload: any) => {
      if (payload?.gameId === gameId) fn(payload);
    };
    const onState = mine((state: ChessState) => feed.push(state));
    const onGameRemoved = mine((payload) => live.current.onRemoved?.(payload.reason || 'removed'));
    const onReplaced = mine(() => live.current.onRemoved?.('replaced'));
    on('chess:state', onState);
    on('chess:game:removed', onGameRemoved);
    on('chess:seat:replaced', onReplaced);
    return () => {
      off('chess:state', onState);
      off('chess:game:removed', onGameRemoved);
      off('chess:seat:replaced', onReplaced);
    };
  }, [on, off, gameId, feed]);

  const join = useCallback(async () => {
    const result = await request('chess:join', { gameId });
    if (result?.ok) {
      if (result.state) feed.push(result.state);
      setJoinInfo({
        status: 'ready',
        seat: Number.isInteger(result.seat) ? result.seat : -1,
        canJoin: Boolean(result.canJoin),
        invite: result.invite || null,
      });
    } else if (result?.error === 'not_found') {
      setJoinInfo({ status: 'not_found', seat: -1, canJoin: false, invite: null });
    } else {
      setJoinInfo((prev) => ({ ...prev, status: prev.status === 'ready' ? 'ready' : 'error', message: result?.message }));
    }
    return result;
  }, [gameId, request, feed]);

  // Join when the board opens and after every reconnect (a new socket is not
  // in the game's room yet, and the game may have moved on meanwhile).
  useEffect(() => {
    if (!isConnected) return undefined;
    let closed = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const open = async () => {
      const result = await join();
      // Refused for the moment, or no answer at all: ask again until it opens.
      if (closed || result?.ok || result?.error === 'not_found') return;
      timer = setTimeout(open, JOIN_AGAIN_MS);
    };
    open();
    return () => {
      closed = true;
      clearTimeout(timer);
    };
  }, [isConnected, join]);

  // Leaving the board keeps the seat; the host marks this player away.
  useEffect(() => () => emit('chess:board:closed', { gameId }), [emit, gameId]);

  const actions = useMemo(() => {
    const act = async (event: string, payload: Record<string, any> = {}) => {
      const result = await request(event, { ...payload, gameId });
      if (result?.state) feed.push(result.state);
      return result;
    };
    return {
      join,
      accept: async () => {
        const result = await act('chess:accept');
        if (result?.ok) setJoinInfo({ status: 'ready', seat: result.seat, canJoin: false, invite: null });
        return result;
      },
      decline: () => act('chess:invites:dismiss'),
      /** Shows the move at once; it goes back if the host refuses it. */
      move: async ({ from, to, promotion }: ChessStep): Promise<ChessAnswer> => {
        const ply = feed.getState()?.ply;
        if (!feed.playLocal({ from, to, promotion })) return { ok: false, error: 'illegal_move' };
        const result = await act('chess:move', { ply, from, to, promotion });
        if (!result?.ok) {
          feed.rejectLocal();
          // No answer: the move may have arrived all the same, so ask.
          if (!result?.state) join();
        }
        return result;
      },
      undo: () => act('chess:undo'),
      draw: () => act('chess:draw'),
      resign: () => act('chess:resign'),
      answer: (what: string, yes: boolean) => act('chess:answer', { what, yes }),
      rematch: () => act('chess:rematch'),
      restart: () => act('chess:restart'),
      pause: () => act('chess:pause'),
      resume: () => act('chess:resume'),
      start: (level?: ChessLevel) => act('chess:start', { level }),
      invite: (to: string) => act('chess:invite', { to }),
      reinvite: () => act('chess:reinvite'),
      replaceWithComputer: (level?: ChessLevel) => act('chess:replace:bot', { level }),
      updateSeat: (playerIndex: number, seat: Record<string, any>) => act('chess:seat:update', { playerIndex, ...seat }),
      leave: () => request('chess:leave', { gameId }),
      reload: () => act('chess:state:get'),
      lookAt: (ply: number | null) => feed.lookAt(ply),
    };
  }, [feed, gameId, join, request]);

  return { snapshot: feed.snapshot(), joinInfo, actions };
};
