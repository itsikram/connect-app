import React, { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';

export interface ChessInviteRequest {
  id: string;
  name?: string;
}

interface ChessGameContextType {
  /** A chess screen is open: the tab bar hides. */
  isChessGameActive: boolean;
  setChessGameActive: (active: boolean) => void;
  /** "Invite this person to chess" from elsewhere in the app; the chess menu starts the game. */
  pendingChessInvite: ChessInviteRequest | null;
  requestChessInvite: (invite: ChessInviteRequest) => void;
  consumeChessInvite: () => void;
}

const ChessGameContext = createContext<ChessGameContextType | undefined>(undefined);

export const ChessGameProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
  const [isChessGameActive, setChessGameActive] = useState(false);
  const [pendingChessInvite, requestChessInvite] = useState<ChessInviteRequest | null>(null);
  const consumeChessInvite = useCallback(() => requestChessInvite(null), []);
  const value = useMemo(
    () => ({ isChessGameActive, setChessGameActive, pendingChessInvite, requestChessInvite, consumeChessInvite }),
    [isChessGameActive, pendingChessInvite, consumeChessInvite],
  );
  return <ChessGameContext.Provider value={value}>{children}</ChessGameContext.Provider>;
};

export const useChessGame = () => {
  const context = useContext(ChessGameContext);
  if (context === undefined) {
    throw new Error('useChessGame must be used within a ChessGameProvider');
  }
  return context;
};
