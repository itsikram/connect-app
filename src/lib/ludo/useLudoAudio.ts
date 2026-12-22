import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, Platform, Vibration, type AppStateStatus } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Audio, InterruptionModeAndroid, InterruptionModeIOS } from '../avCompat';

export type SoundType =
  | 'diceRoll'
  | 'diceLand'
  | 'pieceMove'
  | 'pieceOut'
  | 'pieceHome'
  | 'safeSpot'
  | 'capture'
  | 'rolledSix'
  | 'threeSixes'
  | 'yourTurn'
  | 'turnChange'
  | 'buttonClick'
  | 'join'
  | 'win'
  | 'lose'
  | 'error';

// Made by scripts/generate-ludo-sounds.js (wooden board-game set, all in C major).
const SOUND_SOURCES: Record<SoundType, number> = {
  diceRoll: require('../../assets/sounds/ludo/diceRoll.wav'),
  diceLand: require('../../assets/sounds/ludo/diceLand.wav'),
  pieceMove: require('../../assets/sounds/ludo/pieceMove.wav'),
  pieceOut: require('../../assets/sounds/ludo/pieceOut.wav'),
  pieceHome: require('../../assets/sounds/ludo/pieceHome.wav'),
  safeSpot: require('../../assets/sounds/ludo/safeSpot.wav'),
  capture: require('../../assets/sounds/ludo/capture.wav'),
  rolledSix: require('../../assets/sounds/ludo/rolledSix.wav'),
  threeSixes: require('../../assets/sounds/ludo/threeSixes.wav'),
  yourTurn: require('../../assets/sounds/ludo/yourTurn.wav'),
  turnChange: require('../../assets/sounds/ludo/turnChange.wav'),
  buttonClick: require('../../assets/sounds/ludo/buttonClick.wav'),
  join: require('../../assets/sounds/ludo/join.wav'),
  win: require('../../assets/sounds/ludo/win.wav'),
  lose: require('../../assets/sounds/ludo/lose.wav'),
  error: require('../../assets/sounds/ludo/error.wav'),
};

// Only the noisy, untuned sounds get a slight random pitch so repeats don't
// feel robotic; everything musical keeps its tuning.
const LOOSE: Partial<Record<SoundType, true>> = { diceRoll: true, diceLand: true, capture: true, buttonClick: true };

const VOLUME: Partial<Record<SoundType, number>> = { pieceMove: 0.8, turnChange: 0.7, buttonClick: 0.7, diceLand: 0.9 };

// A short buzz for the moments you feel on a real board. Android takes the
// length in milliseconds; iPhone only has one long buzz, kept for big moments.
const HAPTICS: Partial<Record<SoundType, number | number[]>> = {
  diceLand: 12,
  pieceOut: 14,
  pieceHome: [0, 18, 70, 28],
  capture: [0, 35, 60, 45],
  rolledSix: 18,
  threeSixes: 45,
  yourTurn: 20,
  win: [0, 40, 90, 40, 90, 80],
  error: 30,
};
const IOS_HAPTICS: Partial<Record<SoundType, true>> = { capture: true, win: true };

const STORE_KEY = 'ludo.soundsEnabled';

const buzz = (soundType: SoundType) => {
  const pattern = HAPTICS[soundType];
  if (pattern == null) return;
  try {
    if (Platform.OS === 'ios') {
      if (IOS_HAPTICS[soundType]) Vibration.vibrate();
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

export const useLudoAudio = () => {
  const [soundsEnabled, setSoundsEnabled] = useState(true);
  const poolRef = useRef<Partial<Record<SoundType, Audio.Sound>>>({});
  const modeReadyRef = useRef(false);
  const loadingRef = useRef<Promise<void> | null>(null);
  const enabledRef = useRef(true);

  useEffect(() => {
    enabledRef.current = soundsEnabled;
  }, [soundsEnabled]);

  // The player's choice is remembered between games.
  useEffect(() => {
    let alive = true;
    AsyncStorage.getItem(STORE_KEY)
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
    const loaded = Object.values(poolRef.current);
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
      const entries = Object.entries(SOUND_SOURCES) as [SoundType, number][];
      await Promise.all(
        entries.map(async ([name, source]) => {
          const existing = poolRef.current[name];
          if (existing) {
            const status = await existing.getStatusAsync();
            if (status.isLoaded) return;
          }
          const { sound } = await Audio.Sound.createAsync(source, {
            shouldPlay: false,
            volume: VOLUME[name] ?? 1,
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

  const playTone = useCallback((soundType: SoundType, rate?: number) => {
    void (async () => {
      const start = { shouldPlay: true, volume: VOLUME[soundType] ?? 1, isLooping: false };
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
              const pitch = rate ?? (LOOSE[soundType] ? 1 + (Math.random() * 2 - 1) * 0.05 : 1);
              await existing.setRateAsync(Math.max(0.5, Math.min(2, pitch)));
            } catch {
              // Pitch is optional polish.
            }
            await existing.replayAsync();
            return;
          }
        }
        const { sound } = await Audio.Sound.createAsync(SOUND_SOURCES[soundType], start);
        poolRef.current[soundType] = sound;
      } catch {
        try {
          await configurePlayback();
          modeReadyRef.current = true;
          const { sound } = await Audio.Sound.createAsync(SOUND_SOURCES[soundType], start);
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
      const type = (SOUND_SOURCES[soundType as SoundType] ? soundType : 'buttonClick') as SoundType;
      if (!options.silentTouch) buzz(type);
      playTone(type, options.rate);
    },
    [playTone],
  );

  const toggleSounds = useCallback(() => {
    const next = !enabledRef.current;
    enabledRef.current = next;
    setSoundsEnabled(next);
    AsyncStorage.setItem(STORE_KEY, next ? '1' : '0').catch(() => {});
    if (next) playTone('buttonClick');
  }, [playTone]);

  return { soundsEnabled, setSoundsEnabled, playSound, toggleSounds };
};
