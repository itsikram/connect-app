import React, { forwardRef, useEffect, useImperativeHandle, useLayoutEffect } from 'react';
import { Platform } from 'react-native';
import {
  AudioQuality,
  RecordingPresets,
  IOSOutputFormat,
  createAudioPlayer,
  requestRecordingPermissionsAsync,
  getRecordingPermissionsAsync,
  setAudioModeAsync as setExpoAudioModeAsync,
} from 'expo-audio';
import AudioModuleNative from 'expo-audio/build/AudioModule';
import { useVideoPlayer, VideoView } from 'expo-video';
import { isExpoGo } from './expoGo';
import { isCallBusy } from './callSession';
import {
  isRecordingLive,
  recordingStarted,
  recordingStopped,
} from './liveRecordings';
import type { NowPlaying } from './mediaCover';

const toLegacyStatus = (status: any) => ({
  ...status,
  isLoaded: Boolean(status?.isLoaded),
  positionMillis: Math.round(Number(status?.currentTime || 0) * 1000),
  durationMillis: Math.round(Number(status?.duration || 0) * 1000),
  isPlaying: Boolean(status?.playing),
  isLooping: Boolean(status?.loop),
  isMuted: Boolean(status?.muted),
  shouldPlay: Boolean(status?.playing),
});

/** What a closed sound answers, as expo-av did. */
const UNLOADED = { isLoaded: false, isPlaying: false, isLooping: false, isMuted: false, shouldPlay: false, positionMillis: 0, durationMillis: 0 } as any;

class LegacySound {
  private player: any;
  private subscription: { remove: () => void } | null = null;
  private onStatus: ((status: any) => void) | null = null;
  private closed = false;

  constructor(source: any = null) {
    this.player = createAudioPlayer(source);
  }

  static async createAsync(source: any, initialStatus: any = {}, onStatusUpdate?: (status: any) => void) {
    const sound = new LegacySound(source);
    sound.setOnPlaybackStatusUpdate(onStatusUpdate || null);
    sound.applyStatus(initialStatus);
    try {
      return { sound, status: await sound.waitUntilLoaded() };
    } catch (error) {
      // Nobody gets to hold it, so nobody else can close it.
      await sound.unloadAsync().catch(() => {});
      throw error;
    }
  }

  async loadAsync(source: any, initialStatus: any = {}) {
    if (this.closed) {
      this.player = createAudioPlayer(source);
      this.closed = false;
      this.setOnPlaybackStatusUpdate(this.onStatus);
    } else this.player.replace(source);
    this.applyStatus(initialStatus);
    return this.getStatusAsync();
  }

  applyStatus(status: any = {}) {
    if (this.closed) return;
    if (typeof status.isLooping === 'boolean') this.player.loop = status.isLooping;
    if (typeof status.isMuted === 'boolean') this.player.muted = status.isMuted;
    if (typeof status.volume === 'number') this.player.volume = status.volume;
    if (typeof status.rate === 'number') this.player.playbackRate = status.rate;
    if (typeof status.shouldPlay === 'boolean') {
      if (status.shouldPlay) this.player.play();
      else this.player.pause();
    }
  }

  async getStatusAsync() {
    return this.closed ? UNLOADED : toLegacyStatus(this.player.currentStatus);
  }

  /** Does something with the player. A closed sound has none: nothing happens. */
  private async use(work: (player: any) => void) {
    if (!this.closed) work(this.player);
    return this.getStatusAsync();
  }

  async waitUntilLoaded(timeoutMs = 15000) {
    const currentStatus = this.player.currentStatus;
    if (currentStatus?.isLoaded) return toLegacyStatus(currentStatus);
    if (currentStatus?.error) throw new Error(currentStatus.error);

    return new Promise((resolve, reject) => {
      let settled = false;
      let timeout: ReturnType<typeof setTimeout>;
      const subscription = this.player.addListener('playbackStatusUpdate', (status: any) => {
        if (settled) return;
        if (status?.isLoaded) {
          settled = true;
          clearTimeout(timeout);
          subscription.remove();
          resolve(toLegacyStatus(status));
        } else if (status?.error) {
          settled = true;
          clearTimeout(timeout);
          subscription.remove();
          reject(new Error(status.error));
        }
      });
      timeout = setTimeout(() => {
        if (settled) return;
        settled = true;
        subscription.remove();
        reject(new Error('Timed out while loading audio'));
      }, timeoutMs);
    });
  }

