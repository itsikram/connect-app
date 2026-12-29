import { useEffect, useSyncExternalStore } from 'react';
import { AppState, Platform, Vibration, type AppStateStatus } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Audio, InterruptionModeAndroid, InterruptionModeIOS } from './avCompat';

/** The sounds of one game (Ludo, chess, carrom). Keep it outside the component: it must not change. */
export interface GameSounds<T extends string> {
  sources: Record<T, number>;
  /**
   * More recordings of a sound that has to overlap itself. They take turns with
   * the one in `sources`: a single one starts again from the beginning and cuts
   * itself off. Each is one more open sound (see createDeck), so only a few.
   */
  voices?: Partial<Record<T, number[]>>;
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
  /** 0..1, on top of the volume this sound has in its set. */
  volume?: number;
  /** No vibration for this play. */
  silentTouch?: boolean;
}

/** How long the sounds stay open after the last screen of a game has closed. */
const LINGER_MS = 1200;
/** A sound that took longer than this to load is not played any more. */
const LATE_MS = 1500;

interface Deck {
  inUse: () => boolean;
  makeRoom: () => void;
}
const decks = new Map<string, Deck>();
const others = (storeKey: string) => [...decks].filter(([key]) => key !== storeKey).map(([, deck]) => deck);

/** One recording, and what is open of it. */
interface Voice {
  source: number;
  usual: number;
  volume: number;
  sound: Promise<Audio.Sound> | null;
}

/**
 * One set of open sounds for a whole game. Its menu and its board are two
 * screens on top of each other, and Android gives an app only about 40 sound
 * channels, one per open sound: with a set for each screen they ran out, and
 * then nothing in the app could make a sound any more.
 */
const createDeck = <T extends string>(set: GameSounds<T>) => {
  const { sources, storeKey } = set;
  const voices = {} as Record<T, Voice[]>;
  (Object.keys(sources) as T[]).forEach((name) => {
    const usual = set.volume?.[name] ?? 1;
    voices[name] = [sources[name], ...(set.voices?.[name] ?? [])].map((source) => ({ source, usual, volume: usual, sound: null }));
  });
  const all = (Object.values(voices) as Voice[][]).flat();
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

  const close = (voice: Voice) => {
    const { sound } = voice;
    voice.sound = null;
    // Also one that is still loading: it closes as soon as it is there.
    sound?.then((loaded) => loaded.unloadAsync()).catch(() => {});
  };

  const open = (voice: Voice) => {
    if (voice.sound) return voice.sound;
    voice.volume = voice.usual;
    const sound = prepare()
      .catch(() => {})
      .then(() => Audio.Sound.createAsync(voice.source, { shouldPlay: false, volume: voice.usual, isLooping: false }))
      .then((result) => result.sound);
    voice.sound = sound;
    sound.catch(() => {
      if (voice.sound === sound) voice.sound = null;
    });
    return sound;
  };

  /** The one that has been quiet the longest. */
  const nextVoice = (name: T) => {
    const [voice, ...others] = voices[name];
    voices[name] = [...others, voice];
    return voice;
  };

  /** One after the other, so opening a game stays smooth on a small phone. */
  const openAll = async () => {
    for (const voice of all) {
      if (!users || !on) return;
      await open(voice).catch(() => {});
    }
  };

  const start = async (name: T, voice: Voice, { rate, volume = 1 }: PlayOptions) => {
    const sound = await open(voice);
    const status = await sound.getStatusAsync();
    // Android calls a sound that was started again a moment ago "buffering",
    // not "loaded". It is fine; opening it afresh would only make it late.
    if (!status.isLoaded && !(Platform.OS === 'android' && status.isBuffering)) throw new Error('not loaded');
    const wanted = voice.usual * Math.max(0, Math.min(1, volume));
    if (wanted !== voice.volume) {
      voice.volume = wanted;
      await sound.setVolumeAsync(wanted);
    }
    try {
      const pitch = rate ?? (set.loose?.[name] ? 1 + (Math.random() * 2 - 1) * 0.05 : 1);
      await sound.setRateAsync(Math.max(0.5, Math.min(2, pitch)));
    } catch {
      // Pitch is optional polish.
    }
    return sound;
  };

  const playTone = async (name: T, options: PlayOptions = {}) => {
    const asked = Date.now();
    const voice = nextVoice(name);
    for (let attempt = 0; attempt < 2; attempt += 1) {
      try {
        const sound = await start(name, voice, options);
        if (users && on && Date.now() - asked < LATE_MS) await sound.replayAsync();
        return;
      } catch {
        // Open it afresh once; the game goes on without the sound if that fails too.
        close(voice);
      }
    }
  };

  const switchTo = (next: boolean) => {
    if (on === next) return;
    on = next;
    listeners.forEach((listener) => listener());
  };

  const closeAll = () => {
    if (closing) clearTimeout(closing);
    closing = null;
    mode = null;
    all.forEach(close);
  };

  const enter = () => {
    users += 1;
    if (closing) clearTimeout(closing);
    closing = null;
    // Another game that was only just left makes room for this one.
    others(storeKey).forEach((deck) => deck.makeRoom());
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
      if (others(storeKey).some((deck) => deck.inUse())) closeAll();
      else closing = setTimeout(closeAll, LINGER_MS);
    };
  };

  const playSound = (soundType: string, options: PlayOptions = {}) => {
    if (!on) return;
    const name = (sources[soundType as T] ? soundType : set.fallback) as T;
    if (!options.silentTouch) buzz(set, name);
    playTone(name, options);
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

  /** Closes what is only kept open for a moment longer. */
  const makeRoom = () => {
    if (!users && closing) closeAll();
  };

  return { enter, playSound, toggleSounds, subscribe, isOn: () => on, inUse: () => users > 0, makeRoom };
};


/** Plays one game's sounds, with a switch that is remembered between games. */
export const useGameAudio = <T extends string>(set: GameSounds<T>) => {
  let deck = decks.get(set.storeKey) as ReturnType<typeof createDeck> | undefined;
  if (!deck) {
    deck = createDeck(set) as ReturnType<typeof createDeck>;
    decks.set(set.storeKey, deck);
  }
  const { enter, playSound, toggleSounds, subscribe, isOn } = deck;
  useEffect(() => enter(), [enter]);
  const soundsEnabled = useSyncExternalStore(subscribe, isOn, isOn);
  return { soundsEnabled, playSound, toggleSounds };
};
