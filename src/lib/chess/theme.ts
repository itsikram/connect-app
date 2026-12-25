import { THEME } from '../ludo/constants';

/** Chess on the game theme Ludo uses, with a board of its own (as on the website). */
export const C = {
  ...THEME,
  raised: '#121C2B',
  raised2: '#182539',
  line: 'rgba(148, 180, 210, 0.14)',
  line2: 'rgba(148, 180, 210, 0.26)',
  gold: '#FFD45E',
  boardLight: '#DCE8EF',
  boardDark: '#5C8BA6',
  coordLight: '#4B7A95',
} as const;

export const SLIDE_MS = 240;
export const LEVEL_NAMES = { easy: 'Easy', medium: 'Medium', hard: 'Hard' } as const;

/** The computer's own name repeats its level, which has a tag of its own. */
export const shortName = (player?: { name?: string | null } | null) =>
  String(player?.name || 'Player').replace(/^Computer \(\w+\)$/, 'Computer');
