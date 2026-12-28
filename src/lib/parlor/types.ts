export type ParlorKey = 'police' | 'callbreak' | 'pool';
export type ParlorLevel = 'easy' | 'medium' | 'hard';
export type ParlorMode = 'computer' | 'local' | 'online';

export interface ParlorPlayer {
  seat: number;
  kind: 'human' | 'bot' | 'local' | 'open';
  name: string;
  avatar?: string | null;
  cover?: string | null;
  profileId?: string | null;
  level?: ParlorLevel | null;
  isHost: boolean;
  isOffline: boolean;
  invited?: { profileId: string; name?: string; avatar?: string | null } | null;
  score: number;
}

export interface ParlorResult {
  winner: number | null;
  winners?: number[];
  reason: string;
  scores: number[];
}

export interface PoliceView {
  seq: number;
  phase: 'guess' | 'reveal' | 'over';
  round: number;
  rounds: number;
  chits: (string | null)[];
  police: number;
  babu: number;
  totals: number[];
  last: { round: number; police: number; guess: number; correct: boolean; chits: string[]; points: number[] } | null;
  history: number[][];
}

export interface TrickCard {
  seat: number;
  card: number;
}

export interface CallBreakView {
  seq: number;
  phase: 'bid' | 'play' | 'roundEnd' | 'over';
  round: number;
  rounds: number;
  dealer: number;
  turn: number | null;
  hands: (number[] | null)[];
  counts: number[];
  bids: (number | null)[];
  tricks: number[];
  trick: { leader: number; cards: TrickCard[] };
  lastTrick: { winner: number; cards: TrickCard[] } | null;
  legal: number[];
  /** Cards of the finished tricks of this round, in the order played. */
  played: TrickCard[];
  totals: number[];
  history: number[][];
}

export interface PoolView {
  seq: number;
  phase: 'break' | 'choose' | 'play' | 'over';
  turn: number;
  breaker: number;
  balls: ([number, number] | null)[];
  groups: (string | null)[];
  need: string[];
  mustCall: boolean;
  inHand: null | 'head' | 'table';
  shots: number;
  winner: number | null;
  reason: string | null;
}

export interface ParlorAction {
  id: number;
  type: string;
  seat?: number;
  event?: { type: string; [key: string]: any };
  [key: string]: any;
}

/** What the game's host (server, this phone, or a phone nearby) sends as `<key>:state`, made for one viewer. */
export interface ParlorState<M = any> {
  game: ParlorKey;
  gameId: string;
  epoch: string;
  version: number;
  hostId: string;
  mode: ParlorMode;
  status: 'lobby' | 'playing' | 'ended';
  round: number;
  options: { rounds?: number; [key: string]: any };
  mySeat: number;
  mySeats: number[];
  turnSeat: number | null;
  match: M | null;
  result: ParlorResult | null;
  rematch: { seats: number[] } | null;
  wins: number[];
  players: ParlorPlayer[];
  paused: boolean;
  pausedBy?: { profileId?: string; name?: string } | null;
  lastAction?: ParlorAction | null;
}

/** One of "Your games". */
export interface ParlorSummary {
  gameId: string;
  status: 'lobby' | 'playing' | 'ended';
  mode: ParlorMode;
  isHost: boolean;
  mySeat: number;
  paused: boolean;
  turnSeat: number | null;
  options: { rounds?: number };
  updatedAt?: number;
  players: Pick<ParlorPlayer, 'seat' | 'kind' | 'name' | 'avatar' | 'level' | 'profileId' | 'score'>[];
  /** Saved on this phone only. */
  device?: boolean;
}

export type ParlorAnswer = { ok: boolean; error?: string; message?: string; gameId?: string; state?: ParlorState; [key: string]: any };

/** How a screen reaches the game's host: the server, the table on this phone, or a phone nearby. */
export interface ParlorLink {
  kind: 'online' | 'device' | 'nearby';
  emit: (event: string, payload: any, ack?: (...args: any[]) => void) => void;
  on: (event: string, callback: (...args: any[]) => void) => void;
  off: (event: string, callback?: (...args: any[]) => void) => void;
  isConnected: boolean;
  /** A nearby match whose hosting phone is no longer there. */
  gone: boolean;
}

export type ParlorSound = (name: string, options?: { volume?: number }) => void;

/** What every game's table gets from the shell (see README.md). */
export interface TableProps<M = any> {
  game: ParlorKey;
  state: ParlorState<M>;
  match: M;
  /** Room for the table: it must fit, the page does not scroll. */
  width: number;
  height: number;
  /** First names by seat; "You" is up to the table. */
  names: string[];
  /** The seat drawn nearest the player. */
  viewSeat: number;
  /** Whose private cards or chit may be drawn now; null draws none. */
  handSeat: number | null;
  /** The seat this phone may move for right now; null when it may not. */
  actingSeat: number | null;
  /** True when a move may be sent (connected, not paused, not covered). */
  ready: boolean;
  /** Sends `<key>:move` with the match's seq. */
  onMove: (move: Record<string, any>) => Promise<ParlorAnswer>;
  play: ParlorSound;
  reduceMotion: boolean;
  /** Pool: the computer's seat this phone has to shoot for, or null. */
  botSeat: number | null;
  botLevel: ParlorLevel | null;
  /** Pool: shows the others where this player aims; many a second, some get lost. */
  sendAim: (aim: Record<string, any>) => void;
  /** Pool: where the other player aims. Returns the function that stops listening. */
  onAim: (listener: (aim: { seat: number; seq: number; aim: Record<string, any> }) => void) => () => void;
}
