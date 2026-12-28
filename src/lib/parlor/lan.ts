// Nearby games on the session Ludo uses (../ludo/lan): the hosting phone runs
// the same table host as the server (core.js), and every phone gets a state
// made for its player alone, so nobody receives another's cards or chit.
import { lanSessionOf } from '../ludo/lan';
import { isAiming, isParlorState, isPlainEvent } from '../ludo/lan/checkState';
import type { LanGame } from '../ludo/lan/session';
import { CONFIG } from './config';
import { gameRules } from './shared';
import type { ParlorKey } from './types';

const { createTableCore } = require('./core');

export const isNearbyParlor = (key: ParlorKey, gameId?: string | null) => String(gameId || '').startsWith(CONFIG[key].lanPrefix);

const lanGame = (key: ParlorKey): LanGame => {
  const { lanPrefix, title } = CONFIG[key];
  return {
    app: `connect-${key}`,
    prefix: key,
    title,
    isGameId: (gameId) => isNearbyParlor(key, gameId),
    isState: (state) => isParlorState(key, state),
    isEvent: (event, payload) => (event === `${key}:aim` ? isAiming(payload) : isPlainEvent(payload)),
    createHost: ({ emit, now, timings }) => {
      const core = createTableCore({
        game: gameRules(key),
        emit,
        now,
        newGameId: () => `${lanPrefix}${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`,
        timings,
      });
      // Computer turns, and players whose phone went quiet.
      const clocks: any[] = [setInterval(() => core.tick(), core.timings.tickMs), setInterval(() => core.sweep(), core.timings.sweepMs)];
      clocks.forEach((clock) => clock?.unref?.());
      return {
        handle: core.handle,
        describe: core.describe,
        shutdown: (reason?: string) => {
          clocks.forEach(clearInterval);
          core.shutdown(reason);
        },
      };
    },
    opens: { join: 'join', accept: 'accept', 'state:get': 'state' },
    actions: {
      'invites:dismiss': 'decline',
      start: 'start',
      move: 'move',
      aim: 'aim',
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
};

export const PARLOR_LAN: Record<ParlorKey, LanGame> = { police: lanGame('police'), callbreak: lanGame('callbreak'), pool: lanGame('pool') };

/** The nearby game this phone hosts or joined, if any. */
export const parlorLan = (key: ParlorKey) => lanSessionOf(PARLOR_LAN[key]);
