import type { PieceKind, Spot } from './types';
/** The look of the board and the pieces, shared with the website; see scripts/sync-carrom.js. */
interface Look {
  fill?: string;
  stroke?: string;
  width?: number;
  opacity?: number;
}
export type BoardShape = Look &
  ({ type: 'circle'; cx: number; cy: number; r: number } | { type: 'line'; x1: number; y1: number; x2: number; y2: number } | { type: 'path'; d: string });
export const COLORS: Record<
  'woodLight' | 'wood' | 'woodDark' | 'frame' | 'frameLight' | 'frameDark' | 'ink' | 'red' | 'pocket' | 'pocketRim' | 'net',
  string
>;
export const FRAME: number;
export const PIECES: Record<PieceKind, { edge: string; face: string; light: string; ring: string }>;
export const RINGS: number[];
export const MARKINGS: BoardShape[];
export const POCKETS: Spot[];
export const POCKET_R: number;
export const PIECE_R: number;
export const STRIKER_R: number;
export const SIZE: number;
