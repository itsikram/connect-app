// The shared CommonJS modules (see scripts/sync-parlor.js), typed for the screens.
import type { ParlorKey, ParlorLevel, ParlorResult } from './types';

interface Words {
  GAME_NAMES: Record<ParlorKey, string>;
  GAME_TAGLINES: Record<ParlorKey, string>;
  SEAT_COUNT: Record<ParlorKey, number>;
  LEVEL_TEXT: Record<ParlorKey, Record<ParlorLevel, string>>;
  HOW_TO_PLAY: Record<ParlorKey, [string, string][]>;
  ROUND_CHOICES: number[];
  ROLE_NAMES: Record<string, string>;
  firstName: (name?: string | null) => string;
  scoreText: (tenths: number) => string;
  pointsText: (game: ParlorKey, points: number) => string;
  resultText: (args: { game: ParlorKey; result: ParlorResult | null; names: string[]; me: number }) => {
    title: string;
    text: string;
    outcome: 'won' | 'lost' | 'drawn';
  };
  guessText: (last: unknown, names: string[], me: number) => string;
}

interface Cards {
  SUITS: { id: string; name: string; symbol: string; red: boolean }[];
  RANKS: string[];
  SUIT_PATHS: string[];
  COURT_PATHS: Record<number, string>;
  ROLE_ART: Record<string, { color: string; soft: string; path: string }>;
  suitOf: (card: number) => number;
  rankOf: (card: number) => number;
  isRed: (card: number) => boolean;
  cardName: (card: number) => string;
  handLayout: (count: number, width: number, cardWidth: number, gap?: number) => { left: number[]; step: number };
}

export const words: Words = require('./words');
export const cards: Cards = require('./cards');

/** The rules of each game, loaded when first played. */
export const gameRules = (key: ParlorKey): any => {
  if (key === 'police') return require('./police').policeGame;
  if (key === 'callbreak') return require('./callbreak').callbreakGame;
  return require('./pool').poolGame;
};
