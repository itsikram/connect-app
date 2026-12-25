import { useEffect, useRef, useState } from 'react';
import { positionsOf } from './boardFeed';
import { cancelThinking, chooseMove } from './engine';
import type { ChessAnswer, ChessLevel, ChessState, ChessStep } from './types';

const MIN_THINK_MS: Record<ChessLevel, number> = { easy: 550, medium: 700, hard: 850 }; // answering at once feels unfair
const SLICE_MS = 12; // the screen and the player's finger get their turn in between
const BREATH_MS = 4;

/**
 * Plays the computer's side of a game. The player's own phone works out the
 * move and sends it to the host, which checks it like any other.
 */
export const useComputerPlayer = ({
  state,
  active,
  play,
}: {
  state: ChessState | null;
  active: boolean;
  play: (step: ChessStep) => Promise<ChessAnswer>;
}) => {
  const playRef = useRef(play);
  playRef.current = play;
  const [attempt, setAttempt] = useState(0);

  const seat = state?.players?.[state.turnSeat];
  const mine = Boolean(active && seat?.kind === 'bot' && state?.status === 'playing' && !state.paused);
  const level: ChessLevel = seat?.level || 'medium';
  const { gameId, epoch, round, ply, fen } = state || ({} as Partial<ChessState>);
  const movesRef = useRef<string[]>([]);
  movesRef.current = state?.moves || [];

  useEffect(() => {
    if (!mine || !fen) return undefined;
    let alive = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const started = Date.now();
    const again = () => {
      timer = setTimeout(() => alive && setAttempt((n) => n + 1), 1500);
    };
    chooseMove({
      fen,
      level,
      seen: positionsOf(movesRef.current).map((position) => position.fen),
      sliceMs: SLICE_MS,
      pause: () => new Promise((resolve) => setTimeout(resolve, BREATH_MS)),
    })
      .then((move) => {
        if (!alive || !move) return;
        timer = setTimeout(async () => {
          const result = await playRef.current(move);
          // The connection was gone for a moment: try again.
          if (alive && result && !result.ok) again();
        }, Math.max(0, MIN_THINK_MS[level] - (Date.now() - started)));
      })
      .catch(() => alive && again());
    return () => {
      alive = false;
      if (timer) clearTimeout(timer);
      cancelThinking();
    };
  }, [mine, level, gameId, epoch, round, ply, fen, attempt]);

  return mine;
};
