import { useGameAudio, type GameSounds } from '../gameAudio';
import type { ParlorKey } from './types';

// The files are made by scripts/generate-parlor-sounds.mjs.
const SOURCES: Record<ParlorKey, Record<string, number>> = {
  police: {
    deal: require('../../assets/sounds/parlor/police_deal.wav'),
    card: require('../../assets/sounds/parlor/police_card.wav'),
    trick: require('../../assets/sounds/parlor/police_trick.wav'),
    bid: require('../../assets/sounds/parlor/police_bid.wav'),
    reveal: require('../../assets/sounds/parlor/police_reveal.wav'),
    right: require('../../assets/sounds/parlor/police_right.wav'),
    wrong: require('../../assets/sounds/parlor/police_wrong.wav'),
    turn: require('../../assets/sounds/parlor/police_turn.wav'),
    start: require('../../assets/sounds/parlor/police_start.wav'),
    win: require('../../assets/sounds/parlor/police_win.wav'),
    lose: require('../../assets/sounds/parlor/police_lose.wav'),
    click: require('../../assets/sounds/parlor/police_click.wav'),
    error: require('../../assets/sounds/parlor/police_error.wav'),
  },
  callbreak: {
    deal: require('../../assets/sounds/parlor/callbreak_deal.wav'),
    card: require('../../assets/sounds/parlor/callbreak_card.wav'),
    trick: require('../../assets/sounds/parlor/callbreak_trick.wav'),
    bid: require('../../assets/sounds/parlor/callbreak_bid.wav'),
    reveal: require('../../assets/sounds/parlor/callbreak_reveal.wav'),
    right: require('../../assets/sounds/parlor/callbreak_right.wav'),
    wrong: require('../../assets/sounds/parlor/callbreak_wrong.wav'),
    turn: require('../../assets/sounds/parlor/callbreak_turn.wav'),
    start: require('../../assets/sounds/parlor/callbreak_start.wav'),
    win: require('../../assets/sounds/parlor/callbreak_win.wav'),
    lose: require('../../assets/sounds/parlor/callbreak_lose.wav'),
    click: require('../../assets/sounds/parlor/callbreak_click.wav'),
    error: require('../../assets/sounds/parlor/callbreak_error.wav'),
  },
  pool: {
    cue: require('../../assets/sounds/parlor/pool_cue.wav'),
    hit: require('../../assets/sounds/parlor/pool_hit.wav'),
    wall: require('../../assets/sounds/parlor/pool_wall.wav'),
    pocket: require('../../assets/sounds/parlor/pool_pocket.wav'),
    foul: require('../../assets/sounds/parlor/pool_foul.wav'),
    turn: require('../../assets/sounds/parlor/pool_turn.wav'),
    start: require('../../assets/sounds/parlor/pool_start.wav'),
    win: require('../../assets/sounds/parlor/pool_win.wav'),
    lose: require('../../assets/sounds/parlor/pool_lose.wav'),
    click: require('../../assets/sounds/parlor/pool_click.wav'),
    error: require('../../assets/sounds/parlor/pool_error.wav'),
  },
};

const set = (key: ParlorKey): GameSounds<string> => ({
  sources: SOURCES[key],
  haptics: { turn: 18, wrong: [0, 40, 70, 40], foul: [0, 40, 70, 40], win: [0, 40, 90, 40, 90, 80], pocket: 22 },
  iosHaptics: { win: true },
  fallback: 'click',
  storeKey: `${key}.soundsEnabled`,
});
const SETS: Record<ParlorKey, GameSounds<string>> = { police: set('police'), callbreak: set('callbreak'), pool: set('pool') };

export const useParlorAudio = (key: ParlorKey) => useGameAudio(SETS[key]);
