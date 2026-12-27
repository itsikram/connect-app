/** A harder touch is a louder click. */
const loudness = (speed: number) => Math.min(1, 0.12 + speed / 2600);
const full = (name: string): [string, number] => [name, 1];

/**
 * What is heard when something happens on the table (see tableFeed.js), as
 * [name, volume], or null. `me` is this player's seat, -1 when nobody here
 * plays; `withPerson` when the other player is somewhere else.
 */
export const soundFor = (kind: string, detail: any, { me, withPerson }: { me: number; withPerson: boolean }): [string, number] | null => {
  switch (kind) {
    case 'shot':
      return ['strike', 0.35 + (detail.shot.power / 1000) * 0.65];
    case 'hit':
    case 'wall':
      return [kind, loudness(detail.speed)];
    case 'pocket':
      return full(detail.kind === 'q' ? 'queen' : 'pocket');
    case 'outcome':
      if (detail.outcome.foul) return full('foul');
      // Covered with a later shot: she is heard once more.
      return detail.outcome.queen === 'covered' && !detail.outcome.potted.includes(0) ? full('queen') : null;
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
