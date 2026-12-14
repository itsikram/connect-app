import { useCallback, useEffect, useRef, useState } from 'react';
import { useSettings } from '../../contexts/SettingsContext';
import { useToast } from '../../contexts/ToastContext';
import type { SaveStatus } from './settingsUi';

const SAVED_NOTE_MS = 2000;

/**
 * Saves account settings one change at a time. The new value shows at once;
 * if the server refuses it, the old value comes back with an error message.
 */
export const useSettingSaver = () => {
  const { updateSettings } = useSettings();
  const { showError } = useToast();
  const [status, setStatus] = useState<Record<string, SaveStatus>>({});
  const latest = useRef<Record<string, object>>({});
  const timers = useRef<Record<string, ReturnType<typeof setTimeout>>>({});
  const alive = useRef(true);

  useEffect(() => {
    alive.current = true;
    const pending = timers.current;
    return () => {
      alive.current = false;
      Object.values(pending).forEach(clearTimeout);
    };
  }, []);

  const save = useCallback(
    async (patch: Parameters<typeof updateSettings>[0]): Promise<boolean> => {
      const keys = Object.keys(patch);
      const ticket = {};
      keys.forEach(key => {
        latest.current[key] = ticket;
      });
      const mark = (value: SaveStatus) => {
        if (!alive.current) return;
        // A newer change to the same setting owns its note from then on.
        const mine = keys.filter(key => latest.current[key] === ticket);
        setStatus(prev => ({
          ...prev,
          ...Object.fromEntries(mine.map(key => [key, value])),
        }));
      };
      mark('saving');
      const saved = await updateSettings(patch, { undoOnFailure: true });
      mark(saved ? 'saved' : '');
      if (saved) {
        keys.forEach(key => {
          clearTimeout(timers.current[key]);
          timers.current[key] = setTimeout(() => mark(''), SAVED_NOTE_MS);
        });
      } else {
        showError("That didn't save. Check your connection and try again.");
      }
      return saved;
    },
    [showError, updateSettings],
  );

  const statusOf = useCallback((key: string): SaveStatus => status[key] || '', [status]);
  return { save, statusOf };
};
