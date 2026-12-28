// Chess against the computer, or two on one phone: played on this phone with
// the server's own rules (core.js), so it needs no internet.
import { Chess } from 'chess.js';
import { createChessCore } from './core';
import { CHESS_LAN, chessLan } from './lan';
import { useAnyGameLink, type DeviceGame } from '../deviceGame';

export const CHESS_DEVICE: DeviceGame = {
  game: CHESS_LAN,
  idPrefix: 'devc-',
  createCore: (options) => createChessCore({ Chess, ...options }),
};

/** What the board of a game talks to: this phone, a nearby one, or the Connect server. */
export const useChessLink = (gameId: string | null | undefined, me: string) => useAnyGameLink(chessLan(), CHESS_DEVICE, gameId, me);