  async playAsync() { return this.use((player) => player.play()); }
  async pauseAsync() { return this.use((player) => player.pause()); }
  async replayAsync() {
    if (!this.closed) await this.player.seekTo(0);
    return this.playAsync();
  }
  async stopAsync() {
    return this.use((player) => {
      player.pause();
      player.currentTime = 0;
    });
  }
  async setPositionAsync(positionMillis: number) {
    if (!this.closed) await this.player.seekTo(positionMillis / 1000);
    return this.getStatusAsync();
  }
  async setIsLoopingAsync(value: boolean) { return this.use((player) => { player.loop = value; }); }
  async setIsMutedAsync(value: boolean) { return this.use((player) => { player.muted = value; }); }
  async setVolumeAsync(value: number) { return this.use((player) => { player.volume = value; }); }
  async setRateAsync(value: number) { return this.use((player) => { player.playbackRate = value; }); }

  async unloadAsync() {
    if (this.closed) return;
    this.closed = true;
    this.subscription?.remove();
    this.subscription = null;
    const player = this.player;
    player.remove();
    // remove() only takes the player off a list. Until it is released it keeps
    // one of the about 40 sound channels Android gives an app. Not right now:
    // this may be running inside one of the player's own events.
    setTimeout(() => {
      try {
        player.release?.();
      } catch {
        // Gone already.
      }
    }, 0);
  }

  setOnPlaybackStatusUpdate(callback: ((status: any) => void) | null) {
    this.onStatus = callback;
    if (this.closed) return;
    this.subscription?.remove();
    this.subscription = callback
      ? this.player.addListener('playbackStatusUpdate', (status: any) => callback(toLegacyStatus(status)))
      : null;
  }
}

class LegacyRecording {
  private recorder: any;

  constructor(options: any = RecordingPresets.HIGH_QUALITY) {
    this.recorder = new AudioModuleNative.AudioRecorder(options || RecordingPresets.HIGH_QUALITY);
  }

  static async createAsync(options: any = RecordingPresets.HIGH_QUALITY, onStatusUpdate?: (status: any) => void, _progressUpdateInterval?: number) {
    const recording = new LegacyRecording(options);
    recording.setOnRecordingStatusUpdate(onStatusUpdate || null);
    await recording.recorder.prepareToRecordAsync();
    recording.recorder.record();
    recording.markLive();
    return { recording, status: recording.getStatus() };
  }

  // While this records, nothing may switch the audio session to playback
  // (see liveRecordings).
  private markLive() {
    recordingStarted(this, () => Boolean(this.recorder.getStatus()?.isRecording));
  }

  getStatus() {
    const status = this.recorder.getStatus();
    return {
      ...status,
      isLoaded: true,
      isRecording: Boolean(status?.isRecording),
      uri: status?.url || this.recorder.uri,
    };
  }

  async prepareToRecordAsync(options?: any) {
    await this.recorder.prepareToRecordAsync(options);
    return this.getStatus();
  }

  async startAsync() { this.recorder.record(); this.markLive(); return this.getStatus(); }
  async stopAndUnloadAsync() {
    recordingStopped(this);
    await this.recorder.stop();
    return this.getStatus();
  }
  getURI() { return this.recorder.uri; }
  setOnRecordingStatusUpdate(callback: ((status: any) => void) | null) {
    this.recorder.removeAllListeners?.('recordingStatusUpdate');
    if (callback) {
      this.recorder.addListener('recordingStatusUpdate', () => callback(this.getStatus()));
    }
  }
}

export const InterruptionModeIOS = { MixWithOthers: 'mixWithOthers', DoNotMix: 'doNotMix', DuckOthers: 'duckOthers' } as const;
export const InterruptionModeAndroid = { DuckOthers: 'duckOthers', DoNotMix: 'doNotMix', MixWithOthers: 'mixWithOthers' } as const;

