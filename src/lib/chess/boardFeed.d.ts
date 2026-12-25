import type { BoardSnapshot, ChessColor, ChessResult, ChessState, ChessStep, PieceType } from './types';
/** Turns the server's states into what the board shows, shared with the website; see scripts/sync-chess.js. */
export const START_FEN: string;
export const TAKEN_MS: number;
export function fileIndex(square: string): number;
export function rankIndex(square: string): number;
export function isLightSquare(square: string): boolean;
export function placementOf(fen?: string | null): { square: string; type: PieceType; color: ChessColor }[];
export function capturedFrom(fen?: string | null): Record<ChessColor, { taken: PieceType[]; lead: number }>;
export function positionsOf(moves?: string[]): { fen: string; move: any; check: boolean }[];
export function targetsFrom(fen: string | null, square: string | null): { to: string; capture: boolean; promotion: boolean }[];
export function kingSquare(fen: string | null, color: ChessColor): string | null;
export function resultText(result: ChessResult | null | undefined, names?: Partial<Record<ChessColor, string>>): string;
export interface BoardFeed {
  push(state: ChessState | null | undefined): void;
  playLocal(step: ChessStep): boolean;
  rejectLocal(): void;
  lookAt(ply: number | null): void;
  snapshot(): BoardSnapshot;
  dispose(): void;
  getState(): ChessState | null;
}
export function createBoardFeed(options?: {
  onChange?: () => void;
  onEvent?: (kind: string, detail?: any) => void;
  takenMs?: number;
}): BoardFeed;
