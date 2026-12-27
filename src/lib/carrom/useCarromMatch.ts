import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import type { ChessLink, JoinInfo } from '../chess/useChessMatch';
import { useLudoRequest } from '../ludo/useServerGame';
import { createTableFeed } from './tableFeed';
import type { AimEvent, CarromAnswer, CarromLevel, CarromShot, CarromState } from './types';

// How long to wait before asking again for a game that did not open.
const JOIN_AGAIN_MS = 4000;

const BREATH_MS = 40;

/**
 * One carrom game on screen: joins its room (again after every reconnect),
 * follows `carrom:state`, and offers the player's actions.
 */
export const useCarromMatch = ({
  link,
  gameId,
  still,
  onEvent,
  onAim,
  onRemoved,
}: {
  link: ChessLink;
  gameId: string;
  /** Shots are not animated (reduced motion). */
  still: boolean;
  onEvent?: (kind: string, detail?: any) => void;
  /** Where the other player is aiming. */
  onAim?: (aim: AimEvent) => void;
  onRemoved?: (reason: string) => void;
}) => {
  const { emit, on, off, isConnected } = link;
  const request = useLudoRequest(emit) as unknown as (event: string, payload?: any) => Promise<CarromAnswer>;
  const [, render] = useReducer((n: number) => n + 1, 0);
  const live = useRef({ onEvent, onAim, onRemoved, still });
  live.current = { onEvent, onAim, onRemoved, still };

  const [feed] = useState(() =>
    createTableFeed({
      onChange: () => render(),
      onEvent: (kind, detail) => live.current.onEvent?.(kind, detail),
      instant: () => live.current.still,
    }),
  );
  useEffect(() => () => feed.dispose(), [feed]);

  const [joinInfo, setJoinInfo] = useState<JoinInfo>({ status: 'joining', seat: -1, canJoin: false, invite: null });

  useEffect(() => {
    const mine = (fn: (payload: any) => void) => (payload: any) => {
      if (payload?.gameId === gameId) fn(payload);
    };
    const onState = mine((state: CarromState) => feed.push(state));
    const onAiming = mine((aim: AimEvent) => live.current.onAim?.(aim));
    const onGameRemoved = mine((payload) => live.current.onRemoved?.(payload.reason || 'removed'));
    const onReplaced = mine(() => live.current.onRemoved?.('replaced'));
    on('carrom:state', onState);
    on('carrom:aim', onAiming);
    on('carrom:game:removed', onGameRemoved);
    on('carrom:seat:replaced', onReplaced);
    return () => {
      off('carrom:state', onState);
      off('carrom:aim', onAiming);
      off('carrom:game:removed', onGameRemoved);
      off('carrom:seat:replaced', onReplaced);
    };
  }, [on, off, gameId, feed]);

  const join = useCallback(async () => {
    const result = await request('carrom:join', { gameId });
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

  // Join when the table opens and after every reconnect (a new socket is not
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

  // Leaving the table keeps the seat; the host marks this player away.
  useEffect(() => () => emit('carrom:board:closed', { gameId }), [emit, gameId]);

  const actions = useMemo(() => {
    const act = async (event: string, payload: Record<string, any> = {}) => {
      const result = await request(event, { ...payload, gameId });
      if (result?.state) feed.push(result.state);
      return result;
    };
    return {
      join,
      accept: async () => {
        const result = await act('carrom:accept');
        if (result?.ok) setJoinInfo({ status: 'ready', seat: result.seat, canJoin: false, invite: null });
        return result;
      },
      decline: () => act('carrom:invites:dismiss'),
      /** Plays the shot at once; everything goes back if the host refuses it. */
      shoot: async ({ x, dx, dy, power }: CarromShot): Promise<CarromAnswer> => {
        const shots = feed.getState()?.shots;
        const shot = { x, dx, dy, power };
        if (!feed.shootLocal(shot)) return { ok: false, error: 'not_now' };
        // The striker goes off first: a phone that hosts a nearby game works
        // the whole shot out once more for the other one.
        await new Promise((resolve) => setTimeout(resolve, BREATH_MS));
        const result = await act('carrom:shoot', { shots, ...shot });
        if (!result?.ok) {
          const undone = feed.rejectLocal(shots);
          // No answer, but the board that came since has the shot on it.
          if (!undone && !result?.state && Number(feed.getLatest()?.shots) > Number(shots)) return { ok: true };
          // It may have arrived all the same, so ask.
          if (!result?.state) join();
        }
        return result;
      },
      resign: () => act('carrom:resign'),
      answer: (what: string, yes: boolean) => act('carrom:answer', { what, yes }),
      rematch: () => act('carrom:rematch'),
      restart: () => act('carrom:restart'),
      pause: () => act('carrom:pause'),
      resume: () => act('carrom:resume'),
      start: (level?: CarromLevel) => act('carrom:start', { level }),
      invite: (to: string) => act('carrom:invite', { to }),
      reinvite: () => act('carrom:reinvite'),
      replaceWithComputer: (level?: CarromLevel) => act('carrom:replace:bot', { level }),
      updateSeat: (playerIndex: number, seat: Record<string, any>) => act('carrom:seat:update', { playerIndex, ...seat }),
      leave: () => request('carrom:leave', { gameId }),
      /** Shows the last shot once more. */
      replay: () => feed.replay(),
      skip: () => feed.skip(),
    };
  }, [feed, gameId, join, request]);

  return { snapshot: feed.snapshot(), joinInfo, actions };
};
