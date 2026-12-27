// Carrom on the local network: the session Ludo uses (../ludo/lan), with
// carrom's own rules on the hosting phone. Those are the server's (core.js is a
// copy of server/sockets/carrom/core.js), so a nearby game plays exactly like
// an online one.
import { createCarromCore } from './core';
import { shotProblem } from './physics';
import { lanSessionOf, useGameLink } from '../ludo/lan';
import { isAiming, isCarromState, isPlainEvent } from '../ludo/lan/checkState';
import type { LanGame } from '../ludo/lan/session';

const PREFIX = 'lanm-';
export const isNearbyCarrom = (gameId?: string | null) => String(gameId || '').startsWith(PREFIX);

const newGameId = () => `${PREFIX}${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;

export const CARROM_LAN: LanGame = {
  app: 'connect-carrom',
  prefix: 'carrom',
  title: 'Carrom',
  isGameId: isNearbyCarrom,
  isState: (state) => isCarromState(state, (from, seat, shot) => !shotProblem(from, seat, shot)),
  isEvent: (event, payload) => (event === 'carrom:aim' ? isAiming(payload) : isPlainEvent(payload)),
  createHost: ({ emit, now, timings }) => {
    const core = createCarromCore({ emit, now, newGameId, ...(timings ? { timings: timings as Record<string, number> } : {}) });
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
    shoot: 'shoot',
    aim: 'aim', // the session hands `carrom:aim` on to the other phone like a state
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

/** The nearby carrom game this phone hosts or joined, if any. */
export const carromLan = () => lanSessionOf(CARROM_LAN);
export const useCarromLink = (gameId?: string | null) => useGameLink(carromLan(), gameId);
