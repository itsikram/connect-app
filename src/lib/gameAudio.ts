import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, Platform, Vibration, type AppStateStatus } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Audio, InterruptionModeAndroid, InterruptionModeIOS } from './avCompat';

/** The sounds of one game (Ludo, chess). Keep it outside the component: it must not change. */
export interface GameSounds<T extends string> {
  sources: Record<T, number>;
  volume?: Partial<Record<T, number>>;
  /** Noisy, untuned sounds that get a slight random pitch, so repeats don't feel robotic. */
  loose?: Partial<Record<T, true>>;
  /**
   * A short buzz for the moments you feel on a real board. Android takes the
   * length in milliseconds; iPhone only has one long buzz, kept for `iosHaptics`.
   */
  haptics?: Partial<Record<T, number | number[]>>;
  iosHaptics?: Partial<Record<T, true>>;
  /** Played for a name it does not know, and when the sound is switched on. */
  fallback: T;
  /** Where the on/off choice is kept on this phone. */
  storeKey: string;
}

const buzz = <T extends string>(set: GameSounds<T>, name: T) => {
  const pattern = set.haptics?.[name];
  if (pattern == null) return;
  try {
    if (Platform.OS === 'ios') {
      if (set.iosHaptics?.[name]) Vibration.vibrate();
      return;
    }
    Vibration.vibrate(pattern as any);
  } catch {
    // No vibrator (tablets, simulators).
  }
};

const configurePlayback = async () => {
  await Audio.setIsEnabledAsync(true);
  await Audio.setAudioModeAsync({
    allowsRecordingIOS: false,
    playsInSilentModeIOS: true,
    staysActiveInBackground: false,
    interruptionModeIOS: InterruptionModeIOS.DuckOthers,
    interruptionModeAndroid: InterruptionModeAndroid.DuckOthers,
    shouldDuckAndroid: true,
    playThroughEarpieceAndroid: false,
  });
};

export interface PlayOptions {
  /** Playback speed and pitch (1 = as recorded). */
  rate?: number;
  /** No vibration for this play. */
  silentTouch?: boolean;
}

/** Plays one game's sounds, with a switch that is remembered between games. */
export const useGameAudio = <T extends string>(set: GameSounds<T>) => {
  const { sources, storeKey } = set;
  const volume: Partial<Record<T, number>> = set.volume || {};
  const loose: Partial<Record<T, true>> = set.loose || {};
  const [soundsEnabled, setSoundsEnabled] = useState(true);
  const poolRef = useRef<Partial<Record<T, Audio.Sound>>>({});
  const modeReadyRef = useRef(false);
  const loadingRef = useRef<Promise<void> | null>(null);
  const enabledRef = useRef(true);

  useEffect(() => {
    enabledRef.current = soundsEnabled;
  }, [soundsEnabled]);

  // The player's choice is remembered between games.
  useEffect(() => {
    let alive = true;
    AsyncStorage.getItem(storeKey)
      .then((stored) => {
        if (!alive || stored !== '0') return;
        enabledRef.current = false;
        setSoundsEnabled(false);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);

  const unloadAll = useCallback(async () => {
    const loaded = Object.values(poolRef.current) as (Audio.Sound | undefined)[];
    poolRef.current = {};
    await Promise.all(
      loaded.map(async (sound) => {
        if (!sound) return;
        try {
          await sound.stopAsync();
        } catch {
          // ignore
        }
        try {
          await sound.unloadAsync();
        } catch {
          // ignore
        }
      }),
    );
  }, []);

  const ensureReady = useCallback(async () => {
    if (loadingRef.current) {
      await loadingRef.current;
      return;
    }
    loadingRef.current = (async () => {
      if (!modeReadyRef.current) {
        await configurePlayback();
        modeReadyRef.current = true;
      }
      const entries = Object.entries(sources) as [T, number][];
      await Promise.all(
        entries.map(async ([name, source]) => {
          const existing = poolRef.current[name];
          if (existing) {
            const status = await existing.getStatusAsync();
            if (status.isLoaded) return;
          }
          const { sound } = await Audio.Sound.createAsync(source, {
            shouldPlay: false,
            volume: volume[name] ?? 1,
            isLooping: false,
          });
          poolRef.current[name] = sound;
        }),
      );
    })().finally(() => {
      loadingRef.current = null;
    });
    await loadingRef.current;
  }, []);

  useEffect(() => {
    ensureReady().catch(() => {});

    const onAppState = (state: AppStateStatus) => {
      if (state !== 'active') return;
      modeReadyRef.current = false;
      configurePlayback()
        .then(() => {
          modeReadyRef.current = true;
        })
        .catch(() => {});
    };
    const sub = AppState.addEventListener('change', onAppState);

    return () => {
      sub.remove();
      unloadAll().catch(() => {});
    };
  }, [ensureReady, unloadAll]);

  const playTone = useCallback((soundType: T, rate?: number) => {
    void (async () => {
      const start = { shouldPlay: true, volume: volume[soundType] ?? 1, isLooping: false };
      try {
        if (!modeReadyRef.current) {
          await configurePlayback();
          modeReadyRef.current = true;
        }
        const existing = poolRef.current[soundType];
        if (existing) {
          const status = await existing.getStatusAsync();
          if (status.isLoaded) {
            try {
              const pitch = rate ?? (loose[soundType] ? 1 + (Math.random() * 2 - 1) * 0.05 : 1);
              await existing.setRateAsync(Math.max(0.5, Math.min(2, pitch)));
            } catch {
              // Pitch is optional polish.
            }
            await existing.replayAsync();
            return;
          }
        }
        const { sound } = await Audio.Sound.createAsync(sources[soundType], start);
        poolRef.current[soundType] = sound;
      } catch {
        try {
          await configurePlayback();
          modeReadyRef.current = true;
          const { sound } = await Audio.Sound.createAsync(sources[soundType], start);
          poolRef.current[soundType] = sound;
        } catch {
          // Keep gameplay unblocked if a tone fails.
        }
      }
    })();
  }, []);

  const playSound = useCallback(
    (soundType: string, options: PlayOptions = {}) => {
      if (!enabledRef.current) return;
      const type = (sources[soundType as T] ? soundType : set.fallback) as T;
      if (!options.silentTouch) buzz(set, type);
      playTone(type, options.rate);
    },
    [playTone],
  );

  const toggleSounds = useCallback(() => {
    const next = !enabledRef.current;
    enabledRef.current = next;
    setSoundsEnabled(next);
    AsyncStorage.setItem(storeKey, next ? '1' : '0').catch(() => {});
    if (next) playTone(set.fallback);
  }, [playTone]);

  return { soundsEnabled, setSoundsEnabled, playSound, toggleSounds };
};
