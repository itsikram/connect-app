// Carrom against the computer, or two on one phone: played on this phone with
// the server's own rules (core.js), so it needs no internet.
import { createCarromCore } from './core';
import { CARROM_LAN, carromLan } from './lan';
import { useAnyGameLink, type DeviceGame } from '../deviceGame';

export const CARROM_DEVICE: DeviceGame = {
  game: CARROM_LAN,
  idPrefix: 'devm-',
  createCore: (options) => createCarromCore(options),
};

/** What the board of a game talks to: this phone, a nearby one, or the Connect server. */
export const useCarromLink = (gameId: string | null | undefined, me: string) => useAnyGameLink(carromLan(), CARROM_DEVICE, gameId, me);
