/** The game host shared with the server (server/sockets/carrom/core.js); see scripts/sync-carrom.js. */
export interface CarromCore {
  handle(action: string, profileId: string, payload?: any, ctx?: { socketId?: string; profiles?: Map<string, any> }): any;
  has(gameId: string): boolean;
  describe(gameId: string, profileId: string): any;
  sweep(options?: { canEvict?: (game: any) => boolean }): void;
  shutdown(reason?: string): void;
  timings: Record<string, number>;
}
export function createCarromCore(options: {
  emit: (target: string, event: string, payload: any) => void;
  hooks?: Record<string, (...args: any[]) => void>;
  now?: () => number;
  random?: () => number;
  timings?: Record<string, number>;
  newGameId?: () => string;
  log?: (event: string, data?: any) => void;
}): CarromCore;
export const DEFAULT_TIMINGS: Record<string, number>;
export const LEVELS: string[];
