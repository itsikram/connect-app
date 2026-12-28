/**
 * The games people can play together, and what the rest of the app needs to
 * know of each: the header's bell, the AI agent, Recovery's SOS page and the tab
 * bar. A new game gets a line here, its screen in App.tsx and a tile in Menu.tsx.
 *
 * The id is also the start of the game's socket events ("chess:invite") and of
 * its notification type ("chess_invite").
 */
export const GAMES = {
  /** `name` is how it reads inside a sentence; `icon` is a MaterialIcons name. */
  ludo: { screen: 'LudoGame', name: 'Ludo', icon: 'casino' },
  chess: { screen: 'ChessGame', name: 'chess', icon: 'extension' },
  carrom: { screen: 'CarromGame', name: 'carrom', icon: 'carrom' },
  police: { screen: 'ChorPoliceGame', name: 'Chor Police', icon: 'security' },
  callbreak: { screen: 'CallBreakGame', name: 'Call Break', icon: 'content-copy' },
  pool: { screen: 'PoolGame', name: '8 Ball Pool', icon: 'sports' },
} as const;

export type GameId = keyof typeof GAMES;
export const GAME_IDS = Object.keys(GAMES) as GameId[];

/** The game of a notification of this type, or null when it is not an invitation to one. */
export const gameOfInviteType = (type: unknown): GameId | null =>
  GAME_IDS.find((game) => type === `${game}_invite`) ?? null;
