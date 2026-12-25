import { useCallback, useEffect, useRef, useState } from 'react';
import api, { connectAPI } from '../api';
import type { ConnectUser } from './types';

/** This player's connects, and a search over everyone, for picking who to play with (Ludo and chess). */
export const useConnectSearch = (me: string, active: boolean) => {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<ConnectUser[]>([]);
  const [loading, setLoading] = useState(false);
  const [list, setList] = useState<ConnectUser[]>([]);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    if (!active || !me) return;
    connectAPI
      .getConnectList(me)
      .then((res) => setList(Array.isArray(res.data) ? res.data : []))
      .catch(() => setList([]));
  }, [active, me]);
  useEffect(
    () => () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    },
    [],
  );
  const onChange = useCallback((text: string) => {
    setQuery(text);
    if (timerRef.current) clearTimeout(timerRef.current);
    if (!text || text.trim().length < 2) {
      setResults([]);
      return;
    }
    timerRef.current = setTimeout(async () => {
      try {
        setLoading(true);
        const res = await api.get(`/search?input=${encodeURIComponent(text)}`);
        setResults(res.data?.users || []);
      } catch {
        setResults([]);
      } finally {
        setLoading(false);
      }
    }, 300);
  }, []);
  return { query, results, loading, list, onChange };
};
