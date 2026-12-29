import { useGameAudio, type GameSounds } from '../gameAudio';
import type { ParlorKey } from './types';

// The files of the card games are made by scripts/generate-parlor-sounds.mjs.
const SOURCES: Record<'police' | 'callbreak', Record<string, number>> = {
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
};

const set = (key: 'police' | 'callbreak'): GameSounds<string> => ({
  sources: SOURCES[key],
  haptics: { turn: 18, wrong: [0, 40, 70, 40], win: [0, 40, 90, 40, 90, 80] },
  iosHaptics: { win: true },
  fallback: 'click',
  storeKey: `${key}.soundsEnabled`,
});

// 8 Ball Pool has recordings of its own (scripts/generate-game-sounds.js).
const POOL: GameSounds<string> = {
  sources: {
    cue: require('../../assets/sounds/pool/cue.wav'),
    cue_hard: require('../../assets/sounds/pool/cue_hard.wav'),
    hit_soft: require('../../assets/sounds/pool/hit_soft.wav'),
    hit: require('../../assets/sounds/pool/hit.wav'),
    hit_hard: require('../../assets/sounds/pool/hit_hard.wav'),
    break: require('../../assets/sounds/pool/break.wav'),
    wall: require('../../assets/sounds/pool/wall.wav'),
    pocket: require('../../assets/sounds/pool/pocket.wav'),
    place: require('../../assets/sounds/pool/place.wav'),
    group: require('../../assets/sounds/pool/group.wav'),
    foul: require('../../assets/sounds/pool/foul.wav'),
    turn: require('../../assets/sounds/pool/turn.wav'),
    start: require('../../assets/sounds/pool/start.wav'),
    win: require('../../assets/sounds/pool/win.wav'),
    lose: require('../../assets/sounds/pool/lose.wav'),
    click: require('../../assets/sounds/pool/click.wav'),
    error: require('../../assets/sounds/pool/error.wav'),
  },
  // A break is dozens of balls at once; each recording is a little higher or lower.
  voices: {
    hit: [require('../../assets/sounds/pool/hit2.wav'), require('../../assets/sounds/pool/hit3.wav')],
    wall: [require('../../assets/sounds/pool/wall2.wav')],
    pocket: [require('../../assets/sounds/pool/pocket2.wav')],
  },
  loose: { cue: true, cue_hard: true, hit_soft: true, hit: true, hit_hard: true, wall: true, pocket: true },
  haptics: { cue: 12, cue_hard: 22, break: 30, pocket: 22, group: [0, 24, 60, 36], turn: 18, foul: [0, 40, 70, 40], win: [0, 40, 90, 40, 90, 80] },
  iosHaptics: { win: true },
  fallback: 'click',
  storeKey: 'pool.soundsEnabled',
};
const SETS: Record<ParlorKey, GameSounds<string>> = { police: set('police'), callbreak: set('callbreak'), pool: POOL };

export const useParlorAudio = (key: ParlorKey) => useGameAudio(SETS[key]);
