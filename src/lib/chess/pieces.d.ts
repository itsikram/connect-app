import type { ChessColor, PieceType } from './types';
/** Connect's own drawings of the pieces, shared with the website; see scripts/sync-chess.js. */
export const PIECE_PARTS: Record<PieceType, { as: 'body' | 'line' | 'dot' | 'shine'; d: string }[]>;
export const PIECE_COLORS: Record<
  ChessColor,
  { top: string; mid: string; bottom: string; edge: string; line: string; shine: string; dot: string }
>;
export const PIECE_NAMES: Record<PieceType, string>;
