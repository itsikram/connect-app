import { useGameAudio, type GameSounds } from '../gameAudio';

export type { PlayOptions } from '../gameAudio';

export type SoundType =
  | 'diceRoll'
  | 'diceLand'
  | 'pieceMove'
  | 'pieceOut'
  | 'pieceHome'
  | 'safeSpot'
  | 'capture'
  | 'rolledSix'
  | 'threeSixes'
  | 'yourTurn'
  | 'turnChange'
  | 'buttonClick'
  | 'join'
  | 'win'
  | 'lose'
  | 'error';

// Made by scripts/generate-ludo-sounds.js (wooden board-game set, all in C major).
const SOUNDS: GameSounds<SoundType> = {
  sources: {
    diceRoll: require('../../assets/sounds/ludo/diceRoll.wav'),
    diceLand: require('../../assets/sounds/ludo/diceLand.wav'),
    pieceMove: require('../../assets/sounds/ludo/pieceMove.wav'),
    pieceOut: require('../../assets/sounds/ludo/pieceOut.wav'),
    pieceHome: require('../../assets/sounds/ludo/pieceHome.wav'),
    safeSpot: require('../../assets/sounds/ludo/safeSpot.wav'),
    capture: require('../../assets/sounds/ludo/capture.wav'),
    rolledSix: require('../../assets/sounds/ludo/rolledSix.wav'),
    threeSixes: require('../../assets/sounds/ludo/threeSixes.wav'),
    yourTurn: require('../../assets/sounds/ludo/yourTurn.wav'),
    turnChange: require('../../assets/sounds/ludo/turnChange.wav'),
    buttonClick: require('../../assets/sounds/ludo/buttonClick.wav'),
    join: require('../../assets/sounds/ludo/join.wav'),
    win: require('../../assets/sounds/ludo/win.wav'),
    lose: require('../../assets/sounds/ludo/lose.wav'),
    error: require('../../assets/sounds/ludo/error.wav'),
  },
  volume: { pieceMove: 0.8, turnChange: 0.7, buttonClick: 0.7, diceLand: 0.9 },
  // Everything musical keeps its tuning.
  loose: { diceRoll: true, diceLand: true, capture: true, buttonClick: true },
  haptics: {
    diceLand: 12,
    pieceOut: 14,
    pieceHome: [0, 18, 70, 28],
    capture: [0, 35, 60, 45],
    rolledSix: 18,
    threeSixes: 45,
    yourTurn: 20,
    win: [0, 40, 90, 40, 90, 80],
    error: 30,
  },
  iosHaptics: { capture: true, win: true },
  fallback: 'buttonClick',
  storeKey: 'ludo.soundsEnabled',
};

export const useLudoAudio = () => useGameAudio(SOUNDS);
