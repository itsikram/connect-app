import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  View,
  Text,
  Pressable,
  StyleSheet,
  PanResponder,
  useWindowDimensions,
  Platform,
  AppState,
  AppStateStatus,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Icon from 'react-native-vector-icons/MaterialIcons';
import Slider from '@react-native-community/slider';
import { LinearGradient } from 'expo-linear-gradient';
import {
  Audio,
  Video as ExpoVideo,
  ResizeMode,
  AVPlaybackStatus,
  supportsNativeVideoBackgroundPlayback,
} from '../../lib/avCompat';
import { useWatchPipOptional } from '../../contexts/WatchPipContext';
import type { PipState } from '../../contexts/WatchPipContext';
import { clampPlayCount } from '../../utils/videoPlayerLibrary';
import { getPipPlaylistIndex } from '../../utils/watchPipHelpers';
import { navigate } from '../../lib/navigationService';
import { useWatchTokens } from '../../theme/watchTokens';
import {
  configurePipAudioMode,
  createPipBackgroundSound,
  unloadPipBackgroundSound,
  isAppBackgrounded,
} from '../../lib/pipBackgroundPlayback';
import { usePlayableUri, useTrackPreload } from '../../lib/playerPreload';
import { isStreamEntry } from '../../lib/ytStream';
import { setPlayerMode, usePlayerMode } from '../../lib/playerMode';
import { setRepeatPlaylist, useRepeatPlaylist } from '../../lib/playerRepeat';
import { PlayerArtwork } from '../PlayerModeViews';
import { Thumbnail } from '../Thumbnail';
import { useNowPlaying } from '../../lib/mediaCover';
import { musicWidgetMoved, useMusicWidgetPlayer } from '../../lib/musicWidget';
import { useRealSafeAreaInsets } from '../SystemBarsModal';
import { tabBarInset } from '../tabBarLayout';

const EDGE_PAD = 8;
const CLOSE_LONG_PRESS_MS = 500;
const noopClosePip = () => {};
const noopUpdatePip = (_updates: Partial<PipState>) => {};

const colorFromSeed = (seed: string, offset: number) => {
  let hash = offset;
  for (let index = 0; index < seed.length; index += 1) {
    hash = (hash * 31 + seed.charCodeAt(index)) | 0;
  }
  const hue = Math.abs(hash) % 360;
  return `hsl(${hue}, 58%, 24%)`;
};

const getGradientColors = (seed: string, progress = 0) => {
  const phase = Math.floor(progress * 24);
  return [
    colorFromSeed(seed, 17 + phase),
    colorFromSeed(seed, 43 + phase),
    colorFromSeed(seed, 89 + phase),
  ] as [string, string, string];
};

type Dock = 'left' | 'right' | 'top' | 'bottom';

const clampPos = (
  x: number,
  y: number,
  width: number,
  height: number,
  winW: number,
  winH: number,
) => {
  const maxX = Math.max(EDGE_PAD, winW - width - EDGE_PAD);
  const maxY = Math.max(EDGE_PAD, winH - height - EDGE_PAD);
  return {
    x: Math.min(maxX, Math.max(EDGE_PAD, x)),
    y: Math.min(maxY, Math.max(EDGE_PAD, y)),
  };
};

const nearestDock = (
  x: number,
  y: number,
  width: number,
  height: number,
  winW: number,
  winH: number,
): Dock => {
  const cx = x + width / 2;
  const cy = y + height / 2;
  const distances: Record<Dock, number> = {
    left: cx,
    right: winW - cx,
    top: cy,
    bottom: winH - cy,
  };
  return (Object.keys(distances) as Dock[]).reduce((best, side) =>
    distances[side] < distances[best] ? side : best,
  );
};

const snapToDock = (
  dock: Dock,
  width: number,
  height: number,
  currentY: number,
  currentX: number,
  winW: number,
  winH: number,
) => {
  const maxX = Math.max(EDGE_PAD, winW - width - EDGE_PAD);
  const maxY = Math.max(EDGE_PAD, winH - height - EDGE_PAD);
  const x = Math.min(maxX, Math.max(EDGE_PAD, currentX));
  const y = Math.min(maxY, Math.max(EDGE_PAD, currentY));
  if (dock === 'left') return { x: EDGE_PAD, y };
  if (dock === 'right') return { x: maxX, y };
  if (dock === 'top') return { x, y: EDGE_PAD };
  return { x, y: maxY };
};

