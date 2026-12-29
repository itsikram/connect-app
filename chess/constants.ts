export const COLORS = ['#E53935', '#43A047', '#1E88E5', '#FDD835'] as const;
export const PLAYER_NAMES = ['Red', 'Green', 'Blue', 'Yellow'] as const;
export const PLAYER_EMOJIS = ['🔴', '🟢', '🔵', '🟡'] as const;
export const PLAYER_LETTERS = ['R', 'G', 'B', 'Y'] as const;
export const BOARD_GRID_STROKE = '#C5CDD6';
export const BOARD_OUTER_STROKE = '#1A2330';
export const DEFAULT_MAX_STEPS = 59;
export const HOME_COLUMN_LENGTH = 6;

export type PathPoint = { x: number; y: number };

export const PATHS: Record<number, PathPoint[]> = {
  0: [
    { x: 1, y: 6 }, { x: 2, y: 6 }, { x: 3, y: 6 }, { x: 4, y: 6 }, { x: 5, y: 6 },
    { x: 6, y: 5 }, { x: 6, y: 4 }, { x: 6, y: 3 }, { x: 6, y: 2 }, { x: 6, y: 1 },
    { x: 6, y: 0 }, { x: 7, y: 0 }, { x: 8, y: 0 },
    { x: 8, y: 1 }, { x: 8, y: 2 }, { x: 8, y: 3 }, { x: 8, y: 4 }, { x: 8, y: 5 },
    { x: 9, y: 6 }, { x: 10, y: 6 }, { x: 11, y: 6 }, { x: 12, y: 6 }, { x: 13, y: 6 },
    { x: 14, y: 6 }, { x: 14, y: 7 }, { x: 14, y: 8 },
    { x: 13, y: 8 }, { x: 12, y: 8 }, { x: 11, y: 8 }, { x: 10, y: 8 }, { x: 9, y: 8 },
    { x: 8, y: 9 }, { x: 8, y: 10 }, { x: 8, y: 11 }, { x: 8, y: 12 }, { x: 8, y: 13 },
    { x: 8, y: 14 }, { x: 7, y: 14 }, { x: 6, y: 14 },
    { x: 6, y: 13 }, { x: 6, y: 12 }, { x: 6, y: 11 }, { x: 6, y: 10 }, { x: 6, y: 9 },
    { x: 5, y: 8 }, { x: 4, y: 8 }, { x: 3, y: 8 }, { x: 2, y: 8 }, { x: 1, y: 8 },
    { x: 0, y: 8 }, { x: 0, y: 7 },
    { x: 1, y: 7 }, { x: 2, y: 7 }, { x: 3, y: 7 }, { x: 4, y: 7 }, { x: 5, y: 7 }, { x: 6, y: 7 },
  ],
  1: [
    { x: 8, y: 1 }, { x: 8, y: 2 }, { x: 8, y: 3 }, { x: 8, y: 4 }, { x: 8, y: 5 },
    { x: 9, y: 6 }, { x: 10, y: 6 }, { x: 11, y: 6 }, { x: 12, y: 6 }, { x: 13, y: 6 },
    { x: 14, y: 6 }, { x: 14, y: 7 }, { x: 14, y: 8 },
    { x: 13, y: 8 }, { x: 12, y: 8 }, { x: 11, y: 8 }, { x: 10, y: 8 }, { x: 9, y: 8 },
    { x: 8, y: 9 }, { x: 8, y: 10 }, { x: 8, y: 11 }, { x: 8, y: 12 }, { x: 8, y: 13 },
    { x: 8, y: 14 }, { x: 7, y: 14 }, { x: 6, y: 14 },
    { x: 6, y: 13 }, { x: 6, y: 12 }, { x: 6, y: 11 }, { x: 6, y: 10 }, { x: 6, y: 9 },
    { x: 5, y: 8 }, { x: 4, y: 8 }, { x: 3, y: 8 }, { x: 2, y: 8 }, { x: 1, y: 8 },
    { x: 0, y: 8 }, { x: 0, y: 7 }, { x: 0, y: 6 },
    { x: 1, y: 6 }, { x: 2, y: 6 }, { x: 3, y: 6 }, { x: 4, y: 6 }, { x: 5, y: 6 },
    { x: 6, y: 5 }, { x: 6, y: 4 }, { x: 6, y: 3 }, { x: 6, y: 2 }, { x: 6, y: 1 },
    { x: 6, y: 0 }, { x: 7, y: 0 },
    { x: 7, y: 1 }, { x: 7, y: 2 }, { x: 7, y: 3 }, { x: 7, y: 4 }, { x: 7, y: 5 }, { x: 7, y: 6 },
  ],
  2: [
    { x: 6, y: 13 }, { x: 6, y: 12 }, { x: 6, y: 11 }, { x: 6, y: 10 }, { x: 6, y: 9 },
    { x: 5, y: 8 }, { x: 4, y: 8 }, { x: 3, y: 8 }, { x: 2, y: 8 }, { x: 1, y: 8 },
    { x: 0, y: 8 }, { x: 0, y: 7 }, { x: 0, y: 6 },
    { x: 1, y: 6 }, { x: 2, y: 6 }, { x: 3, y: 6 }, { x: 4, y: 6 }, { x: 5, y: 6 },
    { x: 6, y: 5 }, { x: 6, y: 4 }, { x: 6, y: 3 }, { x: 6, y: 2 }, { x: 6, y: 1 },
    { x: 6, y: 0 }, { x: 7, y: 0 }, { x: 8, y: 0 },
    { x: 8, y: 1 }, { x: 8, y: 2 }, { x: 8, y: 3 }, { x: 8, y: 4 }, { x: 8, y: 5 },
    { x: 9, y: 6 }, { x: 10, y: 6 }, { x: 11, y: 6 }, { x: 12, y: 6 }, { x: 13, y: 6 },
    { x: 14, y: 6 }, { x: 14, y: 7 }, { x: 14, y: 8 },
    { x: 13, y: 8 }, { x: 12, y: 8 }, { x: 11, y: 8 }, { x: 10, y: 8 }, { x: 9, y: 8 },
    { x: 8, y: 9 }, { x: 8, y: 10 }, { x: 8, y: 11 }, { x: 8, y: 12 }, { x: 8, y: 13 },
    { x: 8, y: 14 }, { x: 7, y: 14 },
    { x: 7, y: 13 }, { x: 7, y: 12 }, { x: 7, y: 11 }, { x: 7, y: 10 }, { x: 7, y: 9 }, { x: 7, y: 8 },
  ],
  3: [
    { x: 13, y: 8 }, { x: 12, y: 8 }, { x: 11, y: 8 }, { x: 10, y: 8 }, { x: 9, y: 8 },
    { x: 8, y: 9 }, { x: 8, y: 10 }, { x: 8, y: 11 }, { x: 8, y: 12 }, { x: 8, y: 13 },
    { x: 8, y: 14 }, { x: 7, y: 14 }, { x: 6, y: 14 },
    { x: 6, y: 13 }, { x: 6, y: 12 }, { x: 6, y: 11 }, { x: 6, y: 10 }, { x: 6, y: 9 },
    { x: 5, y: 8 }, { x: 4, y: 8 }, { x: 3, y: 8 }, { x: 2, y: 8 }, { x: 1, y: 8 },
    { x: 0, y: 8 }, { x: 0, y: 7 }, { x: 0, y: 6 },
    { x: 1, y: 6 }, { x: 2, y: 6 }, { x: 3, y: 6 }, { x: 4, y: 6 }, { x: 5, y: 6 },
    { x: 6, y: 5 }, { x: 6, y: 4 }, { x: 6, y: 3 }, { x: 6, y: 2 }, { x: 6, y: 1 },
    { x: 6, y: 0 }, { x: 7, y: 0 }, { x: 8, y: 0 },
    { x: 8, y: 1 }, { x: 8, y: 2 }, { x: 8, y: 3 }, { x: 8, y: 4 }, { x: 8, y: 5 },
    { x: 9, y: 6 }, { x: 10, y: 6 }, { x: 11, y: 6 }, { x: 12, y: 6 }, { x: 13, y: 6 },
    { x: 14, y: 6 }, { x: 14, y: 7 },
    { x: 13, y: 7 }, { x: 12, y: 7 }, { x: 11, y: 7 }, { x: 10, y: 7 }, { x: 9, y: 7 }, { x: 8, y: 7 },
  ],
};

