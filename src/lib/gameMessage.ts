import { GAMES, GAME_IDS, type GameId } from './games';

// Invitations to a game as a message in the chat of the two. The server writes
// them when a host invites somebody (server/sockets/rooms/invitation.js). The
// twin of web/src/utils/gameMessage.js.

export const isGameMessage = (msg: any): boolean => msg?.messageType === 'game';

/** One line for lists and alerts, without the address: "🎲 Let's play Ludo!" */
export const gameMessagePreview = (msg: any): string => String(msg?.message || '').split('\n')[0].trim() || '🎲 Game invitation';

/**
 * The game an invitation in a chat leads to, or null. Only the names of our
 * games and an id are taken from the text, never the address.
 */
export const gameOfMessage = (msg: any): { game: GameId; gameId: string } | null => {
  if (!isGameMessage(msg)) return null;
  const [, page, gameId] = /https?:\/\/[^\s/]+\/([a-z-]+)\/([A-Za-z0-9_-]{1,64})(?=\s|$)/.exec(String(msg.message || '')) || [];
  const game = GAME_IDS.find((id) => GAMES[id].path === page);
  return game && gameId ? { game, gameId } : null;
};
