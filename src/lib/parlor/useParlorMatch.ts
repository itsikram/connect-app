import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { keepAskingGameServer } from '../keepAskingGameServer';
import { useLudoRequest } from '../ludo/useServerGame';
import type { ParlorAnswer, ParlorKey, ParlorLink, ParlorState } from './types';

export interface JoinInfo {
  status: 'joining' | 'ready' | 'not_found' | 'password' | 'error';
  canJoin: boolean;
  message?: string;
}

/** A state with the same epoch and no higher version has been seen already. */
export const isOldState = (now: ParlorState | null, next: ParlorState) =>
  Boolean(now && now.epoch === next.epoch && next.version <= now.version);

/**
 * One game on screen: joins it (again after every reconnect), follows
 * `<key>:state`, and offers the player's actions.
 */
export const useParlorMatch = ({
  game,
  link,
  gameId,
  onState,
  onRemoved,
}: {
  game: ParlorKey;
  link: ParlorLink;
  gameId: string;
  /** A newer state, with the one it replaces (null when the game is opened). */
  onState?: (next: ParlorState, before: ParlorState | null) => void;
  onRemoved?: (reason: string) => void;
}) => {
  const { emit, on, off, isConnected } = link;
  const request = useLudoRequest(emit) as unknown as (event: string, payload?: any) => Promise<ParlorAnswer>;
  const [state, setState] = useState<ParlorState | null>(null);
  const latest = useRef<ParlorState | null>(null);
  const live = useRef({ onState, onRemoved });
  live.current = { onState, onRemoved };
  const [joinInfo, setJoinInfo] = useState<JoinInfo>({ status: 'joining', canJoin: false });

  const push = useCallback((next: ParlorState) => {
    const before = latest.current;
    if (next.gameId !== gameId || isOldState(before, next)) return;
    latest.current = next;
    setState(next);
    live.current.onState?.(next, before);
  }, [gameId]);

  useEffect(() => {
    const mine = (fn: (payload: any) => void) => (payload: any) => {
      if (payload?.gameId === gameId) fn(payload);
    };
    const onNext = mine(push);
    const onGone = mine((payload) => live.current.onRemoved?.(payload.reason || 'removed'));
    const onReplaced = mine(() => live.current.onRemoved?.('replaced'));
    on(`${game}:state`, onNext);
    on(`${game}:game:removed`, onGone);
    on(`${game}:seat:replaced`, onReplaced);
    return () => {
      off(`${game}:state`, onNext);
      off(`${game}:game:removed`, onGone);
      off(`${game}:seat:replaced`, onReplaced);
    };
  }, [on, off, game, gameId, push]);

  const join = useCallback(async () => {
    const result = await request(`${game}:join`, { gameId });
    if (result?.ok) {
      if (result.state) push(result.state);
      setJoinInfo({ status: 'ready', canJoin: Boolean(result.canJoin) });
    } else if (result?.error === 'not_found' || result?.error === 'password') {
      setJoinInfo({ status: result.error, canJoin: false });
    } else {
      setJoinInfo((prev) => ({ ...prev, status: prev.status === 'ready' ? 'ready' : 'error', message: result?.message }));
    }
    return result;
  }, [game, gameId, request, push]);

  // Join when the table opens and after every reconnect (a new socket is not
  // in the game's room yet, and the game may have moved on meanwhile).
  useEffect(() => {
    if (!isConnected) return undefined;
    return keepAskingGameServer(join);
  }, [isConnected, join]);

  // Leaving the table keeps the seat; the host marks this player away.
  useEffect(() => () => emit(`${game}:board:closed`, { gameId }), [emit, game, gameId]);

  const actions = useMemo(() => {
    const act = async (event: string, payload: Record<string, any> = {}) => {
      const result = await request(`${game}:${event}`, { ...payload, gameId });
      if (result?.state) push(result.state);
      return result;
    };
    return {
      join,
      accept: async () => {
        const result = await act('accept');
        if (result?.ok) setJoinInfo({ status: 'ready', canJoin: false });
        return result;
      },
      decline: () => act('invites:dismiss'),
      move: async (move: Record<string, any>) => {
        const result = await act('move', { seq: latest.current?.match?.seq, move });
        // No answer: it may have arrived all the same, so ask.
        if (!result?.ok && !result?.state) join();
        return result;
      },
      aim: (aim: Record<string, any>) => emit(`${game}:aim`, { gameId, aim }),
      resign: () => act('resign'),
      answer: (yes: boolean) => act('answer', { what: 'rematch', yes }),
      rematch: () => act('rematch'),
      restart: () => act('restart'),
      pause: () => act('pause'),
      resume: () => act('resume'),
      start: (level?: string) => act('start', { level }),
      invite: (to: string, seat?: number) => act('invite', { to, seat }),
      reinvite: () => act('reinvite'),
      replaceWithComputer: (playerIndex?: number) => act('replace:bot', { playerIndex }),
      leave: () => request(`${game}:leave`, { gameId }),
    };
  }, [game, gameId, emit, join, push, request]);

  return { state, joinInfo, actions };
};
