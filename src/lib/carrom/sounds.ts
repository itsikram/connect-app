import { shotSound, touchSound } from '../gameSounds/heard';

const full = (name: string): [string, number] => [name, 1];

/**
 * What is heard when something happens on the table (see tableFeed.js), as
 * [name, volume], or null. `me` is this player's seat, -1 when nobody here
 * plays; `withPerson` when the other player is somewhere else.
 */
export const soundFor = (kind: string, detail: any, { me, withPerson }: { me: number; withPerson: boolean }): [string, number] | null => {
  switch (kind) {
    case 'shot':
      return shotSound('carrom', detail.shot.power);
    case 'hit':
    case 'wall':
      return touchSound('carrom', { type: kind, speed: detail.speed, count: detail.count });
    case 'pocket':
      return detail.kind === 'q' ? full('queen') : touchSound('carrom', { type: kind, speed: detail.speed });
    case 'outcome':
      if (detail.outcome.foul) return full('foul');
      // The last piece of all: the win is heard instead.
      return detail.outcome.queen === 'covered' && detail.outcome.winner === null ? full('cover') : null;
    case 'turn':
      return withPerson && !detail.again && detail.seat === me ? full('turn') : null;
    case 'start':
      return full('start');
    case 'rematch_offer':
      return detail.seat !== me ? full('offer') : null;
    default:
      return null;
  }
};
