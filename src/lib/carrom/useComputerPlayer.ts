import { useEffect, useRef, useState } from 'react';
import { thinkAhead } from './bot';
import { GLIDE_MS } from './Striker';
import { tableOf } from './tableFeed';
import type { AimStore } from './aim';
import type { CarromAnswer, CarromLevel, CarromShot, CarromState } from './types';

const MIN_THINK_MS: Record<CarromLevel, number> = { easy: 500, medium: 600, hard: 700 }; // shooting at once feels unfair
const AIM_MS = 600; // its aim is seen before it shoots
const SLICE_MS = 7; // the screen and the player's finger get their turn in between
const AGAIN_MS = 1500;

/**
 * Plays the computer's side of a game. The player's own phone works out the
 * shot and sends it to the host, which checks it like any other. `active` only
 * while nothing moves on the table, so thinking never disturbs a shot.
 */
export const useComputerPlayer = ({
  state,
  active,
  store,
  play,
}: {
  state: CarromState | null;
  active: boolean;
  store: AimStore;
  play: (shot: CarromShot) => Promise<CarromAnswer>;
}) => {
  const live = useRef({ state, play });
  live.current = { state, play };
  const [attempt, setAttempt] = useState(0);

  const seat = state?.players?.[state.turnSeat];
  const mine = Boolean(active && seat?.kind === 'bot' && state?.status === 'playing' && !state.paused);
  const level: CarromLevel = seat?.level || 'medium';
  const { gameId, epoch, round, shots } = state || ({} as Partial<CarromState>);

  useEffect(() => {
    if (!mine || !live.current.state) return undefined;
    let alive = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const wait = (ms: number) =>
      new Promise<void>((resolve) => {
        timer = setTimeout(resolve, Math.max(0, ms));
      });
    const started = Date.now();
    const thinking = thinkAhead(tableOf(live.current.state), level, { sliceMs: SLICE_MS });
    (async () => {
      try {
        const shot = await thinking.promise;
        if (!shot) return;
        await wait(MIN_THINK_MS[level] - (Date.now() - started));
        if (!alive) return;
        const { x, dx, dy, power } = shot;
        store.set({ x, aim: null, mine: false });
        await wait(GLIDE_MS + 60);
        if (!alive) return;
        store.set({ aim: { dx, dy, power } });
        await wait(AIM_MS);
        if (!alive) return;
        store.set({ aim: null });
        const result = await live.current.play(shot);
        if (result?.ok) return;
      } catch {
        // Try once more below.
      }
      // The connection was gone for a moment, or the table wasn't ready.
      await wait(AGAIN_MS);
      if (alive) setAttempt((n) => n + 1);
    })();
    return () => {
      alive = false;
      if (timer) clearTimeout(timer);
      thinking.cancel();
      store.set({ aim: null });
    };
  }, [mine, level, gameId, epoch, round, shots, attempt, store]);
};
