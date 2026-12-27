import type { ChessAnswer, ChessColor, ChessInvite, ChessLevel, ChessMode, ChessOffer, ChessPlayer, ChessState, ChessSummary } from '../chess/types';

// The players, levels and ways to play are the same as in chess.
export type CarromColor = ChessColor;
export type CarromLevel = ChessLevel;
export type CarromMode = ChessMode;
export type CarromOffer = ChessOffer;
export type CarromInvite = ChessInvite;

export type CarromVariant = 'classic' | 'points';
/** White, black, the queen, the striker. */
export type PieceKind = 'w' | 'b' | 'q' | 's';
/** A place on the board, 1000 by 1000 (see physics.js). */
export type Spot = [number, number];

/** Whole numbers: where the striker stands, its direction, and power 1..1000. */
export interface CarromShot {
  x: number;
  dx: number;
  dy: number;
  power: number;
}
export type Aim = Omit<CarromShot, 'x'>;

export interface CarromResult {
  winner: number | null;
  reason: string;
  points: number;
}

/** What a shot did (see rules.js). */
export interface ShotOutcome {
  potted: number[];
  striker: boolean;
  returned: { id: number; x: number; y: number }[];
  queen: null | 'held' | 'covered' | 'returned';
  foul: null | 'striker' | 'queen_first';
  again: boolean;
  winner: number | null;
  reason: string | null;
  points: number;
}

export interface CarromPlayer extends ChessPlayer {
  /** Classic: pieces pocketed, of nine. Points: the points. */
  score: number;
  /** Classic only: own pieces still on the board. */
  left: number | null;
  online?: boolean;
}

export interface CarromTableData {
  variant: CarromVariant;
  colors: CarromColor[];
  pieces: (Spot | null)[];
  got: number[][];
  queen: { at: 'board' | 'held' | 'covered'; seat: number | null };
  turn: number;
  shots: number;
}

/** What the game's host (the server, or a phone nearby) sends as `carrom:state`. */
export interface CarromState extends Pick<CarromTableData, 'variant' | 'pieces' | 'got' | 'queen' | 'shots'> {
  gameId: string;
  epoch: string;
  version: number;
  hostId: string;
  mode: CarromMode;
  status: 'lobby' | 'playing' | 'ended';
  round: number;
  turnSeat: number;
  result: CarromResult | null;
  rematch: CarromOffer | null;
  score: ChessState['score'];
  players: CarromPlayer[];
  paused: boolean;
  pausedBy?: { profileId?: string; name?: string } | null;
  lastAction?: { id: string | number; type: string; seat?: number; [key: string]: any } | null;
}

/** A shot played out by physics.js. `tracks`: for each body that moved, [ms, x, y, ms, x, y, ...]. */
export interface Simulation {
  pieces: (Spot | null)[];
  potted: number[];
  striker: boolean;
  duration: number;
  tracks: Record<number, number[]>;
  events: { t: number; type: 'hit' | 'wall' | 'pocket'; a: number; b: number | null; speed: number; x: number; y: number }[];
}

export interface PlayingShot {
  id: number;
  seat: number;
  shot: CarromShot;
  from: (Spot | null)[];
  sim: Simulation;
  startedAt: number;
  replay?: boolean;
  local?: boolean;
}

/** What the table shows right now (see tableFeed.js). */
export interface TableSnapshot {
  state: CarromState | null;
  pieces: (Spot | null)[];
  playing: PlayingShot | null;
  returning: number[];
  settled: boolean;
  canReplay: boolean;
}

/** Where the other player is aiming, passed on while they do it. */
export interface AimEvent {
  gameId: string;
  seat: number;
  shots: number;
  x: number;
  dx?: number;
  dy?: number;
  power?: number;
}

/** One of "Your games". */
export interface CarromSummary extends Omit<ChessSummary, 'ply' | 'fen' | 'lastMove' | 'players'> {
  variant: CarromVariant;
  shots: number;
  pieces: (Spot | null)[];
  players: Pick<CarromPlayer, 'seat' | 'kind' | 'color' | 'name' | 'avatar' | 'level' | 'profileId' | 'score' | 'left'>[];
}

export type CarromAnswer = Omit<ChessAnswer, 'state'> & { state?: CarromState };
