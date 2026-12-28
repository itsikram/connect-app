// The lines the pool table says.
const FOULS: Record<string, string> = {
  scratch: 'Cue ball potted',
  no_hit: 'No ball was hit',
  wrong_ball: 'Wrong ball first',
  no_rail: 'No cushion after the hit',
  bad_break: 'Weak break',
};

type Called = (seat: number) => { name: string; you: boolean };

/** What the last shot or choice did, or '' when there is nothing to tell. */
export const newsText = (event: { type: string; [key: string]: any }, called: Called, inHand: string | null): { text: string; bad: boolean } => {
  const who = called(event.seat);
  const other = called(1 - event.seat);
  if (event.type === 'choose') {
    return { text: event.choice === 'rebreak' ? `${who.name} racked again` : `${who.name} ${who.you ? 'play' : 'plays'} on`, bad: false };
  }
  if (event.winner !== null && event.winner !== undefined) return { text: '', bad: false };
  if (event.rerack) return { text: '8 ball on the break. Racked again', bad: Boolean(event.foul) };
  if (event.foul) {
    const hand = inHand ? `. ${other.name} ${other.you ? 'place' : 'places'} the cue ball` : '';
    return { text: `Foul: ${FOULS[event.foul] || 'foul'}${hand}`, bad: true };
  }
  if (event.group) return { text: `${who.name} ${who.you ? 'play' : 'plays'} ${event.group === 'solid' ? 'solids' : 'stripes'}`, bad: false };
  return { text: '', bad: false };
};