const WatchPipPlayer = () => {
  const t = useWatchTokens();
  const pipContext = useWatchPipOptional();
  const pip = pipContext?.pip ?? null;
  const closePip = pipContext?.closePip ?? noopClosePip;
  const updatePip = pipContext?.updatePip ?? noopUpdatePip;
  const insets = useSafeAreaInsets();
  const { width: winW, height: windowHeight } = useWindowDimensions();
  // On Android the app shell keeps the navigation bar clear (App.tsx), so the
  // area this player can sit in is that much shorter than the window.
  const realInsets = useRealSafeAreaInsets();
  const navBarSpace = Platform.OS === 'android' ? realInsets.bottom : 0;
  const winH = windowHeight - navBarSpace;
  const videoRef = useRef<any | null>(null);
  const [paused, setPaused] = useState(false);
  const [minimized, setMinimized] = useState(false);
  const [dock, setDock] = useState<Dock>('right');
  const [pos, setPos] = useState<{ x: number; y: number } | null>(null);
  const [mediaReady, setMediaReady] = useState(false);
  const [videoPosition, setVideoPosition] = useState(0);
  const [videoDuration, setVideoDuration] = useState(0);
  const [gradientColors, setGradientColors] = useState<[string, string, string]>(() =>
    getGradientColors('watch-pip'),
  );
  const dragOrigin = useRef({ x: 0, y: 0, moved: false });
  const sizeRef = useRef({ width: 280, height: 220 });
  const posRef = useRef<{ x: number; y: number } | null>(null);
  const currentTimeRef = useRef(0);
  const pipRef = useRef(pip);
  const lastReportedTimeRef = useRef<number | null>(null);
  const lastGradientRef = useRef<[string, string, string] | null>(null);
  const resumeAppliedRef = useRef('');
  const endedKeyRef = useRef('');
  const handleEndedRef = useRef<() => void>(() => {});
  const bgSoundRef = useRef<Audio.Sound | null>(null);
  const bgActiveRef = useRef(false);
  const handingOffRef = useRef(false);
  const [bgActive, setBgActive] = useState(false);
  const wantPlayingRef = useRef(false);
  // A song that could not be played is loaded once more by itself, then the
  // next one plays. The ones that failed are passed over until one plays.
  const [reloadKey, setReloadKey] = useState(0);
  const reloadTriedRef = useRef({ key: '', position: 0 });
  const failedUrlsRef = useRef(new Set<string>());
  const trackFailedRef = useRef<() => void>(() => {});

  const playlist = Array.isArray(pip?.playlist) ? pip.playlist : [];
  const isLibrary = pip?.source === 'library';
  // Watches are always video; only the Media Player has an audio mode.
  const audioMode = usePlayerMode() === 'audio' && isLibrary;
  // The Media Player's playlist follows the remembered "Repeat playlist"
  // setting; a single Watch only repeats when asked to.
  const repeatPlaylist = useRepeatPlaylist();
  const looping = isLibrary ? repeatPlaylist : !!pip?.looping;
  const pipTrackKey = pip
    ? `${pip.source}:${pip.watchId || pip.libraryVideoId}:${pip.videoUrl}`
    : '';
  pipRef.current = pip;

  // Same as the Media Player screen, which hands its list over to the pop-out.
  useTrackPreload({
    owner: 'pop-out',
    playlist,
    index: Math.max(0, getPipPlaylistIndex(playlist, pip)),
    looping,
    enabled: isLibrary,
    playing: pip?.playing !== false && mediaReady,
    audioOnly: audioMode,
  });
  const { uri: playableUri, onPlaybackError, unavailable } = usePlayableUri(
    pip?.videoUrl,
    pipTrackKey,
    audioMode,
  );
  const playableUriRef = useRef<string | undefined>(undefined);
  playableUriRef.current = playableUri;

  useEffect(() => {
    configurePipAudioMode().catch(() => {});
  }, []);

  useEffect(() => {
    setMediaReady(false);
    setVideoPosition(0);
    setVideoDuration(0);
    resumeAppliedRef.current = '';
    endedKeyRef.current = '';
    lastReportedTimeRef.current = null;
    lastGradientRef.current = null;
    setPaused(pip?.playing === false);
    setGradientColors(getGradientColors(pip?.thumbnail || pipTrackKey || 'watch-pip'));
  }, [pipTrackKey]);

  useEffect(() => {
    const nextPlaying = pip?.playing !== false;
    wantPlayingRef.current = nextPlaying;
    setPaused(!nextPlaying);
  }, [pipTrackKey, pip?.playing]);

  const expandedWidth = Math.min(winW - 24, isLibrary ? 420 : 240);
  const videoHeight = isLibrary
    ? Math.min(expandedWidth * (9 / 16), winH * 0.4)
    : Math.min(expandedWidth * (16 / 9), winH * 0.46, 360);
  const miniVertical = dock === 'left' || dock === 'right';
  const playerWidth = minimized ? (miniVertical ? 64 : Math.min(winW - 24, 280)) : expandedWidth;
  const playerHeight = minimized ? (miniVertical ? 220 : 56) : videoHeight + 132;

  useEffect(() => {
    sizeRef.current = { width: playerWidth, height: playerHeight };
  }, [playerWidth, playerHeight]);

  useEffect(() => {
    if (!pipTrackKey) {
      setPos(null);
      setMinimized(false);
      return;
    }
    setPos((prev) => {
      const next = clampPos(
        prev?.x ?? winW - playerWidth - 12,
        // Starts just above the floating tab bar, not on top of it.
        prev?.y ?? winH - playerHeight - tabBarInset(insets.bottom) - 8,
        playerWidth,
        playerHeight,
        winW,
        winH,
      );
      if (prev?.x === next.x && prev?.y === next.y) return prev;
      return next;
    });
  }, [pipTrackKey, playerWidth, playerHeight, winW, winH, insets.bottom]);

  useEffect(() => {
    posRef.current = pos;
  }, [pos]);

  const stopBackgroundSound = useCallback(async () => {
    const sound = bgSoundRef.current;
    bgSoundRef.current = null;
    bgActiveRef.current = false;
    setBgActive(false);
    return unloadPipBackgroundSound(sound);
  }, []);

  const startBackgroundSound = useCallback(async () => {
    // A YouTube page is no sound file: its stream is what plays.
    const uri = isStreamEntry(pip?.videoUrl) ? playableUriRef.current : pip?.videoUrl;
    if (!uri || handingOffRef.current) return;
    handingOffRef.current = true;
    try {
      let positionMillis = Math.max(0, currentTimeRef.current * 1000);
      const video = videoRef.current;
      if (video) {
        try {
          const status = await video.getStatusAsync();
          if (status.isLoaded) {
            positionMillis = status.positionMillis || positionMillis;
            currentTimeRef.current = positionMillis / 1000;
          }
          await video.pauseAsync();
          await video.setIsMutedAsync(true);
        } catch (_) {}
      }
      if (bgSoundRef.current) {
        await unloadPipBackgroundSound(bgSoundRef.current);
        bgSoundRef.current = null;
      }
      const sound = await createPipBackgroundSound({
        uri,
        positionMillis,
        title: pip?.title,
        onEnded: () => {
          handleEndedRef.current?.();
        },
      });
      bgSoundRef.current = sound;
      bgActiveRef.current = true;
      setBgActive(true);
    } catch (err) {
      console.warn('PiP background handoff failed', err);
      bgActiveRef.current = false;
      setBgActive(false);
      try {
        await videoRef.current?.setIsMutedAsync(false);
        if (wantPlayingRef.current) await videoRef.current?.playAsync();
      } catch (_) {}
    } finally {
      handingOffRef.current = false;
    }
  }, [pip?.videoUrl, pip?.title]);

  const playCurrent = useCallback(async () => {
    wantPlayingRef.current = true;
    setPaused(false);
    updatePip({ playing: true });
    if (bgActiveRef.current && bgSoundRef.current) {
      try {
        await bgSoundRef.current.playAsync();
      } catch (_) {}
      return;
    }
    const video = videoRef.current;
    if (!video) return;
    try {
      await video.setIsMutedAsync(false);
      await video.playAsync();
    } catch (_) {
      setPaused(true);
    }
  }, [updatePip]);

  const pauseCurrent = useCallback(async () => {
    wantPlayingRef.current = false;
    setPaused(true);
    updatePip({ playing: false });
    if (bgActiveRef.current && bgSoundRef.current) {
      try {
        await bgSoundRef.current.pauseAsync();
      } catch (_) {}
      return;
    }
    try {
      await videoRef.current?.pauseAsync();
    } catch (_) {}
  }, [updatePip]);

  const persistNow = useCallback(() => {
    const time = currentTimeRef.current;
    updatePip({
      currentTime: time,
      playing: !paused,
    });
    return time;
  }, [paused, updatePip]);

  const goToPlaylistItem = useCallback(
    (next: any) => {
      const current = pipRef.current;
      if (!current || !next?.url) return;
      const nextWatchId = next.watchId || (current.source === 'watch' ? next.id : null);
      updatePip({
        watchId: nextWatchId || current.watchId || null,
        // The Media Player knows its songs by their place in Up next (`id`):
        // with that, its screen and its buttons follow the pop-out.
        libraryVideoId:
          current.source === 'library' ? next.id || next.videoId : next.videoId || next.id,
        videoId: next.videoId || next.id,
        videoUrl: next.url,
        title: next.title,
        thumbnail: next.thumbnail || '',
        currentTime: 0,
        playing: true,
        playPass: 1,
        source: nextWatchId ? 'watch' : current.source || 'library',
      });
    },
    [updatePip],
  );

  const switchPlaylistByOffset = useCallback(
    (offset: number) => {
      if (playlist.length <= 1 || !pip) return;
      const idx = Math.max(0, getPipPlaylistIndex(playlist, pip));
      let next = null as (typeof playlist)[number] | null;
      for (let step = 1; step <= playlist.length; step += 1) {
        const candidate =
          playlist[(idx + offset * step + playlist.length * step) % playlist.length];
        if (candidate?.url && candidate.url !== pip.videoUrl) {
          next = candidate;
          break;
        }
        if (candidate?.url) next = candidate;
      }
      if (!next?.url) return;
      goToPlaylistItem(next);
    },
    [playlist, pip, goToPlaylistItem],
  );

  const replayCurrent = useCallback(async () => {
    wantPlayingRef.current = true;
    currentTimeRef.current = 0;
    setPaused(false);
    updatePip({ playing: true, currentTime: 0 });
    try {
      if (bgActiveRef.current && bgSoundRef.current) {
        await bgSoundRef.current.setPositionAsync(0);
        await bgSoundRef.current.playAsync();
        return;
      }
      await videoRef.current?.setPositionAsync(0);
      await videoRef.current?.setIsMutedAsync(false);
      await videoRef.current?.playAsync();
    } catch (_) {}
  }, [updatePip]);

  const handlePrev = useCallback(() => {
    if (currentTimeRef.current > 3 || playlist.length <= 1) {
      replayCurrent();
      return;
    }
    switchPlaylistByOffset(-1);
  }, [playlist.length, replayCurrent, switchPlaylistByOffset]);

  const handleNext = useCallback(() => {
    if (playlist.length <= 1) {
      replayCurrent();
      return;
    }
    switchPlaylistByOffset(1);
  }, [playlist.length, replayCurrent, switchPlaylistByOffset]);

  const handleEnded = useCallback(() => {
    if (!pip) return;
    const idx = getPipPlaylistIndex(playlist, pip);
    const item = (idx >= 0 ? playlist[idx] : null) || ({} as any);
    const times = clampPlayCount(item.playCount || 1);
    const pass = Math.max(1, Number(pip.playPass) || 1);

    if (pass < times) {
      updatePip({ playPass: pass + 1, currentTime: 0, playing: true });
      replayCurrent();
      return;
    }

    if (playlist.length <= 1) {
      if (looping) {
        updatePip({ playPass: 1, currentTime: 0, playing: true });
        replayCurrent();
      } else {
        pauseCurrent();
      }
      return;
    }

    const atLast = idx >= playlist.length - 1;
    if (atLast && !looping) {
      pauseCurrent();
      return;
    }
    switchPlaylistByOffset(1);
  }, [pip, playlist, looping, updatePip, replayCurrent, pauseCurrent, switchPlaylistByOffset]);

  handleEndedRef.current = handleEnded;

  useEffect(() => {
    if (pipTrackKey) return undefined;
    stopBackgroundSound();
    return undefined;
  }, [pipTrackKey, stopBackgroundSound]);

  useEffect(() => {
    const sub = AppState.addEventListener('change', async (next: AppStateStatus) => {
      if (supportsNativeVideoBackgroundPlayback) return;
      if (!pip?.videoUrl) return;
      if (isAppBackgrounded(next) && wantPlayingRef.current) {
        await startBackgroundSound();
        return;
      }
      if (next === 'active' && bgActiveRef.current) {
        const positionMillis = await stopBackgroundSound();
        currentTimeRef.current = positionMillis / 1000;
        const video = videoRef.current;
        if (!video) return;
        try {
          if (positionMillis > 0) await video.setPositionAsync(positionMillis);
          await video.setIsMutedAsync(false);
          if (wantPlayingRef.current) await video.playAsync();
        } catch (_) {}
      }
    });
    return () => sub.remove();
  }, [pip?.videoUrl, startBackgroundSound, stopBackgroundSound]);

  useEffect(() => {
    if (!bgActiveRef.current || !pip?.videoUrl || !wantPlayingRef.current) return;
    startBackgroundSound();
  }, [pipTrackKey]);

  const togglePlay = () => {
    if (wantPlayingRef.current) pauseCurrent();
    else playCurrent();
  };

  const formatTime = (seconds: number) => {
    if (!Number.isFinite(seconds) || seconds < 0) return '0:00';
    const mins = Math.floor(seconds / 60);
    const secs = Math.floor(seconds % 60);
    return `${mins}:${secs.toString().padStart(2, '0')}`;
  };

  const handleClose = () => {
    pauseCurrent();
    stopBackgroundSound();
    closePip();
  };

  const handleExpand = async () => {
    if (bgSoundRef.current) {
      try {
        const status = await bgSoundRef.current.getStatusAsync();
        if (status.isLoaded) {
          currentTimeRef.current = (status.positionMillis || 0) / 1000;
        }
      } catch (_) {}
    }
    const time = persistNow();
    await stopBackgroundSound();
    closePip();
    navigate('Menu', {
      screen: 'MediaPlayer',
      params: {
        videoId: pip?.videoId || pip?.libraryVideoId,
        queueId: pip?.libraryVideoId,
        resumeAt: time,
        autoplay: pip?.playing !== false,
        playUrl: pip?.videoUrl,
        playTitle: pip?.title,
      },
    });
  };

  const handleMinimize = () => {
    const nextDock = nearestDock(
      pos?.x ?? 0,
      pos?.y ?? 0,
      playerWidth,
      playerHeight,
      winW,
      winH,
    );
    const vertical = nextDock === 'left' || nextDock === 'right';
    const next = snapToDock(
      nextDock,
      vertical ? 64 : Math.min(winW - 24, 280),
      vertical ? 220 : 56,
      pos?.y ?? EDGE_PAD,
      pos?.x ?? EDGE_PAD,
      winW,
      winH,
    );
    setDock(nextDock);
    setMinimized(true);
    setPos(next);
  };

  const handleRestore = () => setMinimized(false);

  const panResponder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: (_, g) => Math.abs(g.dx) + Math.abs(g.dy) > 6,
        onPanResponderGrant: () => {
          dragOrigin.current = {
            x: posRef.current?.x ?? 0,
            y: posRef.current?.y ?? 0,
            moved: false,
          };
        },
        onPanResponderMove: (_, g) => {
          if (Math.abs(g.dx) + Math.abs(g.dy) > 6) dragOrigin.current.moved = true;
          const next = clampPos(
            dragOrigin.current.x + g.dx,
            dragOrigin.current.y + g.dy,
            sizeRef.current.width,
            sizeRef.current.height,
            winW,
            winH,
          );
          posRef.current = next;
          setPos(next);
        },
        onPanResponderRelease: () => {
          if (!dragOrigin.current.moved || !minimized) return;
          const current = posRef.current || { x: EDGE_PAD, y: EDGE_PAD };
          const nextDock = nearestDock(
            current.x,
            current.y,
            sizeRef.current.width,
            sizeRef.current.height,
            winW,
            winH,
          );
          const snapped = snapToDock(
            nextDock,
            sizeRef.current.width,
            sizeRef.current.height,
            current.y,
            current.x,
            winW,
            winH,
          );
          setDock(nextDock);
          posRef.current = snapped;
          setPos(snapped);
        },
      }),
    [minimized, winW, winH],
  );

  // Audio/video switched: the same track loads from its other source.
  useEffect(() => {
    setMediaReady(false);
  }, [playableUri]);

  const nowPlaying = useNowPlaying(pip?.title, pip?.thumbnail, !!pip);

  // The Music widget on the home screen: while this player is open its
  // buttons come here, and it shows what plays here.
  useMusicWidgetPlayer(
    !!pip,
    {
      now: () => {
        const index = getPipPlaylistIndex(playlist, pip);
        return {
          // One video by itself is a list of one.
          tracks:
            index >= 0
              ? playlist
              : [{ id: pipTrackKey, url: pip?.videoUrl || '', title: pip?.title, thumbnail: pip?.thumbnail }],
          index: Math.max(0, index),
          position: currentTimeRef.current,
          playing: pip?.playing !== false,
        };
      },
      toggle: togglePlay,
      next: handleNext,
      prev: handlePrev,
    },
    pipTrackKey,
    pip?.playing !== false,
    pip?.playlist,
  );
  const pipSource = useMemo(
    () => (playableUri ? { uri: playableUri } : undefined),
    [playableUri],
  );

  trackFailedRef.current = () => {
    const current = pipRef.current;
    if (!current?.videoUrl) return;
    const tried = reloadTriedRef.current;
    const position = currentTimeRef.current;
    // Once more by itself: a busy file, a connection that dropped. Again only
    // when it got further since.
    if (tried.key !== pipTrackKey || position > tried.position + 2) {
      reloadTriedRef.current = { key: pipTrackKey, position };
      setReloadKey((count) => count + 1);
      return;
    }
    failedUrlsRef.current.add(current.videoUrl);
    const idx = Math.max(0, getPipPlaylistIndex(playlist, current));
    const last = looping ? playlist.length - 1 : playlist.length - 1 - idx;
    for (let step = 1; step <= last; step += 1) {
      const candidate = playlist[(idx + step) % playlist.length];
      if (candidate?.url && !failedUrlsRef.current.has(candidate.url)) {
        goToPlaylistItem(candidate);
        return;
      }
    }
    pauseCurrent();
  };

  // A YouTube song that cannot be played as a stream (any more) has nothing to
  // play here: the next song that can.
  useEffect(() => {
    if (!unavailable) return;
    reloadTriedRef.current = { key: pipTrackKey, position: currentTimeRef.current };
    trackFailedRef.current();
  }, [unavailable, pipTrackKey]);

  const onPlaybackStatusUpdate = useCallback((status: AVPlaybackStatus) => {
    if (status.hasError) {
      // Another source of the same song is tried first (its other copy, the
      // server); with none left, the song has failed.
      if (!onPlaybackError()) trackFailedRef.current();
      return;
    }
    if (!status.isLoaded) return;
    const currentPip = pipRef.current;
    if (currentPip?.videoUrl && failedUrlsRef.current.size) {
      failedUrlsRef.current.delete(currentPip.videoUrl);
    }
    setMediaReady(true);
    if (!bgActiveRef.current && typeof status.isPlaying === 'boolean') {
      setPaused(!status.isPlaying);
    }
    const nextPosition = (status.positionMillis || 0) / 1000;
    const nextDuration = Math.max(0, (Number(status.durationMillis) || 0) / 1000);
    if (!bgActiveRef.current) {
      const positionChanged = currentTimeRef.current !== nextPosition;
      currentTimeRef.current = nextPosition;
      if (positionChanged) setVideoPosition(nextPosition);
    }
    if (nextDuration > 0) setVideoDuration(nextDuration);
    const duration = nextDuration * 1000;
    const progress = duration > 0
      ? Math.min(1, Math.max(0, (status.positionMillis || 0) / duration))
      : 0;
    if (
      currentPip &&
      !bgActiveRef.current &&
      (lastReportedTimeRef.current === null ||
        Math.abs(lastReportedTimeRef.current - nextPosition) >= 0.25)
    ) {
      lastReportedTimeRef.current = nextPosition;
      updatePip({ currentTime: nextPosition });
      // The Music widget follows, a few times a minute.
      musicWidgetMoved();
    }
    const nextGradient = getGradientColors(
      currentPip?.thumbnail || pipTrackKey || 'watch-pip',
      progress,
    );
    if (
      !lastGradientRef.current ||
      lastGradientRef.current.some((color, index) => color !== nextGradient[index])
    ) {
      lastGradientRef.current = nextGradient;
      setGradientColors(nextGradient);
    }
    if (status.didJustFinish && !bgActiveRef.current && endedKeyRef.current !== pipTrackKey) {
      endedKeyRef.current = pipTrackKey;
      handleEndedRef.current();
    }

    if (resumeAppliedRef.current !== pipTrackKey && currentPip) {
      resumeAppliedRef.current = pipTrackKey;
      const resumeAt = Number(currentPip.currentTime) || 0;
      if (resumeAt > 0.2) {
        Promise.resolve(
          videoRef.current?.setPositionAsync(resumeAt * 1000),
        ).catch(() => {});
      }
    }
  }, [pipTrackKey, updatePip, onPlaybackError]);

  const handleSeekTo = useCallback(async (value: number) => {
    if (!pip || !Number.isFinite(value)) return;
    const safeValue = Math.max(0, Math.min(value, videoDuration || value));
    try {
      if (bgActiveRef.current && bgSoundRef.current) {
        await bgSoundRef.current.setPositionAsync(safeValue * 1000);
      } else {
        await videoRef.current?.setPositionAsync(safeValue * 1000);
      }
      currentTimeRef.current = safeValue;
      setVideoPosition(safeValue);
      updatePip({ currentTime: safeValue });
    } catch (_) {}
  }, [pip, updatePip, videoDuration]);

  if (!pip) return null;

  const playlistIndex = getPipPlaylistIndex(playlist, pip);
  const canSkip = playlist.length > 1;
  const left = pos?.x ?? winW - playerWidth - 12;
  const top = pos?.y ?? winH - playerHeight - 80;

  const iconOn = t.text;
  const iconOff = t.disabled;

  const playButton = (
    extra: object = {},
    longPressClose = false,
  ) => (
    <Pressable
      style={[styles.btn, { width: 34, height: 34, borderRadius: 17, backgroundColor: t.primary }]}
      onPress={togglePlay}
      onLongPress={longPressClose ? handleClose : undefined}
      delayLongPress={CLOSE_LONG_PRESS_MS}
      hitSlop={8}
      {...extra}
    >
      <Icon name={paused ? 'play-arrow' : 'pause'} size={18} color={t.ctaText} />
    </Pressable>
  );

  const chromeBtn = { backgroundColor: t.btnBg };

  return (
    <View
      pointerEvents="box-none"
      style={StyleSheet.absoluteFill}
    >
      <View
        style={[
          styles.player,
          isLibrary ? styles.isLibrary : styles.isWatch,
          minimized && styles.minimized,
          minimized && miniVertical && styles.minimizedVertical,
          {
            left,
            top,
            width: playerWidth,
            backgroundColor: t.surface,
            borderColor: t.border,
          },
        ]}
      >
        {minimized ? (
          <View style={[styles.mini, miniVertical && styles.miniVertical]}>
            <View style={[styles.miniThumb, { backgroundColor: t.btnBg }]} {...panResponder.panHandlers}>
              {pip.thumbnail ? (
                <Thumbnail uri={pip.thumbnail} style={styles.thumbImg} />
              ) : (
                <Icon name="movie" size={18} color={t.muted} />
              )}
            </View>
            <Pressable style={[styles.btn, chromeBtn]} onPress={handlePrev} disabled={!canSkip} hitSlop={8}>
              <Icon name="skip-previous" size={16} color={canSkip ? iconOn : iconOff} />
            </Pressable>
            {playButton({}, true)}
            <Pressable style={[styles.btn, chromeBtn]} onPress={handleNext} disabled={!canSkip} hitSlop={8}>
              <Icon name="skip-next" size={16} color={canSkip ? iconOn : iconOff} />
            </Pressable>
            <Pressable style={[styles.btn, chromeBtn]} onPress={handleRestore} hitSlop={8}>
              <Icon name="open-in-full" size={14} color={iconOn} />
            </Pressable>
          </View>
        ) : (
          <View style={[styles.chrome, { backgroundColor: t.overlay }]}>
            <View style={{ flex: 1, minWidth: 0 }} {...panResponder.panHandlers}>
              <Text style={[styles.chromeTitle, { color: t.text }]} numberOfLines={1}>
                {pip.title}
              </Text>
            </View>
            <Pressable style={[styles.btn, chromeBtn]} onPress={handleMinimize} hitSlop={8}>
              <Icon name="remove" size={16} color={iconOn} />
            </Pressable>
            <Pressable style={[styles.btn, chromeBtn]} onPress={handleExpand} hitSlop={8}>
              <Icon name="fullscreen" size={16} color={iconOn} />
            </Pressable>
            <Pressable style={[styles.btn, { backgroundColor: t.error }]} onPress={handleClose} hitSlop={8}>
              <Icon name="close" size={16} color="#fff" />
            </Pressable>
          </View>
        )}

        <View
          style={[
            styles.videoWrap,
            { height: videoHeight },
            minimized && styles.videoHidden,
          ]}
          pointerEvents={minimized ? 'none' : 'auto'}
        >
          {!minimized ? (
            <LinearGradient
              colors={gradientColors}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 1 }}
              style={styles.videoBackground}
              pointerEvents="none"
            />
          ) : null}
          <ExpoVideo
            ref={(node) => {
              videoRef.current = node;
            }}
            source={pipSource}
            style={styles.video}
            resizeMode={ResizeMode.CONTAIN}
            shouldPlay={pip.playing !== false && !bgActive}
            isMuted={!!pip.muted}
            isLooping={false}
            useNativeControls={false}
            progressUpdateIntervalMillis={500}
            posterSource={pip.thumbnail ? { uri: pip.thumbnail } : undefined}
            onPlaybackStatusUpdate={onPlaybackStatusUpdate}
            keepScreenOn={!audioMode}
            trackKey={pipTrackKey}
            reloadKey={reloadKey}
            nowPlaying={nowPlaying}
          />
          {audioMode && !minimized ? (
            <PlayerArtwork thumbnail={pip.thumbnail} loading={!mediaReady} />
          ) : !minimized && !mediaReady ? (
            <View style={styles.cover} pointerEvents="none">
              {pip.thumbnail ? (
                <Thumbnail uri={pip.thumbnail} style={styles.thumbImg} />
              ) : (
                <Icon name="hourglass-empty" size={22} color={t.mediaIcon} />
              )}
            </View>
          ) : null}
        </View>

        {!minimized ? (
          <View style={[styles.seekControls, { backgroundColor: t.overlay }]}>
            <View style={styles.timeRow}>
              <Text style={[styles.timeText, { color: t.text }]}>{formatTime(videoPosition)}</Text>
              <Text style={[styles.timeText, { color: t.text }]}>{formatTime(videoDuration)}</Text>
            </View>
            <Slider
              style={styles.scrubSlider}
              minimumValue={0}
              maximumValue={Math.max(videoDuration, 1)}
              value={Math.min(videoPosition, Math.max(videoDuration, 1))}
              minimumTrackTintColor={t.primary}
              maximumTrackTintColor="rgba(255,255,255,0.35)"
              thumbTintColor={t.primary}
              disabled={videoDuration <= 0}
              onValueChange={setVideoPosition}
              onSlidingComplete={handleSeekTo}
            />
          </View>
        ) : null}

        {!minimized ? (
          <View style={[styles.toolbar, { backgroundColor: t.overlay }]}>
            <Pressable style={[styles.btn, chromeBtn]} onPress={handlePrev} disabled={!canSkip}>
              <Icon name="skip-previous" size={16} color={canSkip ? iconOn : iconOff} />
            </Pressable>
            {playButton()}
            <Pressable style={[styles.btn, chromeBtn]} onPress={handleNext} disabled={!canSkip}>
              <Icon name="skip-next" size={16} color={canSkip ? iconOn : iconOff} />
            </Pressable>
            <Pressable
              style={[styles.btn, chromeBtn, looping && { backgroundColor: t.primaryMid }]}
              onPress={() => (isLibrary ? setRepeatPlaylist(!looping) : updatePip({ looping: !looping }))}
              accessibilityLabel={looping ? 'Repeat playlist on' : 'Repeat playlist off'}
            >
              <Icon name="repeat" size={16} color={looping ? t.ctaText : iconOn} />
            </Pressable>
            {isLibrary ? (
              <Pressable
                style={[styles.btn, chromeBtn]}
                onPress={() => setPlayerMode(audioMode ? 'video' : 'audio')}
                accessibilityLabel={audioMode ? 'Switch to video' : 'Switch to audio'}
              >
                <Icon name={audioMode ? 'videocam' : 'music-note'} size={16} color={iconOn} />
              </Pressable>
            ) : null}
            {canSkip ? (
              <Text style={[styles.index, { color: t.muted }]}>
                {playlistIndex >= 0 ? playlistIndex + 1 : 1}/{playlist.length}
                {clampPlayCount(playlist[playlistIndex]?.playCount || 1) > 1
                  ? ` · ${Math.max(1, Number(pip.playPass) || 1)}/${clampPlayCount(playlist[playlistIndex].playCount)}`
                  : ''}
              </Text>
            ) : null}
          </View>
        ) : null}
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  player: {
    position: 'absolute',
    zIndex: 10050,
    borderRadius: 14,
    overflow: 'hidden',
    borderWidth: 1,
    elevation: 24,
    shadowColor: '#000',
    shadowOpacity: 0.28,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 8 },
  },
  isLibrary: {},
  isWatch: {},
  minimized: {},
  minimizedVertical: {},
  chrome: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 8,
    paddingVertical: 6,
  },
  chromeTitle: {
    fontSize: 11,
    fontWeight: '600',
  },
  mini: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingHorizontal: 8,
    paddingVertical: 6,
  },
  miniVertical: {
    flexDirection: 'column',
    paddingHorizontal: 6,
    paddingVertical: 8,
  },
  miniThumb: {
    width: 44,
    height: 44,
    borderRadius: 8,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },
  thumbImg: { width: '100%', height: '100%' },
  videoWrap: {
    width: '100%',
    backgroundColor: 'transparent',
    position: 'relative',
  },
  videoBackground: {
    ...StyleSheet.absoluteFill,
  },
  videoHidden: {
    position: 'absolute',
    width: 1,
    height: 1,
    opacity: 0,
  },
  video: { width: '100%', height: '100%', backgroundColor: 'transparent' },
  cover: {
    ...StyleSheet.absoluteFill,
    backgroundColor: '#000',
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 2,
  },
  toolbar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    padding: 8,
  },
  seekControls: {
    paddingHorizontal: 10,
    paddingTop: 5,
    paddingBottom: 3,
  },
  timeRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 3,
  },
  timeText: {
    fontSize: 10,
  },
  scrubSlider: { width: '100%', height: 28 },
  btn: {
    width: 28,
    height: 28,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  index: {
    marginLeft: 4,
    fontSize: 11,
  },
});

export default WatchPipPlayer;
