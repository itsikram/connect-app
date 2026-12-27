import { useGameAudio, type GameSounds } from '../gameAudio';

export type CarromSound =
  | 'strike'
  | 'hit'
  | 'wall'
  | 'pocket'
  | 'queen'
  | 'foul'
  | 'turn'
  | 'start'
  | 'win'
  | 'lose'
  | 'offer'
  | 'click'
  | 'error';

// Made by scripts/generate-carrom-sounds.mjs from the website's own recipes.
const SOUNDS: GameSounds<CarromSound> = {
  sources: {
    strike: require('../../assets/sounds/carrom/strike.wav'),
    hit: require('../../assets/sounds/carrom/hit.wav'),
    wall: require('../../assets/sounds/carrom/wall.wav'),
    pocket: require('../../assets/sounds/carrom/pocket.wav'),
    queen: require('../../assets/sounds/carrom/queen.wav'),
    foul: require('../../assets/sounds/carrom/foul.wav'),
    turn: require('../../assets/sounds/carrom/turn.wav'),
    start: require('../../assets/sounds/carrom/start.wav'),
    win: require('../../assets/sounds/carrom/win.wav'),
    lose: require('../../assets/sounds/carrom/lose.wav'),
    offer: require('../../assets/sounds/carrom/offer.wav'),
    click: require('../../assets/sounds/carrom/click.wav'),
    error: require('../../assets/sounds/carrom/error.wav'),
  },
  // Up to three pieces and two rails are heard at once; each is a little higher or lower.
  voices: {
    hit: [require('../../assets/sounds/carrom/hit2.wav'), require('../../assets/sounds/carrom/hit3.wav')],
    wall: [require('../../assets/sounds/carrom/wall2.wav')],
  },
  // Wood never sounds exactly the same twice; the tuned sounds stay in tune.
  loose: { hit: true, wall: true },
  haptics: { strike: 14, pocket: 22, queen: [0, 24, 60, 36], foul: [0, 40, 70, 40], win: [0, 40, 90, 40, 90, 80] },
  iosHaptics: { win: true },
  fallback: 'click',
  storeKey: 'carrom.soundsEnabled',
};

export const useCarromAudio = () => useGameAudio(SOUNDS);
export type CarromAudio = ReturnType<typeof useCarromAudio>;
