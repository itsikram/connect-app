import { useCallback, useEffect, useState } from 'react';
import api from '../lib/api';
import { sharedMediaItems, type SharedItem } from '../lib/sharedMedia';

/** Everything the signed-in person and `profileId` sent each other, newest first. */
export default function useSharedMedia(profileId: string) {
  const [items, setItems] = useState<SharedItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError(false);
    api
      .get('/message/media', { params: { profileId, all: 1 }, signal: controller.signal })
      .then(({ data }) => {
        if (!controller.signal.aborted) setItems(sharedMediaItems(data));
      })
      .catch(() => {
        if (!controller.signal.aborted) setError(true);
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [profileId, attempt]);

  const retry = useCallback(() => setAttempt(n => n + 1), []);
  return { items, loading, error, retry };
}
