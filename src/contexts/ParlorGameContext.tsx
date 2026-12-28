import React, { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';
import type { ParlorKey } from '../lib/parlor/types';

export interface ParlorInviteRequest {
  id: string;
  name?: string;
}

interface ParlorGameContextType {
  /** A Chor Police, Call Break or pool screen is open: the tab bar hides. */
  isParlorGameActive: boolean;
  setParlorGameActive: (active: boolean) => void;
  /** "Invite this person to ..." from elsewhere in the app; that game's menu starts it. */
  pendingParlorInvite: (ParlorInviteRequest & { game: ParlorKey }) | null;
  requestParlorInvite: (game: ParlorKey, invite: ParlorInviteRequest) => void;
  consumeParlorInvite: () => void;
}

const ParlorGameContext = createContext<ParlorGameContextType | undefined>(undefined);

export const ParlorGameProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
  const [isParlorGameActive, setParlorGameActive] = useState(false);
  const [pendingParlorInvite, setPending] = useState<ParlorGameContextType['pendingParlorInvite']>(null);
  const requestParlorInvite = useCallback((game: ParlorKey, invite: ParlorInviteRequest) => setPending({ ...invite, game }), []);
  const consumeParlorInvite = useCallback(() => setPending(null), []);
  const value = useMemo(
    () => ({ isParlorGameActive, setParlorGameActive, pendingParlorInvite, requestParlorInvite, consumeParlorInvite }),
    [isParlorGameActive, pendingParlorInvite, requestParlorInvite, consumeParlorInvite],
  );
  return <ParlorGameContext.Provider value={value}>{children}</ParlorGameContext.Provider>;
};

export const useParlorGame = () => {
  const context = useContext(ParlorGameContext);
  if (context === undefined) throw new Error('useParlorGame must be used within a ParlorGameProvider');
  return context;
};