// Where the four tokens wait in each yard, as the top-left corner of a
// one-cell box (so the token's centre is half a cell further). Spread out so
// each token stands on its own spot of the yard's tray.
const yardSpots = (x0: number, y0: number): PathPoint[] => [
  { x: x0 + 1.55, y: y0 + 1.55 },
  { x: x0 + 3.45, y: y0 + 1.55 },
  { x: x0 + 1.55, y: y0 + 3.45 },
  { x: x0 + 3.45, y: y0 + 3.45 },
];
export const YARD_ORIGINS: PathPoint[] = [
  { x: 0, y: 0 },
  { x: 9, y: 0 },
  { x: 0, y: 9 },
  { x: 9, y: 9 },
];
export const HOME_POSITIONS: PathPoint[][] = YARD_ORIGINS.map((origin) => yardSpots(origin.x, origin.y));

export const STEP_DURATION_MS = 90;
export const DICE_ROLL_ANIMATION_MS = 950;
export const DICE_RESULT_DISPLAY_MS = 1000;
// Minimum time every player sees a landed dice face before anyone can roll again online.
export const DICE_MIN_VISIBLE_MS = 2000;

// The dice sits in the 3x3 centre. It is kept a little smaller than the centre
// so each colour's triangle keeps an outer band where finished tokens are
// shown (in cells, measured from the board centre).
export const CENTER_DICE_CELLS = 2.1;
// The die itself and the round pad it sits on.
export const DICE_FACE_CELLS = 1.42;
export const DICE_PAD_CELLS = 2.06;
export const FINISHED_TOKEN_BAND_CELLS = 1.28;
export const FINISHED_TOKEN_SIZE_CELLS = 0.4;
export const FINISHED_TOKEN_GAP_CELLS = 0.5;
export const AUTO_MOVE_DELAY_MS = 120;
export const TURN_TRANSITION_DELAY_MS = 200;
export const ROLL_UNLOCK_DELAY_MS = 100;
export const SIX_LIMIT_TRANSITION_DELAY_MS = 500;
export const BOARD_CELLS = 15;

