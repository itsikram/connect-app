import type { ChessInvites } from '../chess/useChessInvites';
import type { ParlorKey, ParlorSound } from './types';

/** What the screen of a game hands to its menu and its table. */
export interface ParlorScreenProps {
  game: ParlorKey;
  /** This player's profile id; empty when signed out. Computer and Pass and play don't need it. */
  me: string;
  myName: string;
  myAvatar: string | null;
  myCover: string | null;
  sound: { enabled: boolean; toggle: () => void; play: ParlorSound };
  invites: ChessInvites;
  notice: string;
  setNotice: (text: string) => void;
  reduceMotion: boolean;
  /** This screen is in front; the menu stays open behind a game. */
  focused: boolean;
  onOpenGame: (gameId: string, options?: { acceptInvite?: boolean; replace?: boolean }) => void;
  onShowMenu: () => void;
  onExit: () => void;
  onShareWin: (caption: string) => void;
}
