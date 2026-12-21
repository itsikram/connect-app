import { useCallback, useEffect, useRef, useState } from 'react';
import type { Audio } from '../lib/avCompat';
import { loadDriveChatFile } from '../lib/privateChatFiles';
import { stopSpokenPlayback } from '../lib/speakMessagePlayback';
import { createPlayableVoiceSound } from '../lib/voiceMessageAudio';
import { restoreChatPlaybackAudioMode } from './useComposerLiveTranscribe';

type Status = 'idle' | 'loading' | 'playing' | 'paused' | 'failed';
type State = { key: string | null; status: Status; time: number; duration: number };
type Playable = { key: string; url: string; isPrivate?: boolean };

const IDLE: State = { key: null, status: 'idle', time: 0, duration: 0 };

/**
 * Plays the voice messages and music in a list, one at a time. `key` and
 * `status` say which item is on; times are in seconds.
 */
export default function useListPlayer() {
  const [state, setState] = useState<State>(IDLE);
  const sound = useRef<Audio.Sound | null>(null);
  const file = useRef<{ dispose: () => void } | null>(null);
  // The item being loaded or played: an answer for any other one is too late
  const wanted = useRef<string | null>(null);

  const release = useCallback(() => {
    sound.current?.unloadAsync().catch(() => {});
    sound.current = null;
    file.current?.dispose();
    file.current = null;
  }, []);

  const stop = useCallback(() => {
    wanted.current = null;
    release();
    setState(IDLE);
  }, [release]);

  useEffect(
    () => () => {
      wanted.current = null;
      release();
    },
    [release],
  );

  const start = async (item: Playable) => {
    release();
    wanted.current = item.key;
    const isWanted = () => wanted.current === item.key;
    setState({ ...IDLE, key: item.key, status: 'loading' });
    try {
      await stopSpokenPlayback();
      await restoreChatPlaybackAudioMode();
      let uri = item.url;
      if (item.isPrivate) {
        const loaded = await loadDriveChatFile(item.url);
        if (!isWanted()) {
          loaded.dispose();
          return;
        }
        file.current = loaded;
        uri = loaded.uri;
      }
      const next = await createPlayableVoiceSound(
        uri,
        { shouldPlay: true, progressUpdateIntervalMillis: 250, volume: 1, isLooping: false },
        (status: any) => {
          if (!isWanted() || !status.isLoaded) return;
          if (status.didJustFinish) {
            stop();
            return;
          }
          setState(now => ({
            ...now,
            time: (status.positionMillis || 0) / 1000,
            duration: (status.durationMillis || 0) / 1000 || now.duration,
          }));
        },
      );
      if (!isWanted()) {
        next.unloadAsync().catch(() => {});
        return;
      }
      sound.current = next;
      setState(now => ({ ...now, status: 'playing' }));
    } catch {
      if (!isWanted()) return;
      release();
      setState({ ...IDLE, key: item.key, status: 'failed' });
    }
  };

  const toggle = async (item: Playable) => {
    const status = state.key === item.key ? state.status : 'idle';
    if (status === 'loading') return;
    if (status !== 'playing' && status !== 'paused') {
      start(item);
      return;
    }
    try {
      if (status === 'playing') await sound.current?.pauseAsync();
      else await sound.current?.playAsync();
      setState(now =>
        now.key === item.key ? { ...now, status: status === 'playing' ? 'paused' : 'playing' } : now,
      );
    } catch {
      start(item);
    }
  };

  return { ...state, toggle, stop };
}
