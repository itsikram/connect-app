import { useCallback, useState } from 'react';
import { useFocusEffect } from '@react-navigation/native';
import AsyncStorage from '@react-native-async-storage/async-storage';

const keyFor = (userId: string) => `@connect/menu-recent:${userId}`;
const MAX_KEPT = 8;

const readIds = async (userId: string): Promise<string[]> => {
  try {
    const parsed = JSON.parse((await AsyncStorage.getItem(keyFor(userId))) || '[]');
    return Array.isArray(parsed) ? parsed.filter((id) => typeof id === 'string') : [];
  } catch {
    return [];
  }
};

/**
 * Ids of the Menu tiles this person opened last, newest first. Saved on this
 * phone, per account.
 *
 * Opening a tile only saves it; the list on screen updates the next time the
 * Menu comes into focus, so the row never reshuffles under the finger.
 */
const useRecentMenuTiles = (userId?: string) => {
  const [recent, setRecent] = useState<string[]>([]);

  useFocusEffect(
    useCallback(() => {
      let active = true;
      if (!userId) {
        setRecent([]);
        return undefined;
      }
      void readIds(userId).then((ids) => {
        if (active) setRecent(ids);
      });
      return () => {
        active = false;
      };
    }, [userId]),
  );

  const remember = useCallback(
    async (id: string) => {
      if (!userId) return;
      const ids = await readIds(userId);
      const next = [id, ...ids.filter((other) => other !== id)].slice(0, MAX_KEPT);
      await AsyncStorage.setItem(keyFor(userId), JSON.stringify(next)).catch(() => {});
    },
    [userId],
  );

  return { recent, remember };
};

export default useRecentMenuTiles;
