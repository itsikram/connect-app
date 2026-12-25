import { useEffect, useSyncExternalStore } from 'react';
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

/** How long the sounds stay open after the last screen of a game has closed. */
const LINGER_MS = 1200;
/** A sound that took longer than this to load is not played any more. */
const LATE_MS = 1500;

/**
 * One set of open sounds for a whole game. Its menu and its board are two
 * screens on top of each other, and Android gives an app only about 40 sound
 * channels, one per open sound: with a set for each screen they ran out, and
 * then nothing in the app could make a sound any more.
 */
const createDeck = <T extends string>(set: GameSounds<T>) => {
  const { sources, storeKey } = set;
  const names = Object.keys(sources) as T[];
  const opened = new Map<T, Promise<Audio.Sound>>();
  const listeners = new Set<() => void>();
  let users = 0;
  let on = true;
  let mode: Promise<void> | null = null;
  let closing: ReturnType<typeof setTimeout> | null = null;
  let appState: { remove: () => void } | null = null;

  const prepare = () => {
    if (!mode) {
      const next = configurePlayback();
      mode = next;
      next.catch(() => {
        if (mode === next) mode = null;
      });
    }
    return mode;
  };

  const close = (name: T) => {
    const sound = opened.get(name);
    opened.delete(name);
    // Also one that is still loading: it closes as soon as it is there.
    sound?.then((loaded) => loaded.unloadAsync()).catch(() => {});
  };

  const open = (name: T) => {
    const known = opened.get(name);
    if (known) return known;
    const sound = prepare()
      .catch(() => {})
      .then(() => Audio.Sound.createAsync(sources[name], { shouldPlay: false, volume: set.volume?.[name] ?? 1, isLooping: false }))
      .then((result) => result.sound);
    opened.set(name, sound);
    sound.catch(() => {
      if (opened.get(name) === sound) opened.delete(name);
    });
    return sound;
  };

  /** One after the other, so opening a game stays smooth on a small phone. */
  const openAll = async () => {
    for (const name of names) {
      if (!users || !on) return;
      await open(name).catch(() => {});
    }
  };

  const start = async (name: T, rate?: number) => {
    const sound = await open(name);
    const status = await sound.getStatusAsync();
    if (!status.isLoaded) throw new Error('not loaded');
    try {
      const pitch = rate ?? (set.loose?.[name] ? 1 + (Math.random() * 2 - 1) * 0.05 : 1);
      await sound.setRateAsync(Math.max(0.5, Math.min(2, pitch)));
    } catch {
      // Pitch is optional polish.
    }
    return sound;
  };

  const playTone = async (name: T, rate?: number) => {
    const asked = Date.now();
    for (let attempt = 0; attempt < 2; attempt += 1) {
      try {
        const sound = await start(name, rate);
        if (users && on && Date.now() - asked < LATE_MS) await sound.replayAsync();
        return;
      } catch {
        // Open it afresh once; the game goes on without the sound if that fails too.
        close(name);
      }
    }
  };

  const switchTo = (next: boolean) => {
    if (on === next) return;
    on = next;
    listeners.forEach((listener) => listener());
  };

  const enter = () => {
    users += 1;
    if (closing) clearTimeout(closing);
    closing = null;
    if (users === 1) {
      appState = AppState.addEventListener('change', (state: AppStateStatus) => {
        if (state !== 'active') return;
        mode = null;
        prepare().catch(() => {});
      });
      // The player's choice is remembered between games.
      AsyncStorage.getItem(storeKey)
        .catch(() => null)
        .then((stored) => {
          switchTo(stored !== '0');
          return openAll();
        });
    }
    return () => {
      users -= 1;
      if (users) return;
      appState?.remove();
      appState = null;
      closing = setTimeout(() => {
        closing = null;
        mode = null;
        [...opened.keys()].forEach(close);
      }, LINGER_MS);
    };
  };

  const playSound = (soundType: string, options: PlayOptions = {}) => {
    if (!on) return;
    const name = (sources[soundType as T] ? soundType : set.fallback) as T;
    if (!options.silentTouch) buzz(set, name);
    playTone(name, options.rate);
  };

  const toggleSounds = () => {
    switchTo(!on);
    AsyncStorage.setItem(storeKey, on ? '1' : '0').catch(() => {});
    if (!on) return;
    playTone(set.fallback);
    openAll();
  };

  const subscribe = (listener: () => void) => {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  };

  return { enter, playSound, toggleSounds, subscribe, isOn: () => on };
};

const decks = new Map<string, ReturnType<typeof createDeck>>();

/** Plays one game's sounds, with a switch that is remembered between games. */
export const useGameAudio = <T extends string>(set: GameSounds<T>) => {
  let deck = decks.get(set.storeKey);
  if (!deck) {
    deck = createDeck(set) as ReturnType<typeof createDeck>;
    decks.set(set.storeKey, deck);
  }
  const { enter, playSound, toggleSounds, subscribe, isOn } = deck;
  useEffect(() => enter(), [enter]);
  const soundsEnabled = useSyncExternalStore(subscribe, isOn, isOn);
  return { soundsEnabled, playSound, toggleSounds };
};
