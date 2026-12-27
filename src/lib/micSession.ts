import { useEffect } from 'react';

/**
 * Who is recording with the microphone right now (a voice message, voice
 * typing). The walkie-talkie asks before it joins by itself: a friend's voice
 * must not start playing into a recording. Calls have their own callSession.
 */
const busy = new Set<string>();

export const isMicBusy = () => busy.size > 0;

/** Whether `key` ('voice-message', 'voice-typing') has the microphone. */
export const isMicBusyWith = (key: string) => busy.has(key);

/** Marks `key` as using the microphone while `on` is true. */
export const useMicBusy = (key: string, on: boolean) => {
  useEffect(() => {
    if (!on) return undefined;
    busy.add(key);
    return () => {
      busy.delete(key);
    };
  }, [key, on]);
};