export const Audio = {
  Sound: LegacySound,
  Recording: LegacyRecording,
  RecordingOptionsPresets: RecordingPresets,
  requestPermissionsAsync: requestRecordingPermissionsAsync,
  getPermissionsAsync: getRecordingPermissionsAsync,
  // expo-av's enabled flag has no direct equivalent for expo-audio. Calling
  // setIsAudioActiveAsync(true) can fail while iOS is switching sessions;
  // players and recorders activate the session when they are actually used.
  setIsEnabledAsync: async (_enabled: boolean) => undefined,
  setAudioModeAsync: async (mode: any) => {
    const allowsRecording = mode.allowsRecording ?? mode.allowsRecordingIOS;
    // During a call, Agora (running in a WebView) is capturing
    // the microphone. Playback-only modes set by ringtones, voice-message
    // playback, the AI agent or composer transcription used to switch the
    // audio session away from recording mid-call, so the other side heard
    // nothing. Ignore them until the call ends.
    if (isCallBusy() && allowsRecording === false) {
      return;
    }
    // The same for our own recordings: on iPhone a playback-only mode stops
    // every running recorder without telling it. A sound, a spoken message
    // or the AI agent then cut a voice message that went on counting, or
    // left "Listening…" over a dead microphone. Whoever records switches
    // back to playback itself when it stops.
    if (allowsRecording === false && isRecordingLive()) {
      return;
    }
    return setExpoAudioModeAsync({
      allowsRecording,
      playsInSilentMode: mode.playsInSilentMode ?? mode.playsInSilentModeIOS,
      shouldPlayInBackground: mode.shouldPlayInBackground ?? mode.staysActiveInBackground,
      shouldRouteThroughEarpiece: mode.shouldRouteThroughEarpiece ?? mode.playThroughEarpieceAndroid,
      interruptionMode: mode.interruptionMode || mode.interruptionModeAndroid || mode.interruptionModeIOS,
    });
  },
  IOSAudioQuality: AudioQuality,
  AndroidOutputFormat: { MPEG4: 'mpeg4', AAC_ADTS: 'aac_adts' },
  AndroidAudioEncoder: { AAC: 'aac' },
  IOSOutputFormat: { MPEG4AAC: 'aac ', LINEARPCM: 'lpcm' },
};

// Only one audible video may play at a time. Screens stay mounted underneath
// the stack (e.g. a profile video tile under SingleWatch, or the feed under a
// pop-out), so the same clip could play twice with a slight offset and sound
// echoey. Whenever an unmuted player starts, pause every other unmuted one.
const activeVideoPlayers = new Set<any>();
// Players that may not play at all right now (see `holdPaused`). One of them
// starting is stopped at once, and must not silence the video in front first.
const heldVideoPlayers = new WeakSet<any>();

const pauseOtherAudibleVideos = (current: any) => {
  activeVideoPlayers.forEach((other) => {
    if (other === current) return;
    try {
      if (other.playing && !other.muted) other.pause();
    } catch (_) {
      // Player was already released natively.
      activeVideoPlayers.delete(other);
    }
  });
};

// The Personal AI speaks: music and videos in Connect are quiet meanwhile.
const QUIET = 0.15;
const quietened = new Map<any, { before: number; quiet: number }>();
export const quietenVideos = () => {
  if (quietened.size) return;
  activeVideoPlayers.forEach((player) => {
    try {
      if (!player.playing || player.muted) return;
      const before = player.volume;
      player.volume = before * QUIET;
      quietened.set(player, { before, quiet: player.volume });
    } catch (_) {
      activeVideoPlayers.delete(player);
    }
  });
};
export const restoreVideos = () => {
  quietened.forEach(({ before, quiet }, player) => {
    try {
      // Changed by somebody meanwhile: that is what they want now.
      if (Math.abs(player.volume - quiet) < 0.01) player.volume = before;
    } catch (_) {
      // Released natively.
    }
  });
  quietened.clear();
};

/** Keeps `player` to that rule, for as long as the component is shown. */
export const useOneAudibleVideo = (player: any) => {
  useEffect(() => {
    activeVideoPlayers.add(player);
    // Also covers playback started from native controls or fullscreen, and a
    // playing player being unmuted.
    const onAudible = () => {
      if (heldVideoPlayers.has(player)) return;
      if (player.playing && !player.muted) pauseOtherAudibleVideos(player);
    };
    const playingSubscription = player.addListener('playingChange', onAudible);
    const mutedSubscription = player.addListener('mutedChange', onAudible);
    return () => {
      playingSubscription.remove();
      mutedSubscription.remove();
      activeVideoPlayers.delete(player);
    };
  }, [player]);
};

// iPhone: the lock screen and Control Centre show one player, and their play
// button starts that one. Every player that had asked for them was a candidate,
// also the paused ones kept ready next to the one playing (the next video in
// the Videos list, a tile on a profile under the open video), and the phone
// only moved to another player when it saw that one start. A player that began
// before it was known there was missed, so the wrong video was shown and
// started. So one player at a time asks for them: the one playing with sound.
let lockScreenPlayer: any = null;

