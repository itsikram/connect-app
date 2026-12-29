import { useCallback, useEffect, useRef, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { levelOf, type LudoLevel } from './lan/rules';

/** How strong the computer plays: its moves are in lan/rules.ts, the twin of the server's engine.js. */
export const LEVEL_NAMES: Record<LudoLevel, string> = { easy: 'Easy', medium: 'Medium', hard: 'Hard' };
export const LEVEL_TEXT: Record<LudoLevel, string> = {
  easy: 'Relaxed, makes mistakes',
  medium: 'A fair fight',
  hard: 'Seldom misses a chance',
};

const LAST_KEY = 'ludo_last_level';

export const rememberLevel = (level: LudoLevel) => {
  AsyncStorage.setItem(LAST_KEY, level).catch(() => {});
};

/** The level picked last time, and a way to pick another one (kept with rememberLevel). */
export const useLastLevel = () => {
  const [level, setLevel] = useState<LudoLevel>('medium');
  const picked = useRef(false);
  useEffect(() => {
    let gone = false;
    AsyncStorage.getItem(LAST_KEY)
      .then((saved) => {
        if (!gone && !picked.current) setLevel(levelOf(saved));
      })
      .catch(() => {});
    return () => {
      gone = true;
    };
  }, []);
  const pick = useCallback((next: LudoLevel) => {
    picked.current = true;
    setLevel(next);
  }, []);
  return [level, pick] as const;
};

/** "Vs computer · Hard" when all computers of a game play at one level. */
export const computerGameName = (players: { kind: string; level?: string | null }[] = []) => {
  const levels = new Set(players.filter((p) => p.kind === 'bot').map((p) => levelOf(p.level)));
  return levels.size === 1 ? `Vs computer · ${LEVEL_NAMES[[...levels][0]]}` : 'Vs computer';
};
