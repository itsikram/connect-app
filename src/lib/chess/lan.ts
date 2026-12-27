// Chess on the local network: the session Ludo uses (../ludo/lan), with chess's
// own rules on the hosting phone. Those are the server's (core.js is a copy of
// server/sockets/chess/core.js), so a nearby game plays exactly like an online one.
import { Chess, validateFen } from 'chess.js';
import { createChessCore } from './core';
import { lanSessionOf, useGameLink } from '../ludo/lan';
import { isChessState } from '../ludo/lan/checkState';
import type { LanGame } from '../ludo/lan/session';

const PREFIX = 'lanc-';
export const isNearbyChess = (gameId?: string | null) => String(gameId || '').startsWith(PREFIX);

const newGameId = () => `${PREFIX}${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;

export const CHESS_LAN: LanGame = {
  app: 'connect-chess',
  prefix: 'chess',
  title: 'Chess',
  isGameId: isNearbyChess,
  isState: (state) => isChessState(state, (fen) => validateFen(fen).ok),
  createHost: ({ emit, now, timings }) => {
    const core = createChessCore({ Chess, emit, now, newGameId, ...(timings ? { timings: timings as Record<string, number> } : {}) });
    // Notices players whose phone went quiet.
    const timer: any = setInterval(() => core.sweep(), core.timings.sweepMs);
    timer?.unref?.();
    return {
      handle: core.handle,
      describe: core.describe,
      shutdown: (reason) => {
        clearInterval(timer);
        core.shutdown(reason);
      },
    };
  },
  opens: { join: 'join', accept: 'accept', 'state:get': 'state' },
  actions: {
    'invites:dismiss': 'decline',
    start: 'start',
    move: 'move',
    undo: 'undo',
    draw: 'draw',
    resign: 'resign',
    answer: 'answer',
    rematch: 'rematch',
    restart: 'restart',
    pause: 'pause',
    resume: 'resume',
    'replace:bot': 'replaceBot',
    'seat:update': 'updateSeat',
  },
};

/** The nearby chess game this phone hosts or joined, if any. */
export const chessLan = () => lanSessionOf(CHESS_LAN);
export const useChessLink = (gameId?: string | null) => useGameLink(chessLan(), gameId);
