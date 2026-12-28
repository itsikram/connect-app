// Ludo against the computer, or passing one phone: hosted on this phone, so it
// needs no internet. Chess and carrom do the same (src/lib/chess/device.ts).
import { useAnyGameLink, type DeviceGame } from '../deviceGame';
import { getLanSession } from './lan';
import { createLanGameHost } from './lan/gameHost';
import { LUDO_LAN } from './lan/session';

export const LUDO_DEVICE: DeviceGame = {
  game: LUDO_LAN,
  idPrefix: 'devl-',
  createCore: (options) => createLanGameHost(options),
};

/** What the board of a match talks to: this phone, a nearby one, or the Connect server. */
export const useLudoLink = (gameId: string | null | undefined, me: string) => useAnyGameLink(getLanSession(), LUDO_DEVICE, gameId, me);
