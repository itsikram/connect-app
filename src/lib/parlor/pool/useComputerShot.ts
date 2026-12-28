// The computer's turn, worked out on the host's phone a few milliseconds at a
// time, then shown on the cue for a moment and sent like anybody's shot.
import { useEffect, useRef, useState } from 'react';
import type { ParlorAnswer, ParlorLevel, PoolView } from '../types';
import type { AimStore } from './aimStore';
import { bot } from './engine';

const THINK_MS = 500; // shooting at once feels unfair
const AIM_MS = 450;
const PULL_MS = 250;
const AGAIN_MS = 1500;

export const useComputerShot = ({
  match,
  level,
  active,
  store,
  send,
}: {
  match: PoolView;
  level: ParlorLevel | null;
  /** It is the computer's turn, this phone works it out, and nothing moves on the table. */
  active: boolean;
  store: AimStore;
  send: (move: Record<string, any>) => Promise<ParlorAnswer | null>;
}) => {
  const live = useRef({ match, send });
  live.current = { match, send };
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!active) return undefined;
    let alive = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const wait = (ms: number) =>
      new Promise<void>((resolve) => {
        timer = setTimeout(resolve, Math.max(0, ms));
      });
    const started = Date.now();
    const thinking = bot.thinkAhead(live.current.match, level || 'medium', { sliceMs: 7 });
    (async () => {
      try {
        const move = await thinking.promise;
        if (!move || !alive) return;
        await wait(THINK_MS - (Date.now() - started));
        if (!alive) return;
        if (move.type === 'shot') {
          const { dx, dy, power, top, side, x = null, y = null, call = null } = move;
          store.set({ dx, dy, top, side, x, y, call, power: 0 });
          await wait(AIM_MS);
          if (!alive) return;
          store.set({ power });
          await wait(PULL_MS);
          if (!alive) return;
        }
        const result = await live.current.send(move);
        if (result?.ok) return;
      } catch {
        // Try again below.
      }
      await wait(AGAIN_MS);
      if (alive) setAttempt((n) => n + 1);
    })();
    return () => {
      alive = false;
      if (timer) clearTimeout(timer);
      thinking.cancel();
    };
  }, [active, level, match.seq, attempt, store]);
};