export const THEME = {
  bg: '#0A111C',
  bgElevated: '#121C2B',
  bgPanel: 'rgba(17, 27, 42, 0.94)',
  surface: 'rgba(255, 255, 255, 0.06)',
  surfaceHover: 'rgba(255, 255, 255, 0.1)',
  border: 'rgba(255, 255, 255, 0.1)',
  borderStrong: 'rgba(255, 255, 255, 0.18)',
  text: '#F3F7FC',
  muted: '#93A4B8',
  // Connect's brand cyan; dark text goes on top of it.
  accent: '#12C8EA',
  accent2: '#58D8F0',
  onAccent: '#04222B',
  warn: '#F5B81F',
  danger: '#F0616D',
  success: '#34D399',
  radius: 20,
  radiusSm: 12,
  // The board itself: warm ivory tiles in a dark tray.
  boardFace: '#FFFFFF',
  boardBase: '#EDE4D3',
  boardLine: '#DDD2BD',
  boardFrame: '#172438',
  boardFrameEdge: '#2A4060',
} as const;

/**
 * The four board colours with the shades the board, tokens and panels are
 * drawn in, by board corner: 0 red (top left), 1 green (top right), 2 blue
 * (bottom left), 3 yellow (bottom right).
 */
export const SEAT_THEME = [
  { name: 'Red', base: '#E5484D', light: '#FF8A8E', dark: '#B4232A', deep: '#7A1218', soft: '#FDE3E4', ink: '#FFFFFF' },
  { name: 'Green', base: '#2FA84F', light: '#72DB8C', dark: '#1E7A38', deep: '#115226', soft: '#DDF5E3', ink: '#FFFFFF' },
  { name: 'Blue', base: '#2F7DE1', light: '#7CB6FF', dark: '#1C56A8', deep: '#123A75', soft: '#DCEBFF', ink: '#FFFFFF' },
  { name: 'Yellow', base: '#F5B81F', light: '#FFDD6E', dark: '#C98A00', deep: '#8A5E00', soft: '#FFF3CC', ink: '#3B2A00' },
] as const;
export type SeatTheme = (typeof SEAT_THEME)[number];

/** Start squares (the only safe squares on the shared track), by board corner. */
export const START_CELLS: PathPoint[] = [
  { x: 1, y: 6 },
  { x: 8, y: 1 },
  { x: 6, y: 13 },
  { x: 13, y: 8 },
];
