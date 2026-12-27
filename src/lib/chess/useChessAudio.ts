import { useGameAudio, type GameSounds } from '../gameAudio';

export type ChessSound =
  | 'move'
  | 'capture'
  | 'castle'
  | 'check'
  | 'promote'
  | 'start'
  | 'undo'
  | 'offer'
  | 'win'
  | 'lose'
  | 'draw'
  | 'error'
  | 'click';

// Made by scripts/generate-chess-sounds.mjs from the website's own recipes.
const SOUNDS: GameSounds<ChessSound> = {
  sources: {
    move: require('../../assets/sounds/chess/move.wav'),
    capture: require('../../assets/sounds/chess/capture.wav'),
    castle: require('../../assets/sounds/chess/castle.wav'),
    check: require('../../assets/sounds/chess/check.wav'),
    promote: require('../../assets/sounds/chess/promote.wav'),
    start: require('../../assets/sounds/chess/start.wav'),
    undo: require('../../assets/sounds/chess/undo.wav'),
    offer: require('../../assets/sounds/chess/offer.wav'),
    win: require('../../assets/sounds/chess/win.wav'),
    lose: require('../../assets/sounds/chess/lose.wav'),
    draw: require('../../assets/sounds/chess/draw.wav'),
    error: require('../../assets/sounds/chess/error.wav'),
    click: require('../../assets/sounds/chess/click.wav'),
  },
  // Wood never sounds exactly the same twice; the tuned sounds stay in tune.
  loose: { move: true, capture: true },
  haptics: { move: 10, castle: 14, capture: [0, 28, 50, 34], check: 40, promote: 22, offer: 20, win: [0, 40, 90, 40, 90, 80], error: 30 },
  iosHaptics: { win: true },
  fallback: 'click',
  storeKey: 'chess.soundsEnabled',
};

export const useChessAudio = () => useGameAudio(SOUNDS);
export type ChessAudio = ReturnType<typeof useChessAudio>;
