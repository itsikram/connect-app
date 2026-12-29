import { useGameAudio, type GameSounds } from '../gameAudio';

export type CarromSound =
  | 'strike'
  | 'strike_hard'
  | 'hit_soft'
  | 'hit'
  | 'hit_hard'
  | 'break'
  | 'wall'
  | 'pocket'
  | 'queen'
  | 'cover'
  | 'place'
  | 'foul'
  | 'turn'
  | 'start'
  | 'win'
  | 'lose'
  | 'offer'
  | 'click'
  | 'error';

// Made by scripts/generate-game-sounds.js from the website's own recipes.
const SOUNDS: GameSounds<CarromSound> = {
  sources: {
    strike: require('../../assets/sounds/carrom/strike.wav'),
    strike_hard: require('../../assets/sounds/carrom/strike_hard.wav'),
    hit_soft: require('../../assets/sounds/carrom/hit_soft.wav'),
    hit: require('../../assets/sounds/carrom/hit.wav'),
    hit_hard: require('../../assets/sounds/carrom/hit_hard.wav'),
    break: require('../../assets/sounds/carrom/break.wav'),
    wall: require('../../assets/sounds/carrom/wall.wav'),
    pocket: require('../../assets/sounds/carrom/pocket.wav'),
    queen: require('../../assets/sounds/carrom/queen.wav'),
    cover: require('../../assets/sounds/carrom/cover.wav'),
    place: require('../../assets/sounds/carrom/place.wav'),
    foul: require('../../assets/sounds/carrom/foul.wav'),
    turn: require('../../assets/sounds/carrom/turn.wav'),
    start: require('../../assets/sounds/carrom/start.wav'),
    win: require('../../assets/sounds/carrom/win.wav'),
    lose: require('../../assets/sounds/carrom/lose.wav'),
    offer: require('../../assets/sounds/carrom/offer.wav'),
    click: require('../../assets/sounds/carrom/click.wav'),
    error: require('../../assets/sounds/carrom/error.wav'),
  },
  // Several of these are heard at once; each recording is a little higher or lower.
  voices: {
    hit: [require('../../assets/sounds/carrom/hit2.wav'), require('../../assets/sounds/carrom/hit3.wav')],
    wall: [require('../../assets/sounds/carrom/wall2.wav')],
    pocket: [require('../../assets/sounds/carrom/pocket2.wav')],
  },
  // Wood never sounds exactly the same twice; the tuned sounds stay in tune.
  loose: { strike: true, strike_hard: true, hit_soft: true, hit: true, hit_hard: true, wall: true, pocket: true },
  haptics: { strike: 12, strike_hard: 22, break: 26, pocket: 22, queen: [0, 24, 60, 36], cover: [0, 30, 60, 30, 60, 46], foul: [0, 40, 70, 40], win: [0, 40, 90, 40, 90, 80] },
  iosHaptics: { win: true },
  fallback: 'click',
  storeKey: 'carrom.soundsEnabled',
};

export const useCarromAudio = () => useGameAudio(SOUNDS);
export type CarromAudio = ReturnType<typeof useCarromAudio>;
