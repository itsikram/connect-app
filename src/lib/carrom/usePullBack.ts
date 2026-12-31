import { useCallback, useEffect, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';

const KEY = 'carrom.pullBack';

/** Shooting the old way on this phone: pull back on the board and let go. */
export const usePullBack = () => {
  const [pull, setPull] = useState(false);
  useEffect(() => {
    AsyncStorage.getItem(KEY)
      .then((stored) => setPull(stored === '1'))
      .catch(() => {});
  }, []);
  const change = useCallback((on: boolean) => {
    setPull(on);
    AsyncStorage.setItem(KEY, on ? '1' : '0').catch(() => {});
  }, []);
  return [pull, change] as const;
};
