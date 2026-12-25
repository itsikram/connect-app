/** The game host shared with the server (server/sockets/chess/core.js); see scripts/sync-chess.js. */
export interface ChessCore {
  handle(action: string, profileId: string, payload?: any, ctx?: { socketId?: string; profiles?: Map<string, any> }): any;
  has(gameId: string): boolean;
  describe(gameId: string, profileId: string): any;
  sweep(options?: { canEvict?: (gameId: string) => boolean }): void;
  shutdown(reason?: string): void;
  timings: Record<string, number>;
}
export function createChessCore(options: {
  Chess: any;
  emit: (target: string, event: string, payload: any) => void;
  hooks?: Record<string, (...args: any[]) => void>;
  now?: () => number;
  random?: () => number;
  timings?: Record<string, number>;
  newGameId?: () => string;
  log?: (event: string, data?: any) => void;
}): ChessCore;
export const DEFAULT_TIMINGS: Record<string, number>;
export const LEVELS: string[];