const giveLockScreenTo = (player: any) => {
  if (lockScreenPlayer === player) return;
  const previous = lockScreenPlayer;
  lockScreenPlayer = player;
  if (previous) {
    try {
      previous.showNowPlayingNotification = false;
    } catch (_) {
      // Released natively: the phone has dropped it already.
    }
  }
  try {
    player.showNowPlayingNotification = true;
  } catch (_) {
    lockScreenPlayer = null;
  }
};

const takeLockScreenFrom = (player: any) => {
  if (lockScreenPlayer !== player) return;
  lockScreenPlayer = null;
  try {
    player.showNowPlayingNotification = false;
  } catch (_) {
    // Released natively.
  }
};

const ownsLockScreenOneAtATime = () => Platform.OS === 'ios';

export const ResizeMode = { CONTAIN: 'contain', COVER: 'cover', STRETCH: 'fill' } as const;
export const supportsNativeVideoBackgroundPlayback = true;

const withNowPlaying = (source: any, nowPlaying?: NowPlaying) => {
  if (!source || !nowPlaying) return source;
  if (typeof source === 'number') return { assetId: source, metadata: nowPlaying };
  return { ...(typeof source === 'string' ? { uri: source } : source), metadata: nowPlaying };
};

export const Video = forwardRef<any, any>(function LegacyVideo(props, ref) {
  const {
    source,
    resizeMode,
    useNativeControls,
    isMuted,
    isLooping,
    shouldPlay,
    progressUpdateIntervalMillis = 500,
    staysActiveInBackground = true,
    showNowPlayingNotification = true,
    keepScreenOn = true,
    // The track playing. When only its source changes (sound only, or with the
    // picture), it carries on from the same spot instead of the start.
    trackKey,
    // Title and picture for the notification bar (see useNowPlaying).
    nowPlaying,
    // Playback speed; the pitch stays the same.
    rate,
    // This video is not the one in front (its page was left, or it is the next
    // one in a list, kept ready): nothing may start it, and it has no place on
    // the lock screen or in the notification centre.
    holdPaused = false,
    // Seconds to load ahead of the picture; without it the player decides.
    forwardBufferSeconds,
    // Changes when the same source has to be loaded once more, after it
    // failed: it goes on from the spot it had reached.
    reloadKey,
    // Seconds into the track at which a player that is new on the screen
    // starts (the same track moving to fullscreen, or back).
    startAt,
    onPlaybackStatusUpdate,
    ...viewProps
  } = props;
  const sourceKey = JSON.stringify(source ?? null);
  // Title and picture are part of what is loaded, and changing them would load
  // it again: they stay as they were when the track (or its source) started.
  const loadedSource = React.useMemo(
    () => withNowPlaying(source, nowPlaying),
    [sourceKey, trackKey],
  );
  const player = useVideoPlayer(loadedSource, (created: any) => {
    created.loop = Boolean(isLooping);
    created.muted = Boolean(isMuted);
    if (forwardBufferSeconds) {
      created.bufferOptions = { preferredForwardBufferDuration: forwardBufferSeconds };
    }
    // Asked for before it loads, where the player keeps that (Android): it
    // then never plays the first moment of the track. It is checked again once
    // the track has loaded.
    if (Number(startAt) > 0) {
      try {
        created.currentTime = Number(startAt);
      } catch (_) {
        // Not before it has loaded, then.
      }
    }
    if (shouldPlay) created.play();
  });
  const bufferRef = React.useRef(forwardBufferSeconds);
  useEffect(() => {
    if (bufferRef.current === forwardBufferSeconds) return;
    bufferRef.current = forwardBufferSeconds;
    player.bufferOptions = forwardBufferSeconds
      ? { preferredForwardBufferDuration: forwardBufferSeconds }
      : {};
  }, [player, forwardBufferSeconds]);
  const videoViewRef = React.useRef<any>(null);
  const shouldPlayRef = React.useRef(false);
  shouldPlayRef.current = Boolean(shouldPlay);
  const loadedRef = React.useRef({ sourceKey, trackKey });
  const lastPositionRef = React.useRef(0);
  // Spot to go back to once the new source has loaded.
  const resumeAtRef = React.useRef<number | null>(null);
  // Spot just asked for: the player may still answer with the old one.
  const seekingRef = React.useRef<{ to: number; until: number } | null>(null);
  // Next track loading in this same player: until it has, the player still
  // answers for the last one (at its end, not playing), which must not be
  // reported as the new track having finished.
  const nextTrackRef = React.useRef(false);
  // Next track is the same file: it starts again from the beginning.
  const [restartCount, setRestartCount] = React.useState(0);
  // Where a player new on the screen starts, until it has gone there.
  const startAtRef = React.useRef<number | null>(Number(startAt) > 0 ? Number(startAt) : null);
  // Another source was asked for and the player has not taken it yet: what it
  // answers until then (an error, above all) is still about the last one.
  const awaitingSourceRef = React.useRef(0);
  // An error is told once for each source that is loaded.
  const errorToldRef = React.useRef(false);
  const statusUpdateRef = React.useRef<any>(onPlaybackStatusUpdate);
  statusUpdateRef.current = onPlaybackStatusUpdate;

  // A layout effect runs before expo-video replaces the source (in an effect).
  useLayoutEffect(() => {
    const previous = loadedRef.current;
    loadedRef.current = { sourceKey, trackKey };
    if (previous.sourceKey !== sourceKey) {
      awaitingSourceRef.current = Date.now();
      errorToldRef.current = false;
      startAtRef.current = null;
    }
    if (!trackKey || previous.trackKey !== trackKey) {
      resumeAtRef.current = null;
      seekingRef.current = null;
      lastPositionRef.current = 0;
      if (previous.trackKey && trackKey) {
        // One player plays track after track: replacing it would stop the
        // background playback service between tracks (see the screens).
        if (previous.sourceKey !== sourceKey) nextTrackRef.current = true;
        else setRestartCount((count) => count + 1);
      }
      return;
    }
    // Already waiting: the source changed again (or failed), the spot stands.
    if (previous.sourceKey === sourceKey || resumeAtRef.current !== null) return;
    const position = Number(player.currentTime) || lastPositionRef.current;
    if (position > 0) resumeAtRef.current = position;
  }, [player, sourceKey, trackKey]);

  useEffect(() => {
    if (!restartCount) return;
    player.currentTime = 0;
    if (shouldPlayRef.current) player.play();
  }, [player, restartCount]);

  // A new player (the old one could not take a source) starts with nothing
  // asked of it.
  useEffect(() => {
    awaitingSourceRef.current = 0;
  }, [player]);

  const loadedSourceRef = React.useRef(loadedSource);
  loadedSourceRef.current = loadedSource;
  // Not given is the same as never asked.
  const reloadCount = Number(reloadKey) || 0;
  const reloadKeyRef = React.useRef(reloadCount);
  useEffect(() => {
    if (reloadKeyRef.current === reloadCount) return;
    reloadKeyRef.current = reloadCount;
    if (!loadedSourceRef.current) return;
    // A track that never got to load starts at its beginning; one that broke
    // off half-way goes on from there.
    if (!nextTrackRef.current && resumeAtRef.current === null) {
      const position = startAtRef.current ?? lastPositionRef.current;
      if (position > 0) resumeAtRef.current = position;
      else nextTrackRef.current = true;
    }
    startAtRef.current = null;
    awaitingSourceRef.current = Date.now();
    errorToldRef.current = false;
    Promise.resolve()
      .then(() => player.replaceAsync(loadedSourceRef.current))
      .catch(() => {
        awaitingSourceRef.current = 0;
        if (errorToldRef.current) return;
        errorToldRef.current = true;
        statusUpdateRef.current?.({ isLoaded: false, hasError: true });
      });
  }, [player, reloadCount]);

  const mayOwnLockScreen =
    ownsLockScreenOneAtATime() && Boolean(showNowPlayingNotification) && !holdPaused && !isExpoGo();

  useEffect(() => {
    player.loop = Boolean(isLooping);
    player.muted = Boolean(isMuted);
    if (shouldPlay) {
      if (!player.muted) {
        pauseOtherAudibleVideos(player);
        // Before it starts, so the lock screen never shows the last video.
        if (mayOwnLockScreen) giveLockScreenTo(player);
      }
      player.play();
    } else {
      player.pause();
    }
  }, [
    player,
    isLooping,
    isMuted,
    shouldPlay,
    mayOwnLockScreen,
  ]);

  useOneAudibleVideo(player);

  // Pausing a video when its page is left was not enough: it stayed in the
  // notification centre, and the play button there (or anything else outside
  // this screen) could start it again, with the page that pauses it not
  // looking. While it is held, a start from anywhere is answered with a pause.
  useEffect(() => {
    if (!holdPaused) return undefined;
    const stop = (event?: { isPlaying?: boolean }) => {
      try {
        if (event?.isPlaying ?? player.playing) player.pause();
      } catch (_) {
        // Released natively.
      }
    };
    heldVideoPlayers.add(player);
    const subscription = player.addListener('playingChange', stop);
    stop();
    return () => {
      subscription.remove();
      heldVideoPlayers.delete(player);
    };
  }, [player, holdPaused]);

  useEffect(() => {
    // Expo Go cannot apply this app's expo-video config plugin, so its shared
    // client does not include the playback service binder.
    if (isExpoGo()) return undefined;

    if (ownsLockScreenOneAtATime()) {
      try {
        player.staysActiveInBackground = staysActiveInBackground;
      } catch (_) {
        // Released natively.
      }
      if (!mayOwnLockScreen) {
        takeLockScreenFrom(player);
        return undefined;
      }
      // Also covers playback started from the native controls or the lock
      // screen, and a playing player being unmuted.
      const claim = () => {
        try {
          if (player.playing && !player.muted) giveLockScreenTo(player);
        } catch (_) {
          // Released natively.
        }
      };
      const playingSubscription = player.addListener('playingChange', claim);
      const mutedSubscription = player.addListener('mutedChange', claim);
      claim();
      return () => {
        playingSubscription.remove();
        mutedSubscription.remove();
      };
    }

    // Configure the playback service after the native player is attached to the
    // React context; configuring it during player construction can bind too early.
    const timer = setTimeout(() => {
      player.staysActiveInBackground = staysActiveInBackground;
      player.showNowPlayingNotification = showNowPlayingNotification;
    }, 250);
    return () => clearTimeout(timer);
  }, [player, staysActiveInBackground, showNowPlayingNotification, mayOwnLockScreen]);

  // Gone from the screen: the lock screen is free for the next one that plays.
  useEffect(() => () => takeLockScreenFrom(player), [player]);

  useEffect(() => {
    player.keepScreenOnWhilePlaying = keepScreenOn;
  }, [player, keepScreenOn]);

  const playbackRate = Number(rate) > 0 ? Number(rate) : 1;
  useEffect(() => {
    try {
      player.preservesPitch = true;
      // On iPhone a speed is also "play": giving one to a paused player starts
      // it. Every video got its speed as it was loaded, so the next video in
      // the Videos list, kept ready and paused, began to play by itself and
      // stopped the one on the screen. A paused player gets its speed when it
      // is played, and no player is sent the speed it already has.
      if (Platform.OS === 'ios' && !shouldPlay && !player.playing) return;
      if (Math.abs((Number(player.playbackRate) || 1) - playbackRate) > 0.001) {
        player.playbackRate = playbackRate;
      }
    } catch (_) {
      // Released natively.
    }
    // A new track keeps the chosen speed.
  }, [player, playbackRate, sourceKey, shouldPlay]);

  useEffect(() => {
    player.timeUpdateEventInterval = Math.max(0.1, progressUpdateIntervalMillis / 1000);
  }, [player, progressUpdateIntervalMillis]);

  useEffect(() => {
    if (!onPlaybackStatusUpdate) return undefined;
    // How long an error is taken for the last source's, when the player never
    // says that it took the new one.
    const STALE_ERROR_MS = 4000;
    const goToStart = () => {
      const to = startAtRef.current;
      if (to === null) return;
      startAtRef.current = null;
      seekingRef.current = { to, until: Date.now() + 3000 };
      lastPositionRef.current = to;
      if (Math.abs((Number(player.currentTime) || 0) - to) > 1) player.currentTime = to;
      if (shouldPlayRef.current) player.play();
    };
    const emitStatus = (timeUpdate?: { currentTime?: number }, didJustFinish = false) => {
      if (player.status === 'error') {
        const asked = awaitingSourceRef.current;
        if (asked && Date.now() - asked < STALE_ERROR_MS) return;
        if (errorToldRef.current) return;
        errorToldRef.current = true;
        onPlaybackStatusUpdate({ isLoaded: false, hasError: true });
        return;
      }
      if (resumeAtRef.current !== null || nextTrackRef.current) return;
      if (startAtRef.current !== null) {
        // Its own source, loaded: nothing older can answer for it.
        if (player.status !== 'readyToPlay') return;
        goToStart();
      }
      const duration = Number(player.duration) || 0;
      let position = Number(timeUpdate?.currentTime ?? player.currentTime) || 0;
      const seeking = seekingRef.current;
      if (seeking) {
        if (Math.abs(position - seeking.to) > 2 && Date.now() < seeking.until) position = seeking.to;
        else seekingRef.current = null;
      }
      lastPositionRef.current = position;
      onPlaybackStatusUpdate({
        isLoaded: player.status === 'readyToPlay' || duration > 0,
        isPlaying: player.playing,
        // Waiting for data, not paused: on iPhone the player reports
        // "not playing" for both.
        isBuffering: player.status === 'loading',
        positionMillis: position * 1000,
        durationMillis: duration * 1000,
        isLooping: player.loop,
        isMuted: player.muted,
        didJustFinish: didJustFinish || (duration > 0 && position >= duration - 0.1 && !player.playing),
        hasError: false,
      });
    };
    // The player has the source that was asked for: from here on it answers
    // for that one. A load that starts says the same.
    const taken = () => {
      awaitingSourceRef.current = 0;
    };
    const sourceSubscription = player.addListener('sourceChange', taken);
    const statusSubscription = player.addListener('statusChange', (payload: any) => {
      if (payload?.status === 'loading') taken();
      emitStatus();
    });
    const timeSubscription = player.addListener('timeUpdate', (payload: any) => emitStatus(payload));
    const endSubscription = player.addListener('playToEnd', () => emitStatus(undefined, true));
    // A pause from outside the app (lock screen, headphones, a phone call)
    // sends no time update: report it at once.
    const playingSubscription = player.addListener('playingChange', () => emitStatus());
    const loadSubscription = player.addListener('sourceLoad', () => {
      taken();
      if (startAtRef.current !== null) {
        goToStart();
        emitStatus();
        return;
      }
      if (nextTrackRef.current) {
        nextTrackRef.current = false;
        if (shouldPlayRef.current) player.play();
        emitStatus();
        return;
      }
      const to = resumeAtRef.current;
      if (to === null) return;
      resumeAtRef.current = null;
      seekingRef.current = { to, until: Date.now() + 3000 };
      player.currentTime = to;
      if (shouldPlayRef.current) player.play();
      emitStatus();
    });
    emitStatus();
    return () => {
      loadSubscription.remove();
      sourceSubscription.remove();
      playingSubscription.remove();
      statusSubscription.remove();
      timeSubscription.remove();
      endSubscription.remove();
    };
  }, [player, onPlaybackStatusUpdate]);

  useImperativeHandle(ref, () => ({
    playAsync: async () => { player.play(); },
    pauseAsync: async () => { player.pause(); },
    setPositionAsync: async (milliseconds: number) => {
      const to = Math.max(0, milliseconds / 1000);
      if (resumeAtRef.current !== null) {
        resumeAtRef.current = to;
        return;
      }
      if (startAtRef.current !== null) {
        startAtRef.current = to;
        return;
      }
      // Until the player has moved there, late reports still carry the old
      // spot: report the new one so the seek bar does not jump back.
      seekingRef.current = { to, until: Date.now() + 1500 };
      lastPositionRef.current = to;
      player.currentTime = to;
    },
    getStatusAsync: async () => ({ isLoaded: player.status === 'readyToPlay', isPlaying: player.playing, positionMillis: player.currentTime * 1000, durationMillis: player.duration * 1000 }),
    enterFullscreen: async () => { await videoViewRef.current?.enterFullscreen?.(); },
    exitFullscreen: async () => { await videoViewRef.current?.exitFullscreen?.(); },
  }), [player]);

  return <VideoView ref={videoViewRef} {...viewProps} player={player} fullscreenOptions={{ enable: true, orientation: 'landscape' }} nativeControls={Boolean(useNativeControls)} contentFit={resizeMode || 'contain'} />;
});

export type AVPlaybackStatus = any;
export { getRecordingPermissionsAsync, requestRecordingPermissionsAsync };

export namespace Audio {
  export type Sound = LegacySound;
  export type Recording = LegacyRecording;
  export type RecordingOptions = any;
  export type AVPlaybackStatus = any;
  export type AVPlaybackStatusToSet = any;
}
