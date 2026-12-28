/** The games that share these parts; it also starts their test ids. */
export type GameName = 'chess' | 'carrom' | 'police' | 'callbreak' | 'pool';

export type ChessColor = 'w' | 'b';
export type PieceType = 'p' | 'n' | 'b' | 'r' | 'q' | 'k';
export type ChessLevel = 'easy' | 'medium' | 'hard';
export type ChessMode = 'online' | 'computer' | 'local';

export interface ChessStep {
  from: string;
  to: string;
  promotion?: string;
}

export interface ChessResult {
  winner: ChessColor | null;
  seat?: number | null;
  reason: string;
}

export interface ChessPlayer {
  id: number;
  seat: number;
  kind: 'human' | 'bot' | 'local' | 'open';
  color: ChessColor;
  colorName: string;
  name: string;
  avatar?: string | null;
  profileId?: string | null;
  level?: ChessLevel | null;
  isOffline?: boolean;
  invited?: { profileId: string; name?: string; avatar?: string | null } | null;
}

export interface ChessOffer {
  seat: number;
  at: number;
}

/** What the game's host (the server, or a phone nearby) sends as `chess:state`. */
export interface ChessState {
  gameId: string;
  epoch: string;
  version: number;
  hostId: string;
  mode: ChessMode;
  status: 'lobby' | 'playing' | 'ended';
  round: number;
  fen: string;
  turn: ChessColor;
  turnSeat: number;
  ply: number;
  moves: string[];
  lastMove: { from: string; to: string } | null;
  check: boolean;
  result: ChessResult | null;
  drawOffer: ChessOffer | null;
  takeback: ChessOffer | null;
  rematch: ChessOffer | null;
  score: { wins: [number, number]; draws: number };
  players: ChessPlayer[];
  paused: boolean;
  pausedBy?: { profileId?: string; name?: string } | null;
  lastAction?: { id: string | number; type: string; seat?: number; [key: string]: any } | null;
}

export interface BoardPieceView {
  id: string;
  square: string;
  type: PieceType;
  color: ChessColor;
  taken?: boolean;
}

export interface BoardSnapshot {
  state: ChessState | null;
  pieces: BoardPieceView[];
  fen: string | null;
  lastMove: { from: string; to: string } | null;
  check: boolean;
  ply: number;
  sending: boolean;
  review: number | null;
}

export interface ChessInvite {
  gameId: string;
  from?: string;
  by?: string;
  to?: string;
  name?: string;
  avatar?: string | null;
  inviteId?: string;
  ts?: number;
}

/** One of "Your games". */
export interface ChessSummary {
  gameId: string;
  status: 'lobby' | 'playing' | 'ended';
  mode: ChessMode;
  isHost: boolean;
  mySeat: number;
  paused: boolean;
  turnSeat: number;
  ply: number;
  fen: string;
  lastMove?: { from: string; to: string } | null;
  updatedAt?: number;
  players: Pick<ChessPlayer, 'seat' | 'kind' | 'color' | 'name' | 'avatar' | 'level' | 'profileId'>[];
}

export type ChessAnswer = { ok: boolean; error?: string; message?: string; state?: ChessState; [key: string]: any };
