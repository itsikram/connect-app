import React, { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';

export interface CarromInviteRequest {
  id: string;
  name?: string;
}

interface CarromGameContextType {
  /** A carrom screen is open: the tab bar hides. */
  isCarromGameActive: boolean;
  setCarromGameActive: (active: boolean) => void;
  /** "Invite this person to carrom" from elsewhere in the app; the carrom menu starts the game. */
  pendingCarromInvite: CarromInviteRequest | null;
  requestCarromInvite: (invite: CarromInviteRequest) => void;
  consumeCarromInvite: () => void;
}

const CarromGameContext = createContext<CarromGameContextType | undefined>(undefined);

export const CarromGameProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
  const [isCarromGameActive, setCarromGameActive] = useState(false);
  const [pendingCarromInvite, requestCarromInvite] = useState<CarromInviteRequest | null>(null);
  const consumeCarromInvite = useCallback(() => requestCarromInvite(null), []);
  const value = useMemo(
    () => ({ isCarromGameActive, setCarromGameActive, pendingCarromInvite, requestCarromInvite, consumeCarromInvite }),
    [isCarromGameActive, pendingCarromInvite, consumeCarromInvite],
  );
  return <CarromGameContext.Provider value={value}>{children}</CarromGameContext.Provider>;
};

export const useCarromGame = () => {
  const context = useContext(CarromGameContext);
  if (context === undefined) {
    throw new Error('useCarromGame must be used within a CarromGameProvider');
  }
  return context;
};
