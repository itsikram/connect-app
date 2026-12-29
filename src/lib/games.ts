/**
 * The games people can play together, and what the rest of the app needs to
 * know of each: the header's bell, the AI agent, Recovery's SOS page and the tab
 * bar. A new game gets a line here, its screen in App.tsx and a tile in Menu.tsx.
 *
 * The id is also the start of the game's socket events ("chess:invite") and of
 * its notification type ("chess_invite").
 */
export const GAMES = {
  /** `path` is its page on the website; `name` is how it reads inside a sentence; `icon` is a MaterialIcons name. */
  ludo: { screen: 'LudoGame', path: 'ludo-game', name: 'Ludo', icon: 'casino' },
  chess: { screen: 'ChessGame', path: 'chess-game', name: 'chess', icon: 'extension' },
  carrom: { screen: 'CarromGame', path: 'carrom-game', name: 'carrom', icon: 'carrom' },
  police: { screen: 'ChorPoliceGame', path: 'chor-police-game', name: 'Chor Police', icon: 'security' },
  callbreak: { screen: 'CallBreakGame', path: 'call-break-game', name: 'Call Break', icon: 'content-copy' },
  pool: { screen: 'PoolGame', path: 'pool-game', name: '8 Ball Pool', icon: 'sports' },
} as const;

export type GameId = keyof typeof GAMES;
export const GAME_IDS = Object.keys(GAMES) as GameId[];

/** The game of a notification of this type, or null when it is not an invitation to one. */
export const gameOfInviteType = (type: unknown): GameId | null =>
  GAME_IDS.find((game) => type === `${game}_invite`) ?? null;

/** The name on its own: "Chess". */
export const gameTitle = (game: GameId) => GAMES[game].name.charAt(0).toUpperCase() + GAMES[game].name.slice(1);

/** The game a tapped invitation leads to. What came with a notification is checked first. */
export const gameOfNotification = (data: any): { game: GameId; gameId: string } | null => {
  const game = gameOfInviteType(data?.type);
  const gameId = String(data?.gameId || '');
  return game && /^[A-Za-z0-9_-]{1,80}$/.test(gameId) ? { game, gameId } : null;
};

/** For navigate(): a game's screen over the Menu page. `acceptInvite` takes the seat on arrival. */
export const gameRoute = (game: GameId, gameId: string, acceptInvite?: { slotIndex?: number } | boolean) =>
  ['Menu', { screen: GAMES[game].screen, initial: false, params: { gameId, acceptInvite: acceptInvite ? (game === 'ludo' && acceptInvite === true ? {} : acceptInvite) : null } }] as const;
