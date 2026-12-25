import type { ChessLevel, ChessStep } from './types';
/** The computer opponent, shared with the website; see scripts/sync-chess.js. */
export function chooseMove(options: {
  fen: string;
  level?: ChessLevel;
  seen?: string[];
  random?: () => number;
  budgetMs?: number;
  /** Longest stretch of thinking before the screen gets its turn. */
  sliceMs?: number;
  now?: () => number;
  pause?: () => Promise<void>;
}): Promise<ChessStep | null>;
export function cancelThinking(): void;
export function perft(fen: string, depth: number): number;
export const LEVELS: Record<ChessLevel, { depth: number; ms: number; slack: number; slip: number }>;
