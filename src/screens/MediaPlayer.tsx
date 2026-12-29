import React, {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  View,
  Text,
  Image,
  TextInput,
  ScrollView,
  Pressable,
  StyleSheet,
  StatusBar,
  ActivityIndicator,
  Alert,
  AppState,
  AppStateStatus,
  BackHandler,
  Platform,
} from 'react-native';
import Modal from '../components/SystemBarsModal';
import * as ScreenOrientation from 'expo-screen-orientation';
import NetInfo from '@react-native-community/netinfo';
import { SafeAreaView } from 'react-native-safe-area-context';
import KeyboardSafeView from '../components/KeyboardSafeView';
import { useFocusEffect } from '@react-navigation/native';
import { useSelector } from 'react-redux';
import Icon from 'react-native-vector-icons/MaterialIcons';
import Slider from '@react-native-community/slider';
import {
  Audio,
  Video as ExpoVideo,
  ResizeMode,
  AVPlaybackStatus,
  supportsNativeVideoBackgroundPlayback,
} from '../lib/avCompat';
import PhoneVideoPicker from '../components/PhoneVideoPicker';
import {
  PickedVideo,
  deletePlayerVideo,
  pickWithPhonePicker,
  titleFromFileName,
} from '../lib/playerVideoFiles';
import { RootState } from '../store';
import { useWatchPipOptional } from '../contexts/WatchPipContext';
import { buildLibraryPipPayloadFromVideo } from '../utils/watchPipHelpers';
import { useWatchTokens } from '../theme/watchTokens';
import VoiceTextInput from '../components/VoiceTextInput';
import {
  WatchDownloadJob,
  isWatchDownloadActive,
  subscribeWatchDownloads,
} from '../utils/watchDownloadProgress';
import {
  configurePipAudioMode,
  createPipBackgroundSound,
  unloadPipBackgroundSound,
  isAppBackgrounded,
} from '../lib/pipBackgroundPlayback';
import { setSavedCopies, usePlayableUri, useTrackPreload } from '../lib/playerPreload';
import { canStream, useStreamChanges, wantStream } from '../lib/ytStream';
import { currentDownloadUri, mediaKindFromName } from '../lib/downloads';
import { useToast } from '../contexts/ToastContext';
import { usePlayerMode } from '../lib/playerMode';
import { setRepeatPlaylist, useRepeatPlaylist } from '../lib/playerRepeat';
import {
  PLAYBACK_RATES,
  formatRate,
  makeShuffleOrder,
  setPlayerSettings,
  stepIndex,
  stepToPlayable,
  usePlayerSettings,
} from '../lib/playerSettings';
import PlayerOptionSheet, { PlayerOption } from '../components/PlayerOptionSheet';
import { PlayerArtwork, PlayerModeSwitch } from '../components/PlayerModeViews';
import { Thumbnail } from '../components/Thumbnail';
import { useNowPlaying } from '../lib/mediaCover';
import { isVideo } from '../lib/mediaThumbnails';
import {
  musicWidgetMoved,
  takeOverFromMusicWidget,
  useMusicWidgetPlayer,
} from '../lib/musicWidget';
import { useAudioEqualizer } from '../hooks/useAudioEqualizer';
import EqualizerModal from '../components/EqualizerModal';
import api from '../lib/api';
import { PLAY_STORE } from '../config/store';
import {
  extractYouTubeVideoId,
  getStageLabel,
  searchYoutube,
} from '../lib/ytDownload';
import {
  BackgroundDownloadJob,
  StartBackgroundDownloadOptions,
  getBackgroundDownloadJobs,
  isBackgroundDownloadActive,
  startBackgroundYoutubeDownload,
  subscribeBackgroundDownloads,
} from '../lib/ytDownloadManager';
import {
  downloadYoutubeEntry,
  followPlayerDownload,
  keepWatchOnPhone,
  pendingPlayerDownload,
  rememberPlayerDownload,
  takeDownloadsToResume,
} from '../lib/playerDownloads';
import {
  YoutubeDownloadBanner,
  YoutubeDownloadSheet,
  useBackgroundDownloadJobs,
  useBackgroundDownloadToasts,
} from '../components/YoutubeDownloadUI';
import {
  loadCustomPlaylist,
  saveCustomPlaylist,
  loadWatchPlaylistItems,
  loadSavedPlaylistItems,
  mergePlaylist,
  filterPlaylist,
  sortPlaylist,
  loadPlaylistOrder,
  savePlaylistOrder,
  reorderPlaylistIds,
  syncPlaylistOrder,
  getTypeLabel,
  getSourceLabel,
  normalizePlaylistItem,
  watchesToPlaylistItems,
  loadPlayQueue,
  savePlayQueue,
  loadPlaybackState,
  savePlaybackState,
  videoToQueueItem,
  clampPlayCount,
  MIN_PLAY_COUNT,
  MAX_PLAY_COUNT,
  FILTER_OPTIONS,
  SORT_OPTIONS,
  getCachedWatchPlaylist,
  loadSavedPlaylists,
  saveNamedPlaylist,
  deleteNamedPlaylist,
  isYoutubeEntry,
  normalizeQueueItem,
  portableQueue,
  savedCopiesByUrl,
  savedCopyOfYoutube,
  settleYoutubeEntries,
  wantsAudioOnly,
  youtubeEntry,
  PlaylistItem,
  QueueItem,
  SavedPlaylist,
  PlaybackState,
  FilterId,
  SortId,
} from '../utils/videoPlayerLibrary';

type MediaSource = {
  type?: 'video' | 'audio';
  uri: string;
  title?: string;
  poster?: string;
};

type SleepTimer = { mode: 'off' | 'time' | 'track'; endsAt: number };
const SLEEP_OFF: SleepTimer = { mode: 'off', endsAt: 0 };
const SLEEP_OPTIONS: PlayerOption<string>[] = [
  { value: 'off', label: 'Off' },
  { value: '5', label: '5 minutes' },
  { value: '15', label: '15 minutes' },
  { value: '30', label: '30 minutes' },
  { value: '45', label: '45 minutes' },
  { value: '60', label: '1 hour' },
  { value: 'track', label: 'End of this song' },
];
const SPEED_OPTIONS: PlayerOption<number>[] = PLAYBACK_RATES.map((rate) => ({
  value: rate,
  label: rate === 1 ? 'Normal (1×)' : formatRate(rate),
}));
// Skip back / forward buttons.
const SKIP_SECONDS = 10;
// Playback spot is saved this often while playing (and on every pause,
// song change and when the app goes to the background).
const PERSIST_EVERY_MS = 5000;

const TABS = [
  { id: 'queue', label: 'Up next', icon: 'queue-play-next' },
  { id: 'library', label: 'Library', icon: 'video-library' },
  { id: 'saved', label: 'Playlists', icon: 'playlist-play' },
  { id: 'add', label: 'Add', icon: 'add-circle-outline' },
] as const;

// The Google Play version only searches Connect's own videos.
const SEARCH_SCOPES = PLAY_STORE
  ? []
  : ([
      { id: 'all', label: 'All' },
      { id: 'watch', label: 'Watches' },
      { id: 'youtube', label: 'YouTube' },
    ] as const);

/** "Watch", "Saved"… A YouTube song on its way has the type of a plain link. */
const typeLabelOf = (item: { url: string; type?: string }) =>
  !PLAY_STORE && isYoutubeEntry(item.url) ? 'YouTube' : getTypeLabel(item.type);

/** Holds the video's place, and the spot it is asked to start at. */
const WaitingVideo = React.forwardRef<any, any>(({ style, startAtRef }, ref) => {
  React.useImperativeHandle(ref, () => ({
    playAsync: async () => {},
    pauseAsync: async () => {},
    getStatusAsync: async () => ({ isLoaded: false }),
    setPositionAsync: async (milliseconds: number) => {
      startAtRef.current = milliseconds;
    },
  }), [startAtRef]);
  return <View style={style} />;
});

/**
 * The video, once its place is on the screen. On Android 15 and newer a player
 * that starts before that can stay black for the whole song, with the sound on.
 */
const StageVideo = React.forwardRef<any, any>((props, ref) => {
  const [placed, setPlaced] = useState(Platform.OS !== 'android');
  const videoRef = useRef<any>(null);
  const startAtRef = useRef<number | null>(null);
  useEffect(() => {
    if (placed) {
      // Full screen and the way back from the pop-out ask for their spot at once.
      const startAt = startAtRef.current;
      startAtRef.current = null;
      if (startAt !== null) videoRef.current?.setPositionAsync(startAt).catch(() => {});
      return undefined;
    }
    let frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(() => setPlaced(true));
    });
    return () => cancelAnimationFrame(frame);
  }, [placed]);
  const setVideo = (video: any) => {
    videoRef.current = video;
    if (typeof ref === 'function') ref(video);
    else if (ref) ref.current = video;
  };
  return placed
    ? <ExpoVideo ref={setVideo} {...props} />
    : <WaitingVideo ref={setVideo} style={props.style} startAtRef={startAtRef} />;
});

/** What tells one song in the list from another (also the same file twice). */
const trackKeyOf = (item?: { queueId: string; url: string } | null) =>
  item ? `${item.queueId}:${item.url}` : '';

const MediaPlayer = ({ route, navigation }: any) => {
  const t = useWatchTokens();
  const myProfileId = useSelector((state: RootState) => (state.profile as any)?._id);
  const watchPip = useWatchPipOptional();
  const params = route?.params || {};
  // Another screen asked for a video: Downloads, the phone's own videos, the
  // AI agent, the pop-out's "open". Every time it asks is a request of its own
  // (new route params), answered once.
  const requestToken = route?.params;
  const openRequest = useMemo(() => {
    const asked = requestToken || {};
    const source: MediaSource | undefined = asked.source;
    const url = currentDownloadUri(String(asked.playUrl || source?.uri || '').trim());
    const videoId = asked.videoId ? String(asked.videoId) : '';
    const queueId = asked.queueId ? String(asked.queueId) : '';
    if (!url && !videoId && !queueId) return null;
    return {
      url,
      videoId,
      queueId,
      title: asked.playTitle || source?.title,
      poster: asked.playPoster || source?.poster,
      resumeAt: typeof asked.resumeAt === 'number' && asked.resumeAt > 0 ? asked.resumeAt : null,
      autoplay: asked.autoplay !== false,
    };
  }, [requestToken]);

  const [customVideos, setCustomVideos] = useState<PlaylistItem[]>([]);
  const [watchVideos, setWatchVideos] = useState<PlaylistItem[]>([]);
  const [savedVideos, setSavedVideos] = useState<PlaylistItem[]>([]);
  const [libraryLoading, setLibraryLoading] = useState(true);
  const [libraryError, setLibraryError] = useState('');
  const [hydrated, setHydrated] = useState(false);
  // Nothing loads before it is known what plays first: the song from last
  // time, or the one another screen asked for.
  const [started, setStarted] = useState(false);
  // A song that could not be played: it is loaded once more by itself
  // (reloadKey), then it says so (failedKey) and the next one plays.
  const [reloadKey, setReloadKey] = useState(0);
  const [failedKey, setFailedKey] = useState('');
  const toast = useToast();

  const [currentVideoIndex, setCurrentVideoIndex] = useState(0);
  const [videoUrl, setVideoUrl] = useState('');
  const [videoTitle, setVideoTitle] = useState('');
  const [isPlaying, setIsPlaying] = useState(false);
  // Repeat playlist: remembered, and shared with the pop-out.
  const isLooping = useRepeatPlaylist();
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [filter, setFilter] = useState<FilterId>('all');
  const [sortMode, setSortMode] = useState<SortId>('custom');
  const [searchQuery, setSearchQuery] = useState('');
  const [youtubeResults, setYoutubeResults] = useState<any[]>([]);
  const [youtubeSearching, setYoutubeSearching] = useState(false);
  const [youtubeSearchError, setYoutubeSearchError] = useState('');
  const [serverWatchResults, setServerWatchResults] = useState<PlaylistItem[]>([]);
  const [watchSearching, setWatchSearching] = useState(false);
  const [watchSearchError, setWatchSearchError] = useState('');
  const [watchAuthors, setWatchAuthors] = useState<Record<string, string>>({});
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchScope, setSearchScope] = useState<'all' | 'watch' | 'youtube'>('all');
  const [libraryQuery, setLibraryQuery] = useState('');
  const [activeTab, setActiveTab] = useState<'queue' | 'library' | 'saved' | 'add'>('queue');
  // Watches being saved on the phone, shown under their song.
  const [watchDownloads, setWatchDownloads] = useState<WatchDownloadJob[]>([]);
  // Video picked for the YouTube download sheet (same flow as the YouTube screen).
  const [downloadTarget, setDownloadTarget] = useState<{
    videoId: string;
    title: string;
    thumbnail?: string;
  } | null>(null);
  const backgroundDownloads = useBackgroundDownloadJobs();
  useBackgroundDownloadToasts(backgroundDownloads);
  const [playlistOrder, setPlaylistOrder] = useState<string[]>([]);
  const [playQueue, setPlayQueue] = useState<QueueItem[]>([]);
  const [queueIndex, setQueueIndex] = useState(0);
  const [playPass, setPlayPass] = useState(1);
  const [savedPlaylists, setSavedPlaylists] = useState<SavedPlaylist[]>([]);
  const [playlistName, setPlaylistName] = useState('');
  const [savingPlaylist, setSavingPlaylist] = useState(false);
  const [mediaReady, setMediaReady] = useState(false);
  const [videoPosition, setVideoPosition] = useState(0);
  const [videoDuration, setVideoDuration] = useState(0);
  const [showEqualizerModal, setShowEqualizerModal] = useState(false);
  // The list of the phone's own videos, and the phone's picker at work.
  const [showPhoneVideos, setShowPhoneVideos] = useState(false);
  const [addingVideos, setAddingVideos] = useState(false);
  const playerMode = usePlayerMode();
  const audioMode = playerMode === 'audio';
  // Up whenever the stream of a YouTube song arrives or goes (ytStream.ts).
  const streamChanges = useStreamChanges();
  const listening = usePlayerSettings();
  const shuffleOn = listening.shuffle;
  const repeatOne = listening.repeatOne;
  const [sleepTimer, setSleepTimer] = useState<SleepTimer>(SLEEP_OFF);
  const [sheet, setSheet] = useState<'none' | 'speed' | 'sleep'>('none');
  // Seek bar being dragged: its spot, which playback reports must not move.
  const [scrubValue, setScrubValue] = useState<number | null>(null);
  const [showRemaining, setShowRemaining] = useState(false);

  // Search runs against two sources in parallel: Watches stored on our server
  // (all of them, not just the recent page cached in the library) and YouTube.
  useEffect(() => {
    const query = searchQuery.trim();
    if (!query) {
      setYoutubeResults([]);
      setYoutubeSearchError('');
      setServerWatchResults([]);
      setWatchSearchError('');
      setYoutubeSearching(false);
      setWatchSearching(false);
      return undefined;
    }
    let cancelled = false;
    setYoutubeSearching(true);
    setWatchSearching(true);
    const timer = setTimeout(() => {
      setYoutubeSearchError('');
      setWatchSearchError('');
      api
        .get('watch/search', { params: { q: query, limit: 12 } })
        .then((response) => {
          if (cancelled) return;
          const list = Array.isArray(response.data) ? response.data : [];
          const authors: Record<string, string> = {};
          list.forEach((w: any) => {
            const author = w?.author;
            const name =
              author?.displayName ||
              author?.fullName ||
              [author?.user?.firstName, author?.user?.surname].filter(Boolean).join(' ');
            if (w?._id && name) authors[String(w._id)] = name;
          });
          setWatchAuthors((prev) => ({ ...prev, ...authors }));
          setServerWatchResults(watchesToPlaylistItems(list));
        })
        .catch(() => {
          if (!cancelled) {
            setServerWatchResults([]);
            setWatchSearchError('Could not search Watches on the server.');
          }
        })
        .finally(() => {
          if (!cancelled) setWatchSearching(false);
        });
      searchYoutube(query)
        .then((items) => {
          if (!cancelled) setYoutubeResults(items);
        })
        .catch(() => {
          if (!cancelled) {
            setYoutubeResults([]);
            setYoutubeSearchError('YouTube search failed. Check your connection or API configuration.');
          }
        })
        .finally(() => {
          if (!cancelled) setYoutubeSearching(false);
        });
    }, 350);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [searchQuery]);

  // Apply a search requested via navigation params once per distinct value, so
  // clearing the field afterwards does not bring the old query back.
  useEffect(() => {
    const requestedQuery = String(params.searchQuery || '').trim();
    if (requestedQuery) {
      setSearchQuery(requestedQuery);
      setSearchOpen(true);
    }
  }, [params.searchQuery]);

  const videoRef = useRef<any | null>(null);
  // The request of another screen that was answered (its route params).
  const openRequestDoneRef = useRef<any>(null);
  const skipPipOnUnmount = useRef(false);
  const currentVideoRef = useRef<PlaylistItem | null>(null);
  const playlistPipRef = useRef<any[]>([]);
  const loopingRef = useRef(false);
  const currentPlaybackRef = useRef<QueueItem | null>(null);
  const savedPlaybackRef = useRef<PlaybackState | null>(null);
  const playbackRestoreHandledRef = useRef(false);
  const skipTrackAutoplayRef = useRef(false);
  // What a song that was picked does once it is the current one: play, or
  // stay paused. Only for the song with this key, and only for its start.
  const trackIntentRef = useRef<{ key: string; playing: boolean } | null>(null);
  const pendingResumePositionRef = useRef<number | null>(null);
  // Library mode: the song that plays, and where it was in the list.
  const libraryPinRef = useRef<{ index: number; id: string } | null>(null);
  const trackKeyRef = useRef('');
  const wasPipRef = useRef(false);
  const mediaReadyRef = useRef(false);
  // Songs that could not be played, until one of them plays again.
  const failedKeysRef = useRef(new Set<string>());
  const reloadTriedRef = useRef({ key: '', position: 0 });
  const failToastAtRef = useRef(0);
  const trackFailedRef = useRef<() => void>(() => {});
  const currentTimeRef = useRef(0);
  const isPlayingRef = useRef(false);
  const currentVideoIndexRef = useRef(0);
  const queueIndexRef = useRef(0);
  const playPassRef = useRef(1);
  const endedKeyRef = useRef('');
  const handleVideoEndRef = useRef<() => void>(() => {});
  // What the player was given for the current song (its file, or a stream).
  const playableUriRef = useRef<string | undefined>(undefined);
  // The YouTube song that plays as a stream and is kept as one for now.
  const heldUrlRef = useRef('');
  const releaseHeldRef = useRef<() => boolean>(() => false);
  const bgSoundRef = useRef<Audio.Sound | null>(null);
  const bgActiveRef = useRef(false);
  const handingOffRef = useRef(false);
  const wantPlayingRef = useRef(false);
  const libraryRefreshRef = useRef<Promise<void> | null>(null);
  const savedRequestRef = useRef(0);
  const savedJobsRef = useRef(new Set<string>());
  const canPlayCurrentRef = useRef(true);
  const adoptYoutubeRef = useRef<(url: string, title?: string, thumbnail?: string) => void>(() => {});
  const htmlVideoRef = useRef<HTMLMediaElement | null>(null);
  const scrubbingRef = useRef(false);
  const lastPersistRef = useRef(0);
  const sleepTimerRef = useRef<SleepTimer>(SLEEP_OFF);
  sleepTimerRef.current = sleepTimer;
  const fireSleepRef = useRef<() => void>(() => {});
  const shuffleOrderRef = useRef<{ sig: string; order: number[] } | null>(null);
  const driftTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const equalizer = useAudioEqualizer(htmlVideoRef.current);

  useEffect(() => {
    configurePipAudioMode().catch(() => {});
  }, []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      // Android: the Music widget's own small player stops, and this one goes
      // on from the place that one reached.
      await takeOverFromMusicWidget();
      // Only what is on the phone: the player must also open, and play the
      // saved songs, without a connection. The files there are now, too: a
      // download may have finished while the player was closed.
      const [custom, order, queue, cachedWatch, saved, playbackState] = await Promise.all([
        loadCustomPlaylist(),
        loadPlaylistOrder(),
        loadPlayQueue(),
        getCachedWatchPlaylist(),
        loadSavedPlaylistItems(),
        loadPlaybackState(),
      ]);
      if (cancelled) return;
      const lastPlayed = queue.findIndex((item) => item.queueId === playbackState?.queueId);
      const settled = settleYoutubeEntries(queue, saved, Math.max(0, lastPlayed));
      setCustomVideos(custom);
      setPlaylistOrder(order);
      setPlayQueue(settled?.queue || queue);
      if (cachedWatch?.length) setWatchVideos(cachedWatch);
      setSavedVideos(saved);
      savedPlaybackRef.current = playbackState;
      setHydrated(true);
      setLibraryLoading(!(cachedWatch?.length || saved.length || custom.length));
    })();
    if (myProfileId) {
      loadSavedPlaylists()
        .then((playlists) => {
          if (!cancelled) setSavedPlaylists(playlists);
        })
        .catch((error) => console.warn('Failed to load saved playlists:', error?.message));
    }
    return () => {
      cancelled = true;
    };
  }, [myProfileId]);

  const allVideos = useMemo(
    () => mergePlaylist(watchVideos, savedVideos, customVideos),
    [watchVideos, savedVideos, customVideos],
  );

  // Watches that are also a file on this phone. The player and the pop-out
  // play the file (playerPreload.ts), so they need no connection. Set while
  // drawing: the source of the current song is decided further down.
  const savedCopies = useMemo(() => {
    const copies = savedCopiesByUrl(savedVideos, watchVideos);
    setSavedCopies(copies);
    return copies;
  }, [savedVideos, watchVideos]);
  const savedUrls = useMemo(() => new Set(savedVideos.map((video) => video.url)), [savedVideos]);

  /**
   * Off for a file that is gone, and for a YouTube song that is not on the
   * phone yet and cannot be played as a stream meanwhile (no connection, or a
   * video without one).
   */
  const canPlayItem = useCallback(
    (item?: { url: string; type?: string } | null) => {
      if (!item) return false;
      if (isYoutubeEntry(item.url)) return !PLAY_STORE && canStream(item.url, audioMode);
      return item.type !== 'saved' || savedUrls.has(item.url);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [savedUrls, audioMode, streamChanges],
  );

  /** How far the file of a song in Up next is, while it is not here yet. */
  const downloadOf = useCallback(
    (item?: { url: string; type?: string; videoId?: string } | null) => {
      if (!item) return null;
      if (isYoutubeEntry(item.url)) {
        const youtubeId = extractYouTubeVideoId(item.url);
        const job = backgroundDownloads.find(
          (other) =>
            other.source !== 'facebook' &&
            other.status !== 'cancelled' &&
            other.videoId === youtubeId &&
            other.audioOnly === wantsAudioOnly(item.url),
        );
        if (!job) return null;
        const error = job.status === 'failed' ? job.error || 'Download failed' : '';
        return {
          active: isBackgroundDownloadActive(job),
          waiting: job.status === 'waiting',
          progress: job.progress,
          error,
          label: getStageLabel(job.stage),
        };
      }
      const job =
        item.type === 'watch'
          ? watchDownloads.find((other) => `watch-${other.id}` === item.videoId)
          : null;
      if (!job || job.status === 'completed') return null;
      return {
        active: isWatchDownloadActive(job),
        waiting: job.status === 'waiting',
        progress: job.percent,
        error: job.status === 'failed' ? 'Could not save it on this phone' : '',
        label: job.status === 'waiting' ? getStageLabel('waiting') : 'Saving on this phone…',
      };
    },
    [backgroundDownloads, watchDownloads],
  );

  const filteredVideos = useMemo(() => {
    let list = filterPlaylist(allVideos, filter);
    const q = libraryQuery.trim().toLowerCase();
    if (q) list = list.filter((v) => v.title.toLowerCase().includes(q));
    return sortPlaylist(list, sortMode, playlistOrder);
  }, [allVideos, filter, libraryQuery, sortMode, playlistOrder]);

  // Watch results = library Watches/saved copies matching the query (instant)
  // followed by server matches, de-duplicated by Watch id.
  const watchResults = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return [];
    const seen = new Set<string>();
    const out: PlaylistItem[] = [];
    const push = (video: PlaylistItem) => {
      const key = video.sourceId || video.id;
      if (seen.has(key)) return;
      seen.add(key);
      out.push(video);
    };
    allVideos
      .filter((v) => (v.type === 'watch' || v.type === 'saved') && v.title.toLowerCase().includes(q))
      .forEach(push);
    serverWatchResults.forEach(push);
    return out.slice(0, 15);
  }, [searchQuery, allVideos, serverWatchResults]);

  const usingQueue = playQueue.length > 0;
  // With no Up next, the Library plays. It plays its song, not a place in the
  // list: a refresh, a new download, another sort order or a search in the
  // Library must not change the song that is playing.
  const pinned = usingQueue ? null : libraryPinRef.current;
  const pinMoved =
    !!pinned &&
    pinned.index === currentVideoIndex &&
    filteredVideos[currentVideoIndex]?.id !== pinned.id;
  const pinnedAt = pinMoved ? filteredVideos.findIndex((video) => video.id === pinned?.id) : -1;
  // Not in what the Library shows now (a search, a filter): it plays on, after
  // the songs that are shown.
  const hiddenVideo =
    pinMoved && pinnedAt < 0 ? allVideos.find((video) => video.id === pinned?.id) || null : null;
  const libraryVideos = useMemo(
    () => (hiddenVideo ? [...filteredVideos, hiddenVideo] : filteredVideos),
    [filteredVideos, hiddenVideo],
  );
  // Gone altogether (removed, its file deleted): the song that took its place
  // is next, or the first one after the last.
  const pinGone = pinMoved && pinnedAt < 0 && !hiddenVideo;
  const libraryIndex =
    pinnedAt >= 0
      ? pinnedAt
      : hiddenVideo
        ? filteredVideos.length
        : pinGone && currentVideoIndex >= filteredVideos.length
          ? 0
          : currentVideoIndex;
  useLayoutEffect(() => {
    if (usingQueue) return;
    // Paused stays paused when the song goes away under the player.
    if (pinGone && !isPlayingRef.current) skipTrackAutoplayRef.current = true;
    const video = libraryVideos[libraryIndex];
    libraryPinRef.current = video ? { index: libraryIndex, id: video.id } : null;
    if (libraryIndex !== currentVideoIndex) setCurrentVideoIndex(libraryIndex);
  }, [usingQueue, libraryVideos, libraryIndex, currentVideoIndex, pinGone]);

  const playbackList = useMemo(() => {
    if (playQueue.length > 0) return playQueue;
    return libraryVideos.map((video) => ({
      queueId: video.id,
      videoId: video.id,
      url: video.url,
      title: video.title,
      thumbnail: video.thumbnail || '',
      type: video.type,
      playCount: MIN_PLAY_COUNT,
    }));
  }, [playQueue, libraryVideos]);

  const playbackIndex = usingQueue ? queueIndex : libraryIndex;
  const currentPlayback = started ? playbackList[playbackIndex] || null : null;

  const currentVideo = useMemo(() => {
    if (!currentPlayback) return null;
    const fromLibrary = allVideos.find((video) => video.id === currentPlayback.videoId);
    if (fromLibrary) return { ...fromLibrary, title: currentPlayback.title };
    return {
      id: currentPlayback.videoId,
      url: currentPlayback.url,
      title: currentPlayback.title,
      thumbnail: currentPlayback.thumbnail,
      type: currentPlayback.type,
      sourceId: '',
      online: currentPlayback.type === 'watch' || currentPlayback.type === 'url',
    } as PlaylistItem;
  }, [currentPlayback, allVideos]);
  // YouTube source of the current video (a Watch saved from YouTube, or a
  // YouTube link), so it can be downloaded like on the YouTube screen.
  const currentYoutubeId = PLAY_STORE
    ? null
    : currentVideo?.youtubeId ||
      (isYoutubeEntry(currentVideo?.url) ? extractYouTubeVideoId(currentVideo?.url || '') : null);
  const canPlayCurrent = canPlayItem(currentVideo);
  canPlayCurrentRef.current = canPlayCurrent;

  const currentTrackKey = trackKeyOf(currentPlayback);
  currentVideoRef.current = currentVideo;
  loopingRef.current = isLooping;
  currentPlaybackRef.current = currentPlayback;
  isPlayingRef.current = isPlaying;
  currentVideoIndexRef.current = currentVideoIndex;
  queueIndexRef.current = queueIndex;
  playPassRef.current = playPass;

  const libraryPipPlaylist = useMemo(
    () =>
      playbackList.filter(canPlayItem).map((item) => ({
        id: item.queueId,
        videoId: item.videoId,
        url: item.url,
        title: item.title,
        thumbnail: item.thumbnail || '',
        playCount: clampPlayCount(item.playCount),
      })),
    [playbackList, canPlayItem],
  );
  playlistPipRef.current = libraryPipPlaylist;

  const isThisPip =
    watchPip?.pip?.source === 'library' && !!watchPip.pip.videoUrl;

  // Shuffle: one random order for the list, starting at the song playing when
  // shuffle was turned on. Songs added later go somewhere after the current one.
  const playbackSignature = useMemo(
    () => playbackList.map((item) => item.queueId).join('|'),
    [playbackList],
  );
  const shuffleOrder = useMemo(() => {
    if (!shuffleOn || playbackList.length < 2) {
      shuffleOrderRef.current = null;
      return null;
    }
    const prev = shuffleOrderRef.current;
    if (prev && prev.sig === playbackSignature) return prev.order;
    const length = playbackList.length;
    let order: number[];
    if (prev && prev.order.length < length && playbackSignature.startsWith(`${prev.sig}|`)) {
      order = [...prev.order];
      const at = Math.max(0, order.indexOf(playbackIndex));
      for (let i = prev.order.length; i < length; i += 1) {
        order.splice(at + 1 + Math.floor(Math.random() * (order.length - at)), 0, i);
      }
    } else {
      order = makeShuffleOrder(length, Math.min(playbackIndex, length - 1));
    }
    shuffleOrderRef.current = { sig: playbackSignature, order };
    return order;
    // The current index only seeds a new order; moving on must not reshuffle.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shuffleOn, playbackSignature]);

  const preloadList = useMemo(
    () => (shuffleOrder ? shuffleOrder.map((i) => playbackList[i]).filter(Boolean) : playbackList),
    [shuffleOrder, playbackList],
  );
  const preloadIndex = shuffleOrder ? Math.max(0, shuffleOrder.indexOf(playbackIndex)) : playbackIndex;

  // Upcoming tracks load while one plays: all of them on Wi-Fi, only the next
  // on mobile data. Waits for the current one, which needs the bandwidth first.
  // With shuffle on they load in the shuffled order.
  useTrackPreload({
    owner: 'media-player',
    playlist: preloadList,
    index: preloadIndex,
    looping: isLooping,
    enabled: !isThisPip,
    playing: isPlaying && mediaReady,
    audioOnly: audioMode,
  });
  const { uri: playableUri, onPlaybackError } = usePlayableUri(
    canPlayCurrent ? currentVideo?.url : undefined,
    currentTrackKey,
    audioMode,
  );
  playableUriRef.current = playableUri;
  // A YouTube song that is on has its stream asked for, and so has the one
  // that comes next, ahead of time: it then starts at once. This is also how
  // the app learns that the server gives streams at all.
  const nextStreamUrl = useMemo(() => {
    if (PLAY_STORE) return '';
    const rest = [...preloadList.slice(preloadIndex + 1), ...preloadList.slice(0, preloadIndex)];
    return rest.find((item) => isYoutubeEntry(item.url))?.url || '';
  }, [preloadList, preloadIndex]);
  const currentStreamUrl =
    !PLAY_STORE && currentPlayback && isYoutubeEntry(currentPlayback.url) ? currentPlayback.url : '';
  useEffect(() => {
    if (!hydrated) return;
    if (currentStreamUrl) wantStream(currentStreamUrl, audioMode);
    if (nextStreamUrl) wantStream(nextStreamUrl, audioMode);
  }, [hydrated, currentStreamUrl, nextStreamUrl, audioMode, streamChanges]);

  useEffect(() => {
    setPlaylistOrder((prev) => {
      const synced = syncPlaylistOrder(prev, allVideos);
      if (synced.join('|') !== prev.join('|')) {
        savePlaylistOrder(synced);
        return synced;
      }
      return prev;
    });
  }, [allVideos]);

  // The phone's own list, without the server. Several can run at once, and the
  // one that was asked for last has seen every file.
  const refreshSaved = useCallback(async () => {
    savedRequestRef.current += 1;
    const request = savedRequestRef.current;
    const saved = await loadSavedPlaylistItems();
    if (request === savedRequestRef.current) setSavedVideos(saved);
    return saved;
  }, []);

  const refreshLibrary = useCallback(
    async ({ showSpinner = false } = {}) => {
      if (libraryRefreshRef.current) {
        return libraryRefreshRef.current;
      }
      if (showSpinner) setLibraryLoading(true);
      setLibraryError('');
      const refreshPromise = (async () => {
        try {
          // Each shows as soon as it is there: the server may take its time.
          await Promise.all([
            loadWatchPlaylistItems(myProfileId).then(setWatchVideos),
            refreshSaved(),
          ]);
        } catch (err) {
          console.error(err);
          setLibraryError('Could not refresh some video sources.');
        } finally {
          setLibraryLoading(false);
          libraryRefreshRef.current = null;
        }
      })();
      libraryRefreshRef.current = refreshPromise;
      return refreshPromise;
    },
    [myProfileId, refreshSaved],
  );

  useEffect(() => {
    if (!hydrated) return;
    refreshLibrary();
  }, [hydrated, refreshLibrary]);

  useEffect(() => {
    return subscribeWatchDownloads((list) => {
      setWatchDownloads(list);
      if (list.some((job) => job.status === 'completed')) refreshSaved();
    });
  }, [refreshSaved]);

  // A download arrived on the phone (from this screen or any other).
  useEffect(() => {
    return subscribeBackgroundDownloads((jobs) => {
      const arrived = jobs.filter(
        (job) => job.status === 'completed' && !savedJobsRef.current.has(job.id),
      );
      if (!arrived.length) return;
      arrived.forEach((job) => savedJobsRef.current.add(job.id));
      refreshSaved();
      if (arrived.some((job) => job.watchPosted)) refreshLibrary();
    });
  }, [refreshSaved, refreshLibrary]);

  // A YouTube song that is playing as a stream stays that stream while it
  // plays: changing to its file half-way would be heard. It becomes its file
  // when it is paused or over, when the stream breaks off, or when another song
  // is on.
  const [releasedKey, setReleasedKey] = useState('');
  const pipHasEntry =
    isThisPip &&
    !!currentPlayback &&
    (currentPlayback.queueId === watchPip?.pip?.libraryVideoId ||
      currentPlayback.videoId === watchPip?.pip?.videoId);
  const heldUrl =
    currentPlayback &&
    canPlayCurrent &&
    isYoutubeEntry(currentPlayback.url) &&
    releasedKey !== currentTrackKey &&
    (isThisPip ? pipHasEntry : isPlaying && mediaReady)
      ? currentPlayback.url
      : '';
  heldUrlRef.current = heldUrl;
  releaseHeldRef.current = () => {
    if (!heldUrl || !savedCopyOfYoutube(heldUrl, savedVideos)) return false;
    setReleasedKey(currentTrackKey);
    return true;
  };

  // A YouTube song in Up next becomes its file as soon as that is on the phone.
  // Before the screen is drawn, so nothing can change Up next in between.
  useLayoutEffect(() => {
    if (!hydrated) return;
    const index = queueIndexRef.current;
    const settled = settleYoutubeEntries(playQueue, savedVideos, index, heldUrl);
    if (settled) {
      const before = playQueue[index];
      const after = settled.queue[settled.index];
      if (before?.url !== after?.url) {
        const position = currentTimeRef.current;
        const wasOn = !!before && currentPlaybackRef.current?.queueId === before.queueId;
        if (wasOn && after && position > 1 && (videoDuration <= 0 || position < videoDuration - 1.5)) {
          // It was playing as a stream: its file goes on from the same spot,
          // playing or paused as it was.
          trackIntentRef.current = { key: trackKeyOf(after), playing: isPlayingRef.current };
          pendingResumePositionRef.current = position;
        } else {
          // The song waited for: it starts, unless the user pressed pause
          // meanwhile.
          skipTrackAutoplayRef.current = true;
        }
      }
      setPlayQueue(settled.queue);
      setQueueIndex(settled.index);
    }
    setCustomVideos((prev) => {
      const left = prev.filter(
        (video) => video.url === heldUrl || !savedCopyOfYoutube(video.url, savedVideos),
      );
      return left.length === prev.length ? prev : left;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hydrated, playQueue, savedVideos, heldUrl]);

  // Downloads that were cut off (the app was closed) start again, once there
  // is a connection.
  useEffect(() => {
    if (!hydrated) return undefined;
    let done = false;
    const resume = async () => {
      const saved = await refreshSaved();
      const copies = savedCopiesByUrl(saved, []);
      const missing = playQueueRef.current.filter((item) =>
        isYoutubeEntry(item.url)
          ? !savedCopyOfYoutube(item.url, saved)
          : item.type === 'watch' && !copies.has(item.url),
      );
      const downloads = await takeDownloadsToResume(missing.map((item) => item.url));
      downloads.forEach((download) => {
        try {
          if (download.watchId) keepWatchOnPhone({ ...download, watchId: download.watchId }, true);
          else downloadYoutubeEntry(download, true);
        } catch (error: any) {
          console.warn('Could not start the download again:', error?.message);
        }
      });
    };
    const unsubscribe = NetInfo.addEventListener((net) => {
      if (done || !net.isConnected) return;
      done = true;
      resume().catch((error) => console.warn('Could not start the downloads again:', error?.message));
    });
    return () => {
      done = true;
      unsubscribe();
    };
  }, [hydrated, refreshSaved]);

  useEffect(() => {
    if (hydrated) saveCustomPlaylist(customVideos);
  }, [customVideos, hydrated]);

  useEffect(() => {
    if (hydrated) savePlayQueue(playQueue);
  }, [playQueue, hydrated]);

  useEffect(() => {
    if (currentVideoIndex >= libraryVideos.length) {
      setCurrentVideoIndex(libraryVideos.length > 0 ? libraryVideos.length - 1 : 0);
    }
  }, [libraryVideos.length, currentVideoIndex]);

  useEffect(() => {
    if (queueIndex >= playQueue.length) {
      setQueueIndex(playQueue.length > 0 ? playQueue.length - 1 : 0);
    }
  }, [playQueue.length, queueIndex]);

  // What plays first: the song from last time, where it was, playing or paused
  // as it was. Decided before anything is loaded (see `started`).
  useEffect(() => {
    if (!hydrated || playbackRestoreHandledRef.current) return;
    // Another screen asked for a video: that one starts (further down).
    if (openRequest) {
      playbackRestoreHandledRef.current = true;
      return;
    }
    if (!playbackList.length) return;
    playbackRestoreHandledRef.current = true;
    setStarted(true);
    const saved = savedPlaybackRef.current;
    if (!saved) return;
    const savedIndex = playbackList.findIndex(
      (item) =>
        (saved.queueId && item.queueId === saved.queueId) ||
        (item.videoId === saved.videoId && item.url === saved.url),
    );
    if (savedIndex < 0) return;
    const item = playbackList[savedIndex];
    if (usingQueue) setQueueIndex(savedIndex);
    else setCurrentVideoIndex(savedIndex);
    setPlayPass(saved.playPass);
    trackIntentRef.current = { key: trackKeyOf(item), playing: !!saved.isPlaying };
    pendingResumePositionRef.current = saved.positionSeconds;
    setIsPlaying(!!saved.isPlaying);
  }, [hydrated, playbackList, usingQueue, openRequest]);

  // The pop-out plays this screen's song: its spot is the spot of the song, so
  // the screen goes on from there when the pop-out is closed.
  const pipTime = isThisPip ? Number(watchPip?.pip?.currentTime) || 0 : 0;
  const pipHasCurrent =
    isThisPip &&
    !!currentPlayback &&
    (currentPlayback.queueId === watchPip?.pip?.libraryVideoId ||
      currentPlayback.videoId === watchPip?.pip?.videoId);
  if (pipHasCurrent) currentTimeRef.current = pipTime;

  // A song starts: it plays, unless it was picked to stay paused.
  useEffect(() => {
    const pipLeft = wasPipRef.current && !isThisPip;
    const sameTrack = trackKeyRef.current === currentTrackKey;
    wasPipRef.current = isThisPip;
    trackKeyRef.current = currentTrackKey;
    mediaReadyRef.current = false;
    setMediaReady(false);
    setFailedKey('');
    // Every time a song comes round it gets its one more try.
    if (!sameTrack) reloadTriedRef.current = { key: '', position: 0 };
    endedKeyRef.current = '';
    const intent = trackIntentRef.current;
    trackIntentRef.current = null;
    const picked = !!intent && intent.key === currentTrackKey;
    if (pipLeft && sameTrack) {
      // The pop-out is gone and its song is this one: it stays where it was.
      const position = currentTimeRef.current;
      if (pendingResumePositionRef.current === null && position > 0) {
        pendingResumePositionRef.current = position;
      }
      setVideoPosition(pendingResumePositionRef.current ?? position);
    } else {
      // A spot to go on from belongs to the song it was kept for.
      if (!picked) pendingResumePositionRef.current = null;
      currentTimeRef.current = 0;
      setVideoPosition(0);
      setVideoDuration(0);
    }
    if (picked) {
      setIsPlaying(!!intent?.playing && !isThisPip);
    } else if (skipTrackAutoplayRef.current) {
      skipTrackAutoplayRef.current = false;
    } else if (pipLeft && sameTrack) {
      // Closed with its own button: the music stops with it. "Return here"
      // and "open" say themselves what plays.
      setIsPlaying(false);
    } else {
      setIsPlaying(!isThisPip);
    }
  }, [currentTrackKey, isThisPip]);

  const persistPlaybackState = useCallback(async () => {
    const playback = currentPlaybackRef.current;
    const video = currentVideoRef.current;
    if (!playback || !video) return;
    await savePlaybackState({
      queueId: playback.queueId,
      videoId: playback.videoId,
      url: playback.url,
      queueIndex: queueIndexRef.current,
      currentVideoIndex: currentVideoIndexRef.current,
      playPass: playPassRef.current,
      positionSeconds: currentTimeRef.current,
      isPlaying: isPlayingRef.current,
      isLooping: loopingRef.current,
    });
  }, []);

  // The spot a song was to go on from (last time, the pop-out, fullscreen and
  // back). A player that is new on the screen starts there by itself
  // (`startAt`); one that already had another song is moved there.
  useEffect(() => {
    if (!mediaReady || pendingResumePositionRef.current === null) return;
    const position = pendingResumePositionRef.current;
    pendingResumePositionRef.current = null;
    if (position > 0) {
      if (Math.abs(currentTimeRef.current - position) > 1) {
        videoRef.current?.setPositionAsync(position * 1000).catch(() => {});
      }
      currentTimeRef.current = position;
      setVideoPosition(position);
    }
  }, [mediaReady, currentTrackKey]);

  useEffect(() => {
    if (hydrated && currentPlayback) persistPlaybackState();
  }, [hydrated, currentTrackKey, isPlaying, isLooping, playPass, persistPlaybackState]);

  // Another screen asked for a video: it plays, whatever played before. From
  // Up next when that is in use (it is added there if it is not in it), else
  // from the Library. The pop-out gives the music back to this screen.
  const openRequestAddedRef = useRef<any>(null);
  useEffect(() => {
    const request = openRequest;
    if (!request || !hydrated || openRequestDoneRef.current === requestToken) return;
    const done = () => {
      openRequestDoneRef.current = requestToken;
      setStarted(true);
    };
    const start = (item: { queueId: string; url: string }, select: () => void) => {
      const key = trackKeyOf(item);
      const sameSong = started && key === currentTrackKey;
      // On the screen already, in its own player.
      const here = sameSong && !isThisPip;
      if (isThisPip) watchPip?.closePip?.();
      if (request.resumeAt !== null) {
        if (here && mediaReadyRef.current) {
          videoRef.current?.setPositionAsync(request.resumeAt * 1000).catch(() => {});
          currentTimeRef.current = request.resumeAt;
          setVideoPosition(request.resumeAt);
        } else {
          pendingResumePositionRef.current = request.resumeAt;
        }
      } else if (!sameSong) {
        pendingResumePositionRef.current = null;
      }
      // Another song: it does not start at the spot of the last one.
      if (!sameSong) currentTimeRef.current = 0;
      if (here) {
        setIsPlaying(request.autoplay);
      } else {
        trackIntentRef.current = { key, playing: request.autoplay };
        if (!sameSong) setPlayPass(1);
        select();
      }
      done();
    };

    const sameAs = (url: string) =>
      !!request.url && (url === request.url || savedCopies.get(url) === request.url);
    const byQueueId = request.queueId
      ? playQueue.findIndex((item) => item.queueId === request.queueId)
      : -1;
    const queueAt =
      byQueueId >= 0
        ? byQueueId
        : playQueue.findIndex(
            (item) => (!!request.videoId && item.videoId === request.videoId) || sameAs(item.url),
          );
    if (queueAt >= 0) {
      start(playQueue[queueAt], () => setQueueIndex(queueAt));
      return;
    }

    const video =
      allVideos.find((item) => !!request.url && item.url === request.url) ||
      allVideos.find((item) => !!request.videoId && item.id === request.videoId) ||
      (usingQueue ? undefined : allVideos.find((item) => sameAs(item.url)));
    const youtubePage = isYoutubeEntry(video?.url || request.url);
    if (youtubePage) {
      // A YouTube page is not a file that plays. The AI agent already started
      // its download: the song goes into Up next and plays from there.
      if (!PLAY_STORE) adoptYoutubeRef.current(video?.url || request.url, request.title, request.poster);
      done();
      return;
    }
    if (video) {
      if (usingQueue) {
        const item = videoToQueueItem(video);
        if (!item) {
          done();
          return;
        }
        setPlayQueue((prev) => [...prev, item]);
        start(item, () => setQueueIndex(playQueue.length));
        return;
      }
      const at = filteredVideos.findIndex((item) => item.id === video.id);
      if (at < 0) {
        // The Library shows only a part (a filter, a search): all of it, then.
        if (filter !== 'all' || libraryQuery) {
          setFilter('all');
          setLibraryQuery('');
        } else {
          done();
        }
        return;
      }
      start({ queueId: video.id, url: video.url }, () => setCurrentVideoIndex(at));
      return;
    }

    if (!request.url) {
      if (!libraryLoading) done();
      return;
    }
    // A link may be a video of the Library that has not loaded yet. A file on
    // the phone is known already.
    const online = /^https?:/i.test(request.url);
    if (online && libraryLoading) return;
    if (openRequestAddedRef.current === requestToken) {
      done();
      return;
    }
    openRequestAddedRef.current = requestToken;
    const added = normalizePlaylistItem({
      id: `agent-${Date.now()}`,
      url: request.url,
      title: request.title || 'Video',
      type: 'url',
      thumbnail: request.poster || '',
      online,
    });
    if (!added) {
      done();
      return;
    }
    // It is found in the Library the next time round.
    setCustomVideos((prev) =>
      prev.some((item) => item.url === added.url || item.id === added.id) ? prev : [...prev, added],
    );
  }, [
    openRequest,
    requestToken,
    hydrated,
    started,
    libraryLoading,
    allVideos,
    filteredVideos,
    playQueue,
    usingQueue,
    savedCopies,
    filter,
    libraryQuery,
    currentTrackKey,
    isThisPip,
    watchPip,
  ]);

  useEffect(() => {
    if (!isThisPip || !watchPip?.pip?.libraryVideoId) return;
    if (usingQueue) {
      const byQueueId = playQueue.findIndex(
        (item) => item.queueId === watchPip.pip?.libraryVideoId,
      );
      const qIdx =
        byQueueId >= 0
          ? byQueueId
          : playQueue.findIndex(
              (item) => !!watchPip.pip?.videoId && item.videoId === watchPip.pip.videoId,
            );
      if (qIdx >= 0 && qIdx !== queueIndex) setQueueIndex(qIdx);
    } else {
      const idx = filteredVideos.findIndex(
        (video) =>
          video.id === watchPip.pip?.libraryVideoId || video.id === watchPip.pip?.videoId,
      );
      if (idx >= 0 && idx !== currentVideoIndex) setCurrentVideoIndex(idx);
    }
    if (
      typeof watchPip.pip.playPass === 'number' &&
      watchPip.pip.playPass !== playPass
    ) {
      setPlayPass(clampPlayCount(watchPip.pip.playPass));
    }
  }, [
    isThisPip,
    watchPip?.pip?.libraryVideoId,
    watchPip?.pip?.videoId,
    watchPip?.pip?.playPass,
    usingQueue,
    playQueue,
    queueIndex,
    filteredVideos,
    currentVideoIndex,
    playPass,
  ]);

  useEffect(() => {
    if (!isThisPip) return;
    watchPip?.updatePip?.({ playlist: libraryPipPlaylist, playPass });
  }, [isThisPip, libraryPipPlaylist, playPass, watchPip]);

  // "Return here": this screen goes on where the pop-out is, playing or paused
  // as it is there.
  const restoreFromPip = useCallback(() => {
    const pipData = watchPip?.pip;
    if (!pipData) return;
    let target: { queueId: string; url: string } | null = null;
    if (usingQueue) {
      const byQueueId = playQueue.findIndex((item) => item.queueId === pipData.libraryVideoId);
      const qIdx =
        byQueueId >= 0
          ? byQueueId
          : playQueue.findIndex((item) => !!pipData.videoId && item.videoId === pipData.videoId);
      if (qIdx >= 0) {
        setQueueIndex(qIdx);
        target = playQueue[qIdx];
      }
    } else {
      const idx = filteredVideos.findIndex(
        (video) => video.id === pipData.videoId || video.id === pipData.libraryVideoId,
      );
      if (idx >= 0) {
        setCurrentVideoIndex(idx);
        target = { queueId: filteredVideos[idx].id, url: filteredVideos[idx].url };
      }
    }
    if (typeof pipData.playPass === 'number') setPlayPass(clampPlayCount(pipData.playPass));
    const position = Number(pipData.currentTime) || 0;
    trackIntentRef.current = {
      key: target ? trackKeyOf(target) : currentTrackKey,
      playing: pipData.playing !== false,
    };
    // Its spot is only this song's spot when it is the same song.
    pendingResumePositionRef.current = target && position > 0 ? position : null;
    watchPip.closePip();
  }, [watchPip, filteredVideos, playQueue, usingQueue, currentTrackKey]);

  const pipExtras = useCallback(
    () => ({
      looping: loopingRef.current,
      playlist: playlistPipRef.current,
      playPass,
      videoId: currentPlaybackRef.current?.videoId,
    }),
    [playPass],
  );

  const startLibraryPip = useCallback(
    (forcePlay = false) => {
      if (!watchPip?.startPip || !currentVideoRef.current || !canPlayCurrentRef.current) return false;
      const playback = currentPlaybackRef.current;
      const playing = forcePlay || isPlayingRef.current;
      const payload = buildLibraryPipPayloadFromVideo(
        currentTimeRef.current,
        playing,
        {
          libraryVideoId: playback?.queueId || currentVideoRef.current.id,
          videoUrl: currentVideoRef.current.url,
          title: currentVideoRef.current.title,
          thumbnail: currentVideoRef.current.thumbnail,
        },
      );
      if (!payload) return false;
      skipPipOnUnmount.current = true;
      setIsPlaying(false);
      watchPip.startPip({
        ...payload,
        playing: forcePlay ? true : payload.playing !== false,
        ...pipExtras(),
      });
      return true;
    },
    [watchPip, pipExtras],
  );

  const minimizeToPip = useCallback(() => {
    startLibraryPip(true);
  }, [startLibraryPip]);

  // Leaving the screen with music on moves it to the pop-out. Only leaving
  // does: this effect must not run again when one of its callbacks changes
  // (that runs its cleanup too), or a song starting its second time round would
  // pop out by itself.
  const refreshLibraryRef = useRef(refreshLibrary);
  refreshLibraryRef.current = refreshLibrary;
  const leaveScreenRef = useRef(() => {});
  leaveScreenRef.current = () => {
    if (skipPipOnUnmount.current || isThisPip) return;
    persistPlaybackState();
    startLibraryPip();
  };
  useFocusEffect(
    useCallback(() => {
      refreshLibraryRef.current();
      return () => leaveScreenRef.current();
    }, []),
  );

  const setPlaybackIndex = useCallback(
    (index: number, resetPass = true) => {
      if (resetPass) setPlayPass(1);
      if (playQueue.length > 0) setQueueIndex(index);
      else setCurrentVideoIndex(index);
    },
    [playQueue.length],
  );

  const replayCurrent = useCallback(async () => {
    wantPlayingRef.current = true;
    endedKeyRef.current = '';
    try {
      if (bgActiveRef.current && bgSoundRef.current) {
        currentTimeRef.current = 0;
        await bgSoundRef.current.setPositionAsync(0);
        await bgSoundRef.current.playAsync();
        setIsPlaying(true);
        return;
      }
      await videoRef.current?.setPositionAsync(0);
      // An iPhone stays paused at the end of a song: going back to the start
      // does not start it again (Android does by itself).
      await videoRef.current?.playAsync();
      setIsPlaying(true);
    } catch (_) {}
  }, []);

  const stopPlayback = useCallback(() => {
    wantPlayingRef.current = false;
    videoRef.current?.pauseAsync().catch(() => {});
    bgSoundRef.current?.pauseAsync().catch(() => {});
    setIsPlaying(false);
  }, []);

  // Fullscreen is another player on the screen: it goes on from the same spot,
  // and so does the small one afterwards.
  const holdSpotForNewPlayer = useCallback(() => {
    const position = currentTimeRef.current;
    if (position > 0) pendingResumePositionRef.current = position;
    mediaReadyRef.current = false;
    setMediaReady(false);
  }, []);

  const toggleFullscreen = useCallback(async () => {
    try {
      if (isFullscreen) {
        await ScreenOrientation.unlockAsync();
        holdSpotForNewPlayer();
        setIsFullscreen(false);
        return;
      }

      await ScreenOrientation.lockAsync(ScreenOrientation.OrientationLock.LANDSCAPE);
      holdSpotForNewPlayer();
      setIsFullscreen(true);
    } catch (error) {
      console.error('Unable to toggle video fullscreen:', error);
      await ScreenOrientation.unlockAsync().catch(() => {});
      if (isFullscreen) holdSpotForNewPlayer();
      setIsFullscreen(false);
      Alert.alert('Fullscreen unavailable', 'This device could not rotate the video to fullscreen.');
    }
  }, [isFullscreen, holdSpotForNewPlayer]);

  useEffect(() => {
    if (!isFullscreen) return undefined;
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      toggleFullscreen();
      return true;
    });
    return () => subscription.remove();
  }, [isFullscreen, toggleFullscreen]);

  useEffect(() => {
    return () => {
      ScreenOrientation.unlockAsync().catch(() => {});
      if (driftTimerRef.current) clearTimeout(driftTimerRef.current);
    };
  }, []);

  const handleVideoEnd = useCallback(() => {
    // It streamed to its end: from now on it plays from its file.
    if (heldUrlRef.current) setReleasedKey(trackKeyRef.current);
    // Sleep timer "end of this song".
    if (sleepTimerRef.current.mode === 'track') {
      setSleepTimer(SLEEP_OFF);
      stopPlayback();
      return;
    }
    if (repeatOne) {
      replayCurrent();
      return;
    }
    const item = currentPlaybackRef.current;
    const times = clampPlayCount(item?.playCount);
    if (playPass < times) {
      setPlayPass((prev) => prev + 1);
      replayCurrent();
      return;
    }
    if (playbackList.length <= 1) {
      if (isLooping) {
        setPlayPass(1);
        replayCurrent();
      } else {
        stopPlayback();
      }
      return;
    }
    const step = (canPlay: (item: QueueItem) => boolean) =>
      stepToPlayable(playbackList.length, playbackIndex, 1, isLooping, shuffleOrder, (index) =>
        canPlay(playbackList[index]),
      );
    let nextIndex = step(canPlayItem);
    // Nothing left to play but a song on its way: wait there, it starts when
    // it is on the phone.
    if (nextIndex < 0) nextIndex = step((item) => !!downloadOf(item)?.active);
    if (nextIndex < 0) {
      stopPlayback();
      return;
    }
    if (nextIndex === playbackIndex) {
      setPlayPass(1);
      replayCurrent();
      return;
    }
    setPlaybackIndex(nextIndex);
  }, [
    playPass,
    playbackList,
    playbackIndex,
    isLooping,
    repeatOne,
    shuffleOrder,
    canPlayItem,
    downloadOf,
    replayCurrent,
    stopPlayback,
    setPlaybackIndex,
  ]);

  // Sleep timer: playback pauses when it runs out (checked on a timer and on
  // every playback report, which keeps coming while the screen is off).
  const fireSleep = useCallback(() => {
    setSleepTimer(SLEEP_OFF);
    if (watchPip?.pip?.source === 'library' && watchPip.pip.videoUrl) {
      watchPip.updatePip?.({ playing: false });
    }
    stopPlayback();
  }, [stopPlayback, watchPip]);
  fireSleepRef.current = fireSleep;

  const [, setSleepTick] = useState(0);
  useEffect(() => {
    if (sleepTimer.mode !== 'time') return undefined;
    const timer = setTimeout(() => fireSleepRef.current(), Math.max(0, sleepTimer.endsAt - Date.now()));
    const tick = setInterval(() => setSleepTick((n) => n + 1), 1000);
    return () => {
      clearTimeout(timer);
      clearInterval(tick);
    };
  }, [sleepTimer]);

  const chooseSleepTimer = useCallback((value: string) => {
    if (value === 'off') setSleepTimer(SLEEP_OFF);
    else if (value === 'track') setSleepTimer({ mode: 'track', endsAt: 0 });
    else setSleepTimer({ mode: 'time', endsAt: Date.now() + Number(value) * 60 * 1000 });
  }, []);

  handleVideoEndRef.current = handleVideoEnd;

  const stopBackgroundSound = useCallback(async () => {
    const sound = bgSoundRef.current;
    bgSoundRef.current = null;
    bgActiveRef.current = false;
    return unloadPipBackgroundSound(sound);
  }, []);

  const startBackgroundSound = useCallback(async () => {
    const video = currentVideoRef.current;
    if (!video?.url || !canPlayCurrentRef.current) return;
    if (handingOffRef.current || !wantPlayingRef.current) return;
    handingOffRef.current = true;
    try {
      let positionMillis = Math.max(0, currentTimeRef.current * 1000);
      if (videoRef.current) {
        const status = await videoRef.current.getStatusAsync();
        if (status.isLoaded) {
          positionMillis = status.positionMillis || positionMillis;
          currentTimeRef.current = positionMillis / 1000;
        }
        await videoRef.current.pauseAsync();
        await videoRef.current.setIsMutedAsync(true);
      }
      if (bgSoundRef.current) {
        await unloadPipBackgroundSound(bgSoundRef.current);
        bgSoundRef.current = null;
      }
      // A YouTube page is no sound file: its stream is what plays.
      const uri = isYoutubeEntry(video.url) ? playableUriRef.current : video.url;
      if (!uri) throw new Error('Nothing to play in the background yet');
      const sound = await createPipBackgroundSound({
        uri,
        positionMillis,
        title: video.title,
        onEnded: () => handleVideoEndRef.current(),
      });
      bgSoundRef.current = sound;
      bgActiveRef.current = true;
    } catch (err) {
      console.warn('Media player background handoff failed', err);
      bgActiveRef.current = false;
      try {
        await videoRef.current?.setIsMutedAsync(false);
        if (wantPlayingRef.current) await videoRef.current?.playAsync();
      } catch (_) {}
    } finally {
      handingOffRef.current = false;
    }
  }, []);

  useEffect(() => {
    wantPlayingRef.current = isPlaying;
  }, [isPlaying]);

  useEffect(() => {
    const subscription = AppState.addEventListener('change', async (next: AppStateStatus) => {
      if (next !== 'active') persistPlaybackState();
      if (supportsNativeVideoBackgroundPlayback) return;
      if (isAppBackgrounded(next) && wantPlayingRef.current) {
        await startBackgroundSound();
        return;
      }
      if (next === 'active' && bgActiveRef.current) {
        const positionMillis = await stopBackgroundSound();
        currentTimeRef.current = positionMillis / 1000;
        try {
          if (positionMillis > 0) await videoRef.current?.setPositionAsync(positionMillis);
          await videoRef.current?.setIsMutedAsync(false);
          if (wantPlayingRef.current) await videoRef.current?.playAsync();
        } catch (_) {}
      }
    });
    return () => {
      subscription.remove();
      stopBackgroundSound();
    };
  }, [startBackgroundSound, stopBackgroundSound, persistPlaybackState]);

  useEffect(() => {
    if (!bgActiveRef.current || !wantPlayingRef.current) return;
    const restartForTrack = async () => {
      await stopBackgroundSound();
      await startBackgroundSound();
    };
    restartForTrack();
  }, [currentTrackKey, startBackgroundSound, stopBackgroundSound]);

  const switchLibraryPipByOffset = useCallback(
    (offset: number) => {
      const list = watchPip?.pip?.playlist;
      if (!watchPip?.updatePip || !Array.isArray(list) || list.length === 0) return;
      const currentId = watchPip.pip.libraryVideoId;
      const idx = Math.max(0, list.findIndex((item) => item.id === currentId));
      const next = list[(idx + offset + list.length) % list.length];
      if (!next) return;
      watchPip.updatePip({
        libraryVideoId: next.id,
        videoId: next.videoId,
        videoUrl: next.url,
        title: next.title,
        thumbnail: next.thumbnail || '',
        currentTime: 0,
        playing: true,
        playPass: 1,
      });
    },
    [watchPip],
  );

  // The buttons pass over songs that can't play yet; tapping one goes to it.
  const stepManually = useCallback(
    (step: 1 | -1) => {
      const next = stepToPlayable(playbackList.length, playbackIndex, step, true, shuffleOrder, (index) =>
        canPlayItem(playbackList[index]),
      );
      if (next >= 0 && next !== playbackIndex) setPlaybackIndex(next);
      else if (canPlayItem(playbackList[playbackIndex])) replayCurrent();
      else setPlaybackIndex(stepIndex(playbackList.length, playbackIndex, step, true, shuffleOrder));
    },
    [playbackList, playbackIndex, shuffleOrder, canPlayItem, setPlaybackIndex, replayCurrent],
  );

  const handlePrev = useCallback(() => {
    // Past the first seconds, "previous" goes back to the start of this song.
    if (!isThisPip && currentTimeRef.current > 3) {
      replayCurrent();
      return;
    }
    if (playbackList.length <= 1) {
      replayCurrent();
      return;
    }
    if (isThisPip) {
      switchLibraryPipByOffset(-1);
      return;
    }
    stepManually(-1);
  }, [playbackList.length, isThisPip, switchLibraryPipByOffset, stepManually, replayCurrent]);

  const handleNext = useCallback(() => {
    if (playbackList.length <= 1) {
      replayCurrent();
      return;
    }
    if (isThisPip) {
      switchLibraryPipByOffset(1);
      return;
    }
    stepManually(1);
  }, [playbackList.length, isThisPip, switchLibraryPipByOffset, stepManually, replayCurrent]);

  // A song is in Up next once. Adding it again plays it more times in a row
  // (its play count goes up, 2×, 3×, ...) instead of adding a second copy.
  const playQueueRef = useRef<QueueItem[]>([]);
  playQueueRef.current = playQueue;
  const addToPlayQueue = useCallback((video: PlaylistItem, playCount = MIN_PLAY_COUNT) => {
    const sameSong = (item: QueueItem) =>
      item.videoId === video?.id || (!!video?.url && item.url === video.url);
    const existing = playQueueRef.current.find(sameSong);
    if (existing) {
      const nextCount = clampPlayCount(clampPlayCount(existing.playCount) + playCount);
      const bumped = playQueueRef.current.map((item) =>
        item.queueId === existing.queueId ? { ...item, playCount: nextCount } : item,
      );
      // Several adds in one go ("Add all") see each other's changes.
      playQueueRef.current = bumped;
      setPlayQueue(bumped);
      return existing.queueId;
    }
    const item = videoToQueueItem(video, playCount);
    if (!item) return null;
    if (playQueueRef.current.length === 0) {
      setQueueIndex(0);
      setPlayPass(1);
    }
    const next = [...playQueueRef.current, item];
    playQueueRef.current = next;
    setPlayQueue(next);
    return item.queueId;
  }, []);

  // Songs already in Up next, by library id and by link, with their play count.
  const queuedCounts = useMemo(() => {
    const counts = new Map<string, number>();
    playQueue.forEach((item) => {
      const count = clampPlayCount(item.playCount);
      if (item.videoId) counts.set(`id:${item.videoId}`, count);
      if (item.url) counts.set(`url:${item.url}`, count);
    });
    return counts;
  }, [playQueue]);
  const queuedIds = useMemo(() => new Set(playQueue.map((item) => item.videoId)), [playQueue]);
  const queuedCountOf = (video: PlaylistItem) =>
    queuedCounts.get(`id:${video.id}`) || (video.url ? queuedCounts.get(`url:${video.url}`) : 0) || 0;

  const playVideoNow = useCallback((video: PlaylistItem) => {
    const existingIndex = playQueue.findIndex(
      (item) => item.videoId === video.id || (!!video.url && item.url === video.url),
    );
    let target: QueueItem | null = existingIndex >= 0 ? playQueue[existingIndex] : null;
    if (!target) {
      target = videoToQueueItem(video);
      if (!target) return;
      const appended = target;
      setPlayQueue((prev) => [...prev, appended]);
      setQueueIndex(playQueue.length);
    } else {
      setQueueIndex(existingIndex);
    }
    setPlayPass(1);
    setIsPlaying(true);
    if (isThisPip && watchPip?.updatePip) {
      watchPip.updatePip({
        libraryVideoId: target.queueId,
        videoId: target.videoId,
        videoUrl: target.url,
        title: target.title,
        thumbnail: target.thumbnail || '',
        currentTime: 0,
        playing: true,
        playPass: 1,
      });
    }
  }, [playQueue, isThisPip, watchPip]);

  const handlePlayWatchResult = useCallback((video: PlaylistItem) => {
    playVideoNow(video);
    setSearchQuery('');
    setActiveTab('queue');
  }, [playVideoNow]);

  const handleQueueWatchResult = useCallback((video: PlaylistItem) => {
    addToPlayQueue(video);
  }, [addToPlayQueue]);

  /** Puts a YouTube song in Up next and downloads it to the phone. */
  const queueYoutubeVideo = useCallback(
    (
      video: { youtubeId: string; title?: string; thumbnail?: string },
      how: { quality?: number; audioOnly?: boolean; postAsWatch?: boolean },
    ): BackgroundDownloadJob => {
      const audioOnly = !!how.audioOnly;
      const entry = youtubeEntry({ ...video, audioOnly });
      if (!entry) throw new Error('Could not add the video to the playlist.');
      const listed = playQueueRef.current.find(
        (item) =>
          isYoutubeEntry(item.url) &&
          extractYouTubeVideoId(item.url) === video.youtubeId &&
          wantsAudioOnly(item.url) === audioOnly,
      );
      if (!listed) addToPlayQueue(entry);
      const request = {
        url: listed?.url || entry.url,
        title: entry.title,
        thumbnail: entry.thumbnail,
        quality: how.quality || 1080,
        audioOnly,
        postAsWatch: !!how.postAsWatch,
      };
      // On its way already (started on the YouTube screen, or by the AI agent).
      const running = getBackgroundDownloadJobs().find(
        (job) =>
          job.source !== 'facebook' &&
          job.videoId === video.youtubeId &&
          job.audioOnly === audioOnly &&
          isBackgroundDownloadActive(job),
      );
      if (!running) return downloadYoutubeEntry(request);
      rememberPlayerDownload(request);
      followPlayerDownload(request.url, running.id);
      return running;
    },
    [addToPlayQueue],
  );

  /** Downloads a song that is in Up next but not on the phone (again). */
  const downloadQueuedSong = useCallback(
    async (item: { url: string; title: string; thumbnail?: string }) => {
      const youtubeId = PLAY_STORE ? null : extractYouTubeVideoId(item.url);
      if (!youtubeId) return;
      try {
        const asked = await pendingPlayerDownload(item.url);
        queueYoutubeVideo(
          { youtubeId, title: item.title, thumbnail: item.thumbnail },
          {
            quality: asked?.quality,
            audioOnly: wantsAudioOnly(item.url),
            postAsWatch: asked?.postAsWatch,
          },
        );
      } catch (error: any) {
        Alert.alert('Download failed', error?.message || 'Could not start YouTube download.');
      }
    },
    [queueYoutubeVideo],
  );

  // The AI agent started this download and opened the player for it.
  adoptYoutubeRef.current = (url, title, thumbnail) => {
    const youtubeId = extractYouTubeVideoId(url);
    if (!youtubeId) return;
    const job = getBackgroundDownloadJobs().find(
      (other) => other.source !== 'facebook' && other.videoId === youtubeId,
    );
    const entry = youtubeEntry({
      youtubeId,
      title: title || job?.title,
      thumbnail,
      audioOnly: !!job?.audioOnly,
    });
    if (!entry) return;
    const song = savedCopyOfYoutube(entry.url, savedVideos) || entry;
    if (!playQueueRef.current.some((item) => item.videoId === song.id || item.url === song.url)) {
      addToPlayQueue(song);
    }
    if (job && isBackgroundDownloadActive(job) && song === entry) {
      const { quality, audioOnly, postAsWatch } = job;
      rememberPlayerDownload({ url: entry.url, title: entry.title, quality, audioOnly, postAsWatch });
      followPlayerDownload(entry.url, job.id);
    }
    setActiveTab('queue');
  };

  // The download sheet: what is downloaded here is in Up next too.
  const startSheetDownload = useCallback(
    (options: StartBackgroundDownloadOptions) => {
      const youtubeId = extractYouTubeVideoId(options.url);
      if (!youtubeId) throw new Error('Open a YouTube video first');
      const audioOnly = !!options.audioOnly;
      const listed = playQueueRef.current.some((item) => {
        if (item.type === 'saved') {
          const file = savedVideos.find((video) => video.url === item.url);
          return (
            file?.youtubeId === youtubeId &&
            (mediaKindFromName(item.url) === 'audio') === audioOnly
          );
        }
        // Its Watch plays the file once that is here (savedCopies).
        return (
          !audioOnly &&
          watchVideos.some((video) => video.id === item.videoId && video.youtubeId === youtubeId)
        );
      });
      if (listed) return startBackgroundYoutubeDownload(options);
      return queueYoutubeVideo(
        { youtubeId, title: options.title, thumbnail: downloadTarget?.thumbnail },
        options,
      );
    },
    [queueYoutubeVideo, savedVideos, watchVideos, downloadTarget?.thumbnail],
  );

  // A YouTube song picked here plays without a connection: it goes into Up
  // next and is saved on the phone, whether it is on Watch already or not.
  const handleSelectYoutubeResult = useCallback((result: any) => {
    const youtubeId = result?.videoId || extractYouTubeVideoId(result?.url || '');
    if (!youtubeId) return;
    setSearchQuery('');
    setActiveTab('queue');
    const onPhone = savedVideos.find(
      (video) => video.youtubeId === youtubeId && mediaKindFromName(video.url) === 'video',
    );
    if (onPhone) {
      playVideoNow(onPhone);
      return;
    }
    const existingWatch =
      (result.localWatch?.videoUrl &&
        normalizePlaylistItem({
          id: `watch-${result.localWatch._id}`,
          sourceId: result.localWatch._id,
          url: result.localWatch.videoUrl,
          title: result.localWatch.caption || result.title,
          thumbnail: result.localWatch.thumbnail || result.thumbnail,
          type: 'watch',
          online: true,
          youtubeId: result.localWatch.youtubeId || youtubeId,
        })) ||
      watchVideos.find((video) => video.youtubeId === youtubeId);
    if (existingWatch) {
      // Plays at once from the server, while its file is being saved.
      playVideoNow(existingWatch);
      if (!savedCopies.has(existingWatch.url)) {
        keepWatchOnPhone({ ...existingWatch, watchId: existingWatch.sourceId });
      }
      return;
    }
    try {
      // Waits for its turn in the downloads queue, like every other download.
      const job = queueYoutubeVideo(
        { youtubeId, title: result.title, thumbnail: result.thumbnail },
        { quality: 1080, postAsWatch: true },
      );
      Alert.alert(
        job.status === 'waiting' ? 'Added to the queue' : 'Download started',
        job.status === 'waiting'
          ? 'Added to your playlist. It downloads when the one before it is done, and then plays without internet.'
          : `Added to your playlist. It is being saved on this phone, so it plays without internet${
              job.postAsWatch ? ', and posted to Watch' : ''
            }.`,
      );
    } catch (error: any) {
      Alert.alert('Download failed', error?.message || 'Could not start YouTube download.');
    }
  }, [playVideoNow, queueYoutubeVideo, savedCopies, savedVideos, watchVideos]);

  const updateQueuePlayCount = useCallback((queueId: string, nextCount: number) => {
    setPlayQueue((prev) =>
      prev.map((item) =>
        item.queueId === queueId ? { ...item, playCount: clampPlayCount(nextCount) } : item,
      ),
    );
  }, []);

  // Removing a song must not change the one playing: songs above it move the
  // index down by one. Removing the playing song moves on to the next.
  const removeFromPlayQueue = useCallback((queueId: string) => {
    const removedAt = playQueue.findIndex((item) => item.queueId === queueId);
    if (removedAt < 0) return;
    const left = playQueue.filter((item) => item.queueId !== queueId);
    setPlayQueue(left);
    const current = queueIndexRef.current;
    if (removedAt < current) {
      setQueueIndex(Math.max(0, current - 1));
      return;
    }
    if (removedAt !== current) return;
    setPlayPass(1);
    if (!left.length) {
      // Up next is empty: nothing starts by itself, the Library waits for a tap.
      skipTrackAutoplayRef.current = true;
      setIsPlaying(false);
      setQueueIndex(0);
      return;
    }
    // After the last song comes the first one.
    const nextAt = current < left.length ? current : 0;
    setQueueIndex(nextAt);
    // Paused stays paused.
    if (!isPlayingRef.current) {
      trackIntentRef.current = { key: trackKeyOf(left[nextAt]), playing: false };
    }
  }, [playQueue]);

  const clearPlayQueue = useCallback(() => {
    if (!playQueueRef.current.length) return;
    // Nothing starts by itself: the Library waits for a tap.
    skipTrackAutoplayRef.current = true;
    setIsPlaying(false);
    setPlayQueue([]);
    setQueueIndex(0);
    setPlayPass(1);
  }, []);

  const saveCurrentPlaylist = useCallback(async () => {
    const name = playlistName.trim();
    if (!name || playQueue.length === 0 || savingPlaylist) return;
    setSavingPlaylist(true);
    try {
      const saved = await saveNamedPlaylist(name, portableQueue(playQueue, savedVideos, watchVideos));
      if (saved) {
        setSavedPlaylists((prev) => [saved, ...prev.filter((item) => item._id !== saved._id)]);
        setPlaylistName('');
        // A video of this phone is not sent along: other phones do not have it.
        const onlyHere = playQueue.filter((item) => item.type === 'file').length;
        Alert.alert(
          'Playlist saved',
          onlyHere
            ? `"${saved.name}" is saved. ${
                onlyHere === 1 ? '1 video is' : `${onlyHere} videos are`
              } on this phone only and will not play on your other devices.`
            : `"${saved.name}" is available on your other devices.`,
        );
      }
    } catch (error: any) {
      Alert.alert('Could not save playlist', error?.response?.data?.error || 'Please try again.');
    } finally {
      setSavingPlaylist(false);
    }
  }, [playlistName, playQueue, savedVideos, watchVideos, savingPlaylist]);

  const loadNamedPlaylist = useCallback((playlist: SavedPlaylist) => {
    const items = (playlist.items || []).map(normalizeQueueItem).filter(Boolean) as QueueItem[];
    if (!items.length) return;
    setPlayQueue(items);
    setQueueIndex(0);
    setPlayPass(1);
  }, []);

  const removeNamedPlaylist = useCallback((playlist: SavedPlaylist) => {
    Alert.alert('Delete playlist?', `Remove "${playlist.name}" from your saved playlists?`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          try {
            await deleteNamedPlaylist(playlist._id);
            setSavedPlaylists((prev) => prev.filter((item) => item._id !== playlist._id));
          } catch (error: any) {
            Alert.alert('Could not delete playlist', error?.response?.data?.error || 'Please try again.');
          }
        },
      },
    ]);
  }, []);

  const applyQueueReorder = useCallback((fromIndex: number, toIndex: number) => {
    if (fromIndex === toIndex) return;
    setPlayQueue((prev) => {
      if (fromIndex < 0 || toIndex < 0 || fromIndex >= prev.length || toIndex >= prev.length) {
        return prev;
      }
      const next = [...prev];
      const [moved] = next.splice(fromIndex, 1);
      next.splice(toIndex, 0, moved);
      return next;
    });
    setQueueIndex((prev) => {
      if (prev === fromIndex) return toIndex;
      if (fromIndex < prev && toIndex >= prev) return prev - 1;
      if (fromIndex > prev && toIndex <= prev) return prev + 1;
      return prev;
    });
  }, []);

  const handleAddVideo = () => {
    const url = videoUrl.trim();
    if (!url) return;
    const youtubeId = !PLAY_STORE && isYoutubeEntry(url) ? extractYouTubeVideoId(url) : null;
    if (youtubeId) {
      try {
        queueYoutubeVideo({ youtubeId, title: videoTitle.trim() }, {});
        setVideoUrl('');
        setVideoTitle('');
      } catch (error: any) {
        Alert.alert('Download failed', error?.message || 'Could not start YouTube download.');
      }
      return;
    }
    const newVideo = normalizePlaylistItem({
      id: `custom-${Date.now()}`,
      url,
      title: videoTitle.trim() || `Video ${customVideos.length + 1}`,
      type: 'url',
      online: true,
    });
    if (!newVideo) return;
    setCustomVideos((prev) => [...prev, newVideo]);
    addToPlayQueue(newVideo);
    setFilter('all');
    setVideoUrl('');
    setVideoTitle('');
  };

  /** Puts chosen videos of this phone in the Library and in Up next, in that order. */
  const addPhoneVideos = (picked: PickedVideo[]) => {
    const ownTitle = picked.length === 1 ? videoTitle.trim() : '';
    const items = picked
      .map(({ id, url, name }) =>
        normalizePlaylistItem({
          id,
          url,
          title:
            ownTitle ||
            customVideos.find((video) => video.id === id)?.title ||
            titleFromFileName(name),
          type: 'file',
          // The phone draws the picture from the video itself.
          thumbnail: isVideo(url) ? url : '',
          online: false,
        }),
      )
      .filter(Boolean) as PlaylistItem[];
    if (!items.length) return;
    setCustomVideos((prev) => {
      const here = new Set(prev.map((video) => video.id));
      return [
        ...prev.map((video) => items.find((item) => item.id === video.id) || video),
        ...items.filter((item) => !here.has(item.id)),
      ];
    });
    items.forEach((item) => {
      // Up next has it already: once is enough here, and no 2×.
      const listed = playQueueRef.current.some(
        (other) => other.videoId === item.id || other.url === item.url,
      );
      if (!listed) addToPlayQueue(item);
    });
    setFilter('all');
    setVideoTitle('');
    setActiveTab('queue');
    toast.showSuccess(
      items.length === 1 ? 'Video added to Up next' : `${items.length} videos added to Up next`,
    );
  };

  const choosePhoneVideos = async () => {
    if (!PLAY_STORE) {
      setShowPhoneVideos(true);
      return;
    }
    if (addingVideos) return;
    // The phone copies them for us, which takes a while for long videos.
    setAddingVideos(true);
    try {
      const picked = await pickWithPhonePicker();
      if (picked) addPhoneVideos(picked);
    } catch (error) {
      console.warn('Video pick failed', error);
      toast.showError('Could not add the videos. Is there enough free space on this phone?');
    } finally {
      setAddingVideos(false);
    }
  };

  const handleRemoveVideo = (video: PlaylistItem) => {
    if (video.type === 'url' || video.type === 'file') {
      setCustomVideos((prev) => prev.filter((v) => v.id !== video.id));
    }
    if (video.type === 'file') deletePlayerVideo(video.url);
    setPlaylistOrder((prev) => {
      const next = prev.filter((id) => id !== video.id);
      savePlaylistOrder(next);
      return next;
    });
    // Same for the queue and the library list: keep the song playing.
    const queueBefore = playQueue
      .slice(0, queueIndexRef.current)
      .filter((item) => item.videoId === video.id).length;
    const left = playQueue.filter((item) => item.videoId !== video.id);
    if (left.length !== playQueue.length) {
      const wasCurrent = playQueue[queueIndexRef.current]?.videoId === video.id;
      setPlayQueue(left);
      let nextAt = Math.max(0, queueIndexRef.current - queueBefore);
      if (nextAt >= left.length) nextAt = 0;
      setQueueIndex(nextAt);
      if (wasCurrent) {
        setPlayPass(1);
        if (!left.length) {
          // Up next is empty: nothing starts by itself.
          skipTrackAutoplayRef.current = true;
          setIsPlaying(false);
        } else if (!isPlayingRef.current) {
          trackIntentRef.current = { key: trackKeyOf(left[nextAt]), playing: false };
        }
      }
    }
    const libraryAt = filteredVideos.findIndex((v) => v.id === video.id);
    if (libraryAt >= 0 && libraryAt < currentVideoIndexRef.current) {
      setCurrentVideoIndex((prev) => Math.max(0, prev - 1));
    }
  };

  const handlePlayVideo = (index: number) => {
    const video = filteredVideos[index];
    if (video && !PLAY_STORE && isYoutubeEntry(video.url)) {
      // Not on the phone yet: into Up next (once), and downloaded.
      downloadQueuedSong(video);
      setActiveTab('queue');
      return;
    }
    // Tapping a song plays it (from Up next, where it is added if needed);
    // the add button is for queueing it.
    if (usingQueue && video) {
      playVideoNow(video);
      return;
    }
    // The song that is on: a tap plays it.
    if (!usingQueue && !isThisPip && index === libraryIndex) {
      if (!isPlaying) togglePlayPause();
      return;
    }
    if (isThisPip && video && watchPip?.updatePip) {
      watchPip.updatePip({
        libraryVideoId: video.id,
        videoId: video.id,
        videoUrl: video.url,
        title: video.title,
        thumbnail: video.thumbnail || '',
        currentTime: 0,
        playing: true,
        playPass: 1,
      });
    }
    setPlayPass(1);
    setCurrentVideoIndex(index);
  };

  const handlePlayQueueItem = (index: number) => {
    const item = playQueue[index];
    if (!item) return;
    if (isYoutubeEntry(item.url) && !downloadOf(item)?.active) downloadQueuedSong(item);
    // It can't play yet: the music that is playing goes on until it can.
    const musicPlays = isThisPip || (isPlaying && canPlayCurrent);
    if (!canPlayItem(item) && musicPlays) return;
    // The song that is on: a tap plays it.
    if (!isThisPip && index === queueIndex) {
      if (!isPlaying) togglePlayPause();
      return;
    }
    setQueueIndex(index);
    setPlayPass(1);
    if (isThisPip && watchPip?.updatePip) {
      watchPip.updatePip({
        libraryVideoId: item.queueId,
        videoId: item.videoId,
        videoUrl: item.url,
        title: item.title,
        thumbnail: item.thumbnail || '',
        currentTime: 0,
        playing: true,
        playPass: 1,
      });
    }
  };

  const togglePlayPause = () => {
    if (isThisPip) {
      watchPip?.updatePip?.({ playing: watchPip.pip?.playing === false });
      return;
    }
    if (stageNote?.action) {
      stageNote.action();
      setIsPlaying(true);
      return;
    }
    if (!canPlayCurrent && stageNote && !stageNote.active) {
      // Its file is gone: the next song that can play.
      const next = stepToPlayable(playbackList.length, playbackIndex, 1, true, shuffleOrder, (index) =>
        canPlayItem(playbackList[index]),
      );
      if (next >= 0 && next !== playbackIndex) setPlaybackIndex(next);
      return;
    }
    // Stopped at the end of the list (repeat off): play starts it again.
    const atEnd = videoDuration > 0 && currentTimeRef.current >= videoDuration - 0.5;
    if (!isPlaying && atEnd) {
      setPlayPass(1);
      const first = shuffleOrder ? shuffleOrder[0] : 0;
      if (playbackList.length > 1 && first !== playbackIndex) {
        setPlaybackIndex(first);
        setIsPlaying(true);
      } else {
        replayCurrent();
      }
      return;
    }
    setIsPlaying((prev) => !prev);
  };

  const cycleRepeat = () => {
    // Off -> repeat playlist -> repeat this song -> off.
    if (repeatOne) {
      setPlayerSettings({ repeatOne: false });
      setRepeatPlaylist(false);
    } else if (isLooping) {
      setPlayerSettings({ repeatOne: true });
    } else {
      setRepeatPlaylist(true);
    }
  };

  const applyPlaylistReorder = (fromIndex: number, toIndex: number) => {
    if (sortMode !== 'custom' || fromIndex === toIndex) return;
    if (
      fromIndex < 0 ||
      toIndex < 0 ||
      fromIndex >= filteredVideos.length ||
      toIndex >= filteredVideos.length
    ) {
      return;
    }
    const visibleIds = filteredVideos.map((v) => v.id);
    const reorderedVisible = reorderPlaylistIds(visibleIds, fromIndex, toIndex);
    setPlaylistOrder((prev) => {
      const base = prev.length ? [...prev] : allVideos.map((v) => v.id);
      const visibleSet = new Set(visibleIds);
      const withoutVisible = base.filter((id) => !visibleSet.has(id));
      const firstVisibleIdx = base.findIndex((id) => visibleSet.has(id));
      const insertAt = firstVisibleIdx >= 0 ? firstVisibleIdx : withoutVisible.length;
      const next = [
        ...withoutVisible.slice(0, insertAt),
        ...reorderedVisible,
        ...withoutVisible.slice(insertAt),
      ];
      savePlaylistOrder(next);
      return next;
    });
    if (currentVideoIndex === fromIndex) setCurrentVideoIndex(toIndex);
    else if (fromIndex < currentVideoIndex && toIndex >= currentVideoIndex) {
      setCurrentVideoIndex((prev) => prev - 1);
    } else if (fromIndex > currentVideoIndex && toIndex <= currentVideoIndex) {
      setCurrentVideoIndex((prev) => prev + 1);
    }
  };

  // Why the current song does not play (yet), and what helps.
  const retryCurrent = useCallback(() => {
    const key = trackKeyRef.current;
    failedKeysRef.current.delete(key);
    // One try for one tap.
    reloadTriedRef.current = { key, position: currentTimeRef.current };
    setFailedKey('');
    setReloadKey((count) => count + 1);
    setIsPlaying(true);
  }, []);

  const stageNote = useMemo(() => {
    if (!currentVideo) return null;
    if (canPlayCurrent) {
      if (!failedKey || failedKey !== currentTrackKey) {
        // A YouTube song plays as a stream while its file is on the way.
        const saving = isYoutubeEntry(currentVideo.url) ? downloadOf(currentVideo) : null;
        if (!saving?.active) return null;
        return {
          text: saving.waiting
            ? 'Playing from YouTube. Its download waits for its turn.'
            : `Playing from YouTube · saving on this phone ${Math.round(saving.progress)}%`,
          active: true,
          action: null,
          actionLabel: '',
        };
      }
      const streamed = /^https?:/i.test(currentVideo.url) && !savedCopies.has(currentVideo.url);
      return {
        text: streamed
          ? 'Could not play this. Check your connection.'
          : 'This file could not be played.',
        active: false,
        action: retryCurrent,
        actionLabel: 'Try again',
      };
    }
    if (currentVideo.type === 'saved') {
      return { text: 'This file is no longer on this phone.', active: false, action: null, actionLabel: '' };
    }
    if (PLAY_STORE) {
      return { text: 'This link cannot be played here.', active: false, action: null, actionLabel: '' };
    }
    const download = downloadOf(currentVideo);
    if (download?.active) {
      return {
        text: download.waiting
          ? 'Waits for the download before it.'
          : `Saving on this phone · ${Math.round(download.progress)}%`,
        active: true,
        action: null,
        actionLabel: '',
      };
    }
    return {
      text: download?.error || 'Not on this phone yet.',
      active: false,
      action: () => {
        downloadQueuedSong(currentVideo);
      },
      actionLabel: download?.error ? 'Try again' : 'Download',
    };
  }, [
    currentVideo,
    canPlayCurrent,
    downloadOf,
    downloadQueuedSong,
    failedKey,
    currentTrackKey,
    savedCopies,
    retryCurrent,
  ]);
  // A song saved as sound only has no picture to show.
  const showArtwork =
    audioMode ||
    (!!currentVideo?.url &&
      (mediaKindFromName(currentVideo.url.split(/[?#]/)[0]) === 'audio' ||
        (isYoutubeEntry(currentVideo.url) && wantsAudioOnly(currentVideo.url))));

  const showSearchPanel = searchOpen && !!searchQuery.trim();

  const playerIsPlaying = isThisPip ? watchPip?.pip?.playing !== false : isPlaying;

  const formatTime = useCallback((seconds: number) => {
    if (!Number.isFinite(seconds) || seconds < 0) return '0:00';
    const mins = Math.floor(seconds / 60);
    const secs = Math.floor(seconds % 60);
    return `${mins}:${secs.toString().padStart(2, '0')}`;
  }, []);

  const handleSeekTo = useCallback(async (value: number) => {
    if (!videoRef.current || !Number.isFinite(value)) return;
    const safeValue = Math.max(0, Math.min(value, videoDuration || value));
    currentTimeRef.current = safeValue;
    endedKeyRef.current = '';
    setVideoPosition(safeValue);
    await videoRef.current.setPositionAsync(safeValue * 1000).catch(() => {});
  }, [videoDuration]);

  const skipBy = useCallback((seconds: number) => {
    if (isThisPip || videoDuration <= 0) return;
    const end = Math.max(0, videoDuration - 1);
    handleSeekTo(Math.max(0, Math.min(end, currentTimeRef.current + seconds)));
  }, [isThisPip, videoDuration, handleSeekTo]);

  const onScrubStart = useCallback(() => {
    scrubbingRef.current = true;
    setScrubValue(currentTimeRef.current);
  }, []);
  const onScrubChange = useCallback((value: number) => {
    if (scrubbingRef.current) setScrubValue(value);
  }, []);
  const onScrubEnd = useCallback(async (value: number) => {
    await handleSeekTo(value);
    scrubbingRef.current = false;
    setScrubValue(null);
  }, [handleSeekTo]);
  const shownPosition = scrubValue ?? videoPosition;
  const sleepLabel =
    sleepTimer.mode === 'track'
      ? 'End of song'
      : sleepTimer.mode === 'time'
        ? formatTime(Math.max(0, (sleepTimer.endsAt - Date.now()) / 1000))
        : 'Sleep';

  const stats = useMemo(
    () => ({
      watches: watchVideos.length,
      saved: savedVideos.length,
      custom: customVideos.length,
      total: allVideos.length,
    }),
    [watchVideos.length, savedVideos.length, customVideos.length, allVideos.length],
  );

  // Audio/video switched: the same track loads from its other source.
  useEffect(() => {
    mediaReadyRef.current = false;
    setMediaReady(false);
  }, [playableUri]);

  // The player could not play the song from anything there is. It is loaded
  // once more (a busy file, a connection that dropped; again only when it got
  // further since). Then it says so, and the next song plays: at once, with no
  // timer, so it also moves on with the screen off.
  trackFailedRef.current = () => {
    const key = currentTrackKey;
    if (!key || isThisPip) return;
    const tried = reloadTriedRef.current;
    const position = currentTimeRef.current;
    if (tried.key !== key || position > tried.position + 2) {
      reloadTriedRef.current = { key, position };
      setReloadKey((count) => count + 1);
      return;
    }
    failedKeysRef.current.add(key);
    setFailedKey(key);
    if (!isPlayingRef.current) return;
    const next =
      playbackList.length > 1
        ? stepToPlayable(playbackList.length, playbackIndex, 1, isLooping, shuffleOrder, (index) =>
            canPlayItem(playbackList[index]) &&
            !failedKeysRef.current.has(trackKeyOf(playbackList[index])),
          )
        : -1;
    if (next < 0 || next === playbackIndex) {
      stopPlayback();
      return;
    }
    // One message for a row of songs that fail (no connection).
    const now = Date.now();
    if (now - failToastAtRef.current > 8000) {
      failToastAtRef.current = now;
      toast?.showError?.(`Could not play "${currentVideo?.title || 'this one'}". Playing the next one.`);
    }
    setPlaybackIndex(next);
  };

  const nowPlaying = useNowPlaying(currentVideo?.title, currentVideo?.thumbnail, !!currentVideo);

  // The Music widget on the home screen: its buttons come here, and it shows
  // this list. Not while the pop-out plays it: that one takes them then.
  useMusicWidgetPlayer(
    hydrated && !isThisPip,
    {
      now: () => ({
        tracks: playbackList,
        index: playbackIndex,
        position: pendingResumePositionRef.current ?? currentTimeRef.current,
        playing: isPlaying,
      }),
      toggle: togglePlayPause,
      next: handleNext,
      prev: handlePrev,
    },
    currentTrackKey,
    isPlaying,
    playbackList,
  );
  const videoSource = useMemo(
    () => (playableUri ? { uri: playableUri } : undefined),
    [playableUri],
  );

  const onPlaybackStatusUpdate = useCallback((status: AVPlaybackStatus) => {
    if (status.hasError) {
      // A stream whose file arrived meanwhile goes on from that file.
      if (releaseHeldRef.current()) return;
      // Another source of the same song is tried first (its other copy, the
      // server); with none left, the song has failed.
      if (!onPlaybackError()) trackFailedRef.current();
      return;
    }
    if (!status.isLoaded) return;
    mediaReadyRef.current = true;
    setMediaReady(true);
    if (failedKeysRef.current.size) failedKeysRef.current.delete(currentTrackKey);
    const nextPos = (status.positionMillis || 0) / 1000;
    const nextDuration = (status.durationMillis || 0) / 1000;
    currentTimeRef.current = nextPos;
    if (!scrubbingRef.current) setVideoPosition(nextPos);
    if (nextDuration > 0) setVideoDuration(nextDuration);
    const now = Date.now();
    if (pendingResumePositionRef.current === null && now - lastPersistRef.current >= PERSIST_EVERY_MS) {
      lastPersistRef.current = now;
      persistPlaybackState();
      // The Music widget on the home screen follows, a few times a minute.
      musicWidgetMoved();
    }
    const sleep = sleepTimerRef.current;
    if (sleep.mode === 'time' && now >= sleep.endsAt) fireSleepRef.current();
    // Paused or started from outside the app (lock screen, headphones, a phone
    // call): the play button follows. Checked twice, a moment apart, and never
    // while loading or at the end of a song, where "not playing" is expected.
    const drifted =
      status.isPlaying !== isPlayingRef.current && !status.isBuffering && !scrubbingRef.current;
    if (!drifted) {
      if (driftTimerRef.current) clearTimeout(driftTimerRef.current);
      driftTimerRef.current = null;
    } else if (!driftTimerRef.current) {
      const readDrift = async (): Promise<boolean | null> => {
        const live = await videoRef.current?.getStatusAsync?.().catch(() => null);
        if (!live?.isLoaded) return null;
        const length = (live.durationMillis || 0) / 1000;
        if (length > 0 && (live.positionMillis || 0) / 1000 >= length - 0.5) return null;
        return live.isPlaying === isPlayingRef.current ? null : !!live.isPlaying;
      };
      driftTimerRef.current = setTimeout(async () => {
        const first = await readDrift();
        if (first !== null) {
          await new Promise((resolve) => setTimeout(resolve, 400));
          const second = await readDrift();
          if (second === first) setIsPlaying(second);
        }
        driftTimerRef.current = null;
      }, 600);
    }
    const reachedEnd =
      status.didJustFinish ||
      (status.isPlaying === false && nextDuration > 0 && nextPos >= nextDuration - 0.25);
    if (reachedEnd && endedKeyRef.current !== currentTrackKey) {
      endedKeyRef.current = currentTrackKey;
      handleVideoEndRef.current();
    }
  }, [currentTrackKey, persistPlaybackState, onPlaybackError]);

  const renderReorder = (
    index: number,
    length: number,
    onMove: (from: number, to: number) => void,
  ) => (
    <View style={styles.reorderCol}>
      <Pressable
        style={styles.reorderBtn}
        disabled={index === 0}
        onPress={() => onMove(index, index - 1)}
      >
        <Icon name="expand-less" size={16} color={index === 0 ? t.disabled : t.text} />
      </Pressable>
      <Pressable
        style={styles.reorderBtn}
        disabled={index === length - 1}
        onPress={() => onMove(index, index + 1)}
      >
        <Icon name="expand-more" size={16} color={index === length - 1 ? t.disabled : t.text} />
      </Pressable>
    </View>
  );

  // Where a player that is new on the screen starts: the spot the song was to
  // go on from, or where it is now (fullscreen and back).
  const mountAt = pendingResumePositionRef.current ?? currentTimeRef.current;
  // The video another screen asked for is still being looked for.
  const opening = hydrated && !started && !!openRequest;

  return (
    <SafeAreaView style={[styles.page, { backgroundColor: t.pageBg }]} edges={['left', 'right' ]}>
      <StatusBar barStyle={t.statusBar} />
      <KeyboardSafeView nested>
        <View style={styles.header}>
          <Pressable
            style={[styles.headerBtn, { backgroundColor: t.overlay }]}
            onPress={() => navigation.goBack()}
            hitSlop={6}
            accessibilityLabel="Go back"
          >
            <Icon name="arrow-back" size={22} color={t.text} />
          </Pressable>
          <View style={styles.headerCenter}>
            <Text style={[styles.headerTitle, { color: t.text }]}>Media</Text>
            <Text style={[styles.headerSubtitle, { color: t.muted }]} numberOfLines={1}>
              {stats.total} in library · {playQueue.length} up next
            </Text>
          </View>
          {currentYoutubeId ? (
            <Pressable
              style={[styles.headerBtn, { backgroundColor: t.overlay }]}
              onPress={() =>
                setDownloadTarget({
                  videoId: currentYoutubeId,
                  title: currentVideo?.title || 'YouTube video',
                  thumbnail: currentVideo?.thumbnail || undefined,
                })
              }
              accessibilityLabel="Download this YouTube video"
            >
              <Icon name="file-download" size={22} color={t.text} />
            </Pressable>
          ) : (
            <Pressable
              style={[styles.headerBtn, { backgroundColor: t.overlay }]}
              onPress={() => refreshLibrary({ showSpinner: true })}
              disabled={libraryLoading}
              accessibilityLabel="Refresh library"
            >
              {libraryLoading ? (
                <ActivityIndicator size="small" color={t.primary} />
              ) : (
                <Icon name="refresh" size={22} color={t.text} />
              )}
            </Pressable>
          )}
        </View>

        <View style={styles.searchWrap}>
          <View
            style={[
              styles.searchBar,
              {
                backgroundColor: t.inputBg,
                borderColor: showSearchPanel ? t.primary : 'transparent',
              },
            ]}
          >
            <Icon name="search" size={20} color={showSearchPanel ? t.primary : t.muted} />
            <VoiceTextInput
              wrapperStyle={styles.searchInputWrap}
              style={[styles.searchInput, { color: t.text }]}
              placeholder={PLAY_STORE ? 'Search Watches' : 'Search Watches & YouTube'}
              placeholderTextColor={t.placeholder}
              value={searchQuery}
              onChangeText={(text) => {
                setSearchQuery(text);
                setSearchOpen(true);
              }}
              onFocus={() => setSearchOpen(true)}
              returnKeyType="search"
              autoCorrect={false}
              rightAccessory={
                searchQuery ? (
                  <Pressable
                    hitSlop={8}
                    style={[styles.searchClear, { backgroundColor: t.chipBg }]}
                    onPress={() => setSearchQuery('')}
                    accessibilityLabel="Clear search"
                  >
                    <Icon name="close" size={14} color={t.muted} />
                  </Pressable>
                ) : undefined
              }
            />
          </View>
        </View>

        <View style={styles.body}>
          <ScrollView
            contentContainerStyle={styles.scroll}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
          >
            {libraryError ? (
              <View style={[styles.errorBanner, { backgroundColor: t.error + '1A' }]}>
                <Icon name="error-outline" size={16} color={t.error} />
                <Text style={[styles.errorText, { color: t.error }]}>{libraryError}</Text>
              </View>
            ) : null}

            {currentVideo ? (
              <View style={[styles.stage, { backgroundColor: t.surface, borderColor: t.border }]}>
                <View style={[styles.stageFrame, isFullscreen && styles.hiddenStageFrame]}>
                  {isThisPip ? (
                    <View style={[styles.pipPlaceholder, { backgroundColor: t.pageBgAlt }]}>
                      <Icon name="picture-in-picture-alt" size={32} color={t.muted} />
                      <Text style={[styles.pipPlaceholderText, { color: t.text }]}>Playing in pop-out mode</Text>
                      <Pressable style={[styles.pillBtn, { backgroundColor: t.primary }]} onPress={restoreFromPip}>
                        <Text style={[styles.pillBtnText, { color: t.ctaText }]}>Return here</Text>
                      </Pressable>
                    </View>
                  ) : (
                    <>
                      {/* One player for every track (no key per track): a new player
                          stops the background playback service, and Android does not
                          let it start again while the app is in the background. */}
                      {!isFullscreen ? <StageVideo
                        ref={(node) => {
                          videoRef.current = node;
                        }}
                        source={videoSource}
                        style={styles.video}
                        resizeMode={ResizeMode.CONTAIN}
                        shouldPlay={isPlaying && !bgActiveRef.current}
                        isLooping={false}
                        useNativeControls={false}
                        progressUpdateIntervalMillis={250}
                        rate={listening.rate}
                        posterSource={
                          currentVideo.thumbnail ? { uri: currentVideo.thumbnail } : undefined
                        }
                        onPlaybackStatusUpdate={onPlaybackStatusUpdate}
                        keepScreenOn={!showArtwork}
                        trackKey={currentTrackKey}
                        reloadKey={reloadKey}
                        startAt={mountAt}
                        nowPlaying={nowPlaying}
                      /> : null}
                      {showArtwork ? (
                        <PlayerArtwork
                          thumbnail={currentVideo.thumbnail}
                          loading={!mediaReady && (!stageNote || stageNote.active)}
                        />
                      ) : !isFullscreen && !mediaReady ? (
                        <View style={styles.cover} pointerEvents="none">
                          {currentVideo.thumbnail ? (
                            <Thumbnail uri={currentVideo.thumbnail} style={styles.coverImg} />
                          ) : null}
                          {!stageNote || stageNote.active ? (
                            <View style={styles.coverSpinner}>
                              <ActivityIndicator color="#fff" />
                            </View>
                          ) : null}
                        </View>
                      ) : null}
                      <View style={styles.stageBadges} pointerEvents="box-none">
                        <View style={styles.stageBadge}>
                          <Text style={styles.stageBadgeText}>{typeLabelOf(currentVideo)}</Text>
                        </View>
                        <PlayerModeSwitch mode={playerMode} />
                        {watchPip && !isThisPip && canPlayCurrent ? (
                          <Pressable style={styles.stageBadge} onPress={minimizeToPip} hitSlop={6}>
                            <Icon name="picture-in-picture-alt" size={13} color="#fff" />
                            <Text style={styles.stageBadgeText}>Pop out</Text>
                          </Pressable>
                        ) : null}
                      </View>
                    </>
                  )}
                </View>

                <View style={styles.stageBody}>
                  <Text style={[styles.stageTitle, { color: t.text }]} numberOfLines={2}>
                    {currentVideo.title}
                  </Text>
                  <Text style={[styles.stageMeta, { color: t.muted }]} numberOfLines={1}>
                    {isYoutubeEntry(currentVideo.url) ? typeLabelOf(currentVideo) : getSourceLabel(currentVideo)}
                    {savedCopies.has(currentVideo.url) ? ' · on this phone' : ''}
                    {' · '}
                    {usingQueue ? 'Up next' : 'Library'} {playbackIndex + 1}/{playbackList.length}
                    {currentPlayback?.playCount > 1
                      ? ` · Repeat ${playPass}/${clampPlayCount(currentPlayback.playCount)}`
                      : ''}
                  </Text>
                  {stageNote && !isThisPip ? (
                    <View style={[styles.stageNote, { backgroundColor: t.primarySoft }]}>
                      <Icon
                        name={stageNote.active ? 'file-download' : 'error-outline'}
                        size={18}
                        color={t.primary}
                      />
                      <Text style={[styles.stageNoteText, { color: t.text }]}>{stageNote.text}</Text>
                      {stageNote.action ? (
                        <Pressable
                          style={[styles.stageNoteBtn, { backgroundColor: t.primary }]}
                          onPress={stageNote.action}
                          hitSlop={6}
                        >
                          <Text style={[styles.stageNoteBtnText, { color: t.ctaText }]}>{stageNote.actionLabel}</Text>
                        </Pressable>
                      ) : null}
                    </View>
                  ) : null}

                  {!isThisPip ? (
                    <View style={styles.progressBlock}>
                      <Slider
                        style={styles.scrubSlider}
                        minimumValue={0}
                        maximumValue={Math.max(videoDuration, 1)}
                        value={Math.min(shownPosition, Math.max(videoDuration, 1))}
                        minimumTrackTintColor={t.primary}
                        maximumTrackTintColor={t.chipBorder}
                        thumbTintColor={t.primary}
                        disabled={videoDuration <= 0}
                        onSlidingStart={onScrubStart}
                        onValueChange={onScrubChange}
                        onSlidingComplete={onScrubEnd}
                        accessibilityLabel="Seek"
                      />
                      <View style={styles.timeRow}>
                        <Text style={[styles.timeText, styles.timeLabel, { color: scrubValue !== null ? t.primary : t.muted }]}>
                          {formatTime(shownPosition)}
                        </Text>
                        <View style={styles.skipRow}>
                          <Pressable
                            style={styles.skipBtn}
                            onPress={() => skipBy(-SKIP_SECONDS)}
                            disabled={videoDuration <= 0}
                            hitSlop={6}
                            accessibilityLabel={`Back ${SKIP_SECONDS} seconds`}
                          >
                            <Icon name="replay-10" size={22} color={videoDuration > 0 ? t.text : t.disabled} />
                          </Pressable>
                          <Pressable
                            style={styles.skipBtn}
                            onPress={() => skipBy(SKIP_SECONDS)}
                            disabled={videoDuration <= 0}
                            hitSlop={6}
                            accessibilityLabel={`Forward ${SKIP_SECONDS} seconds`}
                          >
                            <Icon name="forward-10" size={22} color={videoDuration > 0 ? t.text : t.disabled} />
                          </Pressable>
                        </View>
                        <Pressable
                          onPress={() => setShowRemaining((prev) => !prev)}
                          hitSlop={8}
                          accessibilityLabel={showRemaining ? 'Show song length' : 'Show time left'}
                        >
                          <Text style={[styles.timeText, styles.timeLabel, styles.timeRight, { color: t.muted }]}>
                            {showRemaining && videoDuration > 0
                              ? `-${formatTime(Math.max(0, videoDuration - shownPosition))}`
                              : formatTime(videoDuration)}
                          </Text>
                        </Pressable>
                      </View>
                    </View>
                  ) : null}

                  <View style={styles.transport}>
                    <Pressable
                      style={[styles.transportSide, playbackList.length <= 1 && styles.disabled]}
                      onPress={() => setPlayerSettings({ shuffle: !shuffleOn })}
                      disabled={playbackList.length <= 1}
                      accessibilityLabel={shuffleOn ? 'Shuffle on' : 'Shuffle off'}
                      accessibilityState={{ selected: shuffleOn }}
                    >
                      <Icon name="shuffle" size={22} color={shuffleOn ? t.primary : t.muted} />
                      {shuffleOn ? <View style={[styles.activeDot, { backgroundColor: t.primary }]} /> : null}
                    </Pressable>
                    <Pressable
                      style={[styles.transportBtn, playbackList.length <= 1 && styles.disabled]}
                      onPress={handlePrev}
                      disabled={playbackList.length <= 1}
                      accessibilityLabel="Previous"
                    >
                      <Icon name="skip-previous" size={32} color={t.text} />
                    </Pressable>
                    <Pressable
                      style={[styles.playBtn, { backgroundColor: t.primary }]}
                      onPress={togglePlayPause}
                      accessibilityLabel={playerIsPlaying ? 'Pause' : 'Play'}
                    >
                      <Icon name={playerIsPlaying ? 'pause' : 'play-arrow'} size={34} color={t.ctaText} />
                    </Pressable>
                    <Pressable
                      style={[styles.transportBtn, playbackList.length <= 1 && styles.disabled]}
                      onPress={handleNext}
                      disabled={playbackList.length <= 1}
                      accessibilityLabel="Next"
                    >
                      <Icon name="skip-next" size={32} color={t.text} />
                    </Pressable>
                    <Pressable
                      style={styles.transportSide}
                      onPress={cycleRepeat}
                      accessibilityLabel={
                        repeatOne ? 'Repeat this song' : isLooping ? 'Repeat playlist' : 'Repeat off'
                      }
                      accessibilityState={{ selected: repeatOne || isLooping }}
                    >
                      <Icon
                        name={repeatOne ? 'repeat-one' : 'repeat'}
                        size={22}
                        color={repeatOne || isLooping ? t.primary : t.muted}
                      />
                      {repeatOne || isLooping ? (
                        <View style={[styles.activeDot, { backgroundColor: t.primary }]} />
                      ) : null}
                    </Pressable>
                  </View>

                  <View style={[styles.actionRow, { borderTopColor: t.border }]}>
                    <Pressable
                      style={styles.actionItem}
                      onPress={() => setSheet('speed')}
                      disabled={isThisPip}
                      accessibilityLabel={`Playback speed ${formatRate(listening.rate)}`}
                    >
                      <Text
                        style={[
                          styles.rateBadge,
                          { color: listening.rate !== 1 ? t.primary : t.text, borderColor: listening.rate !== 1 ? t.primary : t.text },
                        ]}
                      >
                        {formatRate(listening.rate)}
                      </Text>
                      <Text style={[styles.actionLabel, { color: t.muted }]}>Speed</Text>
                    </Pressable>
                    <Pressable
                      style={styles.actionItem}
                      onPress={() => setSheet('sleep')}
                      accessibilityLabel={sleepTimer.mode === 'off' ? 'Sleep timer' : `Sleep timer ${sleepLabel}`}
                    >
                      <Icon name="bedtime" size={20} color={sleepTimer.mode !== 'off' ? t.primary : t.text} />
                      <Text
                        style={[styles.actionLabel, { color: sleepTimer.mode !== 'off' ? t.primary : t.muted }]}
                        numberOfLines={1}
                      >
                        {sleepLabel}
                      </Text>
                    </Pressable>
                    {watchPip && !isThisPip && canPlayCurrent ? (
                      <Pressable style={styles.actionItem} onPress={minimizeToPip}>
                        <Icon name="picture-in-picture-alt" size={20} color={t.text} />
                        <Text style={[styles.actionLabel, { color: t.muted }]}>Pop out</Text>
                      </Pressable>
                    ) : null}
                    {!showArtwork && !isThisPip && canPlayCurrent ? (
                      <Pressable style={styles.actionItem} onPress={toggleFullscreen} accessibilityLabel="Fullscreen">
                        <Icon name="fullscreen" size={20} color={t.text} />
                        <Text style={[styles.actionLabel, { color: t.muted }]}>Fullscreen</Text>
                      </Pressable>
                    ) : null}
                    {/* The equalizer needs Web Audio: only the web build has it. */}
                    {Platform.OS === 'web' ? (
                      <Pressable style={styles.actionItem} onPress={() => setShowEqualizerModal(true)}>
                        <Icon name="equalizer" size={20} color={t.text} />
                        <Text style={[styles.actionLabel, { color: t.muted }]}>Equalizer</Text>
                      </Pressable>
                    ) : null}
                    {/* The header already has Download (YouTube songs) or Refresh. */}
                    {currentYoutubeId ? (
                      <Pressable
                        style={styles.actionItem}
                        onPress={() => refreshLibrary({ showSpinner: true })}
                        disabled={libraryLoading}
                      >
                        {libraryLoading ? (
                          <ActivityIndicator size="small" color={t.text} />
                        ) : (
                          <Icon name="refresh" size={20} color={t.text} />
                        )}
                        <Text style={[styles.actionLabel, { color: t.muted }]}>Refresh</Text>
                      </Pressable>
                    ) : null}
                  </View>
                </View>

                {isFullscreen ? (
                  <Modal
                    visible
                    animationType="fade"
                    supportedOrientations={['landscape']}
                    onRequestClose={toggleFullscreen}
                  >
                  <View style={styles.fullscreenOverlay}>
                    <StageVideo
                      ref={(node) => {
                        videoRef.current = node;
                      }}
                      source={videoSource}
                      style={styles.fullscreenVideo}
                      resizeMode={ResizeMode.CONTAIN}
                      shouldPlay={isPlaying && !bgActiveRef.current}
                      isLooping={false}
                      useNativeControls={false}
                      progressUpdateIntervalMillis={250}
                      rate={listening.rate}
                      onPlaybackStatusUpdate={onPlaybackStatusUpdate}
                      keepScreenOn
                      trackKey={currentTrackKey}
                      reloadKey={reloadKey}
                      startAt={mountAt}
                      nowPlaying={nowPlaying}
                    />
                    <View style={styles.fullscreenTopBar}>
                      <Pressable style={styles.fullscreenIconBtn} onPress={toggleFullscreen} hitSlop={8}>
                        <Icon name="arrow-back" size={24} color="#fff" />
                      </Pressable>
                      <Text style={styles.fullscreenTitle} numberOfLines={1}>
                        {currentVideo.title}
                      </Text>
                      <Pressable style={styles.fullscreenIconBtn} onPress={toggleFullscreen} hitSlop={8}>
                        <Icon name="fullscreen-exit" size={23} color="#fff" />
                      </Pressable>
                    </View>
                    <View style={styles.fullscreenBottomBar}>
                      <View style={styles.timeRow}>
                        <Text style={styles.fullscreenTimeText}>{formatTime(shownPosition)}</Text>
                        <Text style={styles.fullscreenTimeText}>{formatTime(videoDuration)}</Text>
                      </View>
                      <Slider
                        style={styles.fullscreenScrubSlider}
                        minimumValue={0}
                        maximumValue={Math.max(videoDuration, 1)}
                        value={Math.min(shownPosition, Math.max(videoDuration, 1))}
                        minimumTrackTintColor={t.primary}
                        maximumTrackTintColor="rgba(255,255,255,0.35)"
                        thumbTintColor={t.primary}
                        disabled={videoDuration <= 0}
                        onSlidingStart={onScrubStart}
                        onValueChange={onScrubChange}
                        onSlidingComplete={onScrubEnd}
                      />
                      <View style={styles.fullscreenActions}>
                        <Pressable style={styles.fullscreenActionBtn} onPress={() => skipBy(-SKIP_SECONDS)} accessibilityLabel={`Back ${SKIP_SECONDS} seconds`}>
                          <Icon name="replay-10" size={26} color="#fff" />
                        </Pressable>
                        <Pressable style={styles.fullscreenActionBtn} onPress={handlePrev} disabled={playbackList.length <= 1}>
                          <Icon name="skip-previous" size={28} color={playbackList.length <= 1 ? '#777' : '#fff'} />
                        </Pressable>
                        <Pressable style={[styles.fullscreenPlayBtn, { backgroundColor: t.primary }]} onPress={togglePlayPause}>
                          <Icon name={playerIsPlaying ? 'pause' : 'play-arrow'} size={30} color={t.ctaText} />
                        </Pressable>
                        <Pressable style={styles.fullscreenActionBtn} onPress={handleNext} disabled={playbackList.length <= 1}>
                          <Icon name="skip-next" size={28} color={playbackList.length <= 1 ? '#777' : '#fff'} />
                        </Pressable>
                        <Pressable style={styles.fullscreenActionBtn} onPress={() => skipBy(SKIP_SECONDS)} accessibilityLabel={`Forward ${SKIP_SECONDS} seconds`}>
                          <Icon name="forward-10" size={26} color="#fff" />
                        </Pressable>
                      </View>
                    </View>
                  </View>
                  </Modal>
                ) : null}
              </View>
            ) : opening ? (
              <View style={[styles.emptyStage, { borderColor: t.border, backgroundColor: t.surface }]}>
                <ActivityIndicator color={t.primary} />
              </View>
            ) : (
              <View style={[styles.emptyStage, { borderColor: t.border, backgroundColor: t.surface }]}>
                <View style={[styles.emptyIconWrap, { backgroundColor: t.primarySoft }]}>
                  <Icon name="video-library" size={30} color={t.primary} />
                </View>
                <Text style={[styles.emptyTitle, { color: t.text }]}>Nothing playing yet</Text>
                <Text style={[styles.emptyHint, { color: t.muted }]}>
                  Search Watches{PLAY_STORE ? '' : ' or YouTube'} above, pick something from your library, or add a video link.
                </Text>
                <View style={styles.emptyActions}>
                  <Pressable
                    style={[styles.pillBtn, { backgroundColor: t.primary }]}
                    onPress={() => setActiveTab('library')}
                  >
                    <Text style={[styles.pillBtnText, { color: t.ctaText }]}>Browse library</Text>
                  </Pressable>
                  <Pressable
                    style={[styles.pillBtn, { backgroundColor: t.chipBg }]}
                    onPress={() => refreshLibrary({ showSpinner: true })}
                    disabled={libraryLoading}
                  >
                    <Text style={[styles.pillBtnText, { color: t.text }]}>
                      {libraryLoading ? 'Refreshing…' : 'Refresh'}
                    </Text>
                  </Pressable>
                </View>
              </View>
            )}

            <View style={[styles.tabs, { backgroundColor: t.overlay }]}>
              {TABS.map((tab) => {
                const active = activeTab === tab.id;
                const count =
                  tab.id === 'queue'
                    ? playQueue.length
                    : tab.id === 'library'
                      ? stats.total
                      : tab.id === 'saved'
                        ? savedPlaylists.length
                        : null;
                return (
                  <Pressable
                    key={tab.id}
                    style={[styles.tab, active && [styles.tabActive, { backgroundColor: t.surface }, t.chromeElevation]]}
                    onPress={() => setActiveTab(tab.id)}
                  >
                    <Icon name={tab.icon} size={16} color={active ? t.primary : t.muted} />
                    <Text
                      style={[styles.tabText, { color: active ? t.text : t.muted }, active && styles.tabTextActive]}
                      numberOfLines={1}
                    >
                      {tab.label}
                    </Text>
                    {count ? (
                      <Text style={[styles.tabCount, { color: active ? t.primary : t.tertiary }]}>{count}</Text>
                    ) : null}
                  </Pressable>
                );
              })}
            </View>

            {activeTab === 'queue' ? (
              <View style={[styles.card, { backgroundColor: t.surface, borderColor: t.border }]}>
                <View style={styles.cardHeader}>
                  <View style={{ flex: 1 }}>
                    <Text style={[styles.cardTitle, { color: t.text }]}>Up next</Text>
                    <Text style={[styles.cardSubtitle, { color: t.muted }]}>
                      Set how many times each video plays before moving on.
                    </Text>
                  </View>
                  {playQueue.length > 0 ? (
                    <Pressable style={[styles.ghostBtn, { borderColor: t.border }]} onPress={clearPlayQueue}>
                      <Icon name="clear-all" size={16} color={t.muted} />
                      <Text style={[styles.ghostBtnText, { color: t.muted }]}>Clear</Text>
                    </Pressable>
                  ) : null}
                </View>
                {playQueue.length > 0 ? (
                  playQueue.map((item, index) => {
                    const isCurrent = usingQueue && index === queueIndex;
                    const download = downloadOf(item);
                    const playable = canPlayItem(item);
                    return (
                      <Pressable
                        key={item.queueId}
                        style={[
                          styles.listItem,
                          isCurrent && { backgroundColor: t.primarySoft },
                        ]}
                        onPress={() => handlePlayQueueItem(index)}
                      >
                        {playQueue.length > 1
                          ? renderReorder(index, playQueue.length, applyQueueReorder)
                          : null}
                        <View style={[styles.thumb, { backgroundColor: t.chipBg }]}>
                          {item.thumbnail ? (
                            <Thumbnail uri={item.thumbnail} style={styles.coverImg} />
                          ) : (
                            <Icon name="movie" size={20} color={t.muted} />
                          )}
                          {isCurrent ? (
                            <View style={styles.thumbOverlay}>
                              <Icon
                                name={!playable ? 'file-download' : playerIsPlaying ? 'graphic-eq' : 'pause'}
                                size={20}
                                color="#fff"
                              />
                            </View>
                          ) : null}
                        </View>
                        <View style={styles.itemInfo}>
                          <Text
                            style={[styles.itemTitle, { color: isCurrent ? t.primary : t.text }]}
                            numberOfLines={2}
                          >
                            {item.title}
                          </Text>
                          <Text style={[styles.itemMeta, { color: t.muted }]}>
                            {!playable && item.type === 'saved'
                              ? 'No longer on this phone'
                              : !playable && !download
                                ? PLAY_STORE
                                  ? 'Cannot be played here'
                                  : 'Not on this phone yet · tap to download'
                                : isCurrent && playable
                                  ? `Now playing · ${playPass} of ${clampPlayCount(item.playCount)}`
                                  : `${typeLabelOf(item)}${
                                      savedCopies.has(item.url) ? ' · on this phone' : ''
                                    } · plays ${clampPlayCount(item.playCount)}×`}
                          </Text>
                          {download ? (
                            <View style={styles.downloadProgress}>
                              <View style={styles.downloadProgressHeader}>
                                <Text style={[styles.itemMeta, { color: t.primary, fontWeight: '700' }]}>
                                  {Math.round(download.progress)}%
                                </Text>
                                <Text
                                  style={[styles.itemMeta, { flex: 1, color: download.error ? t.error : t.muted }]}
                                  numberOfLines={1}
                                >
                                  {download.error || download.label}
                                </Text>
                              </View>
                              <View style={[styles.downloadTrack, { backgroundColor: t.chipBg }]}>
                                <View
                                  style={[
                                    styles.downloadFill,
                                    {
                                      width: `${Math.min(100, Math.max(0, download.progress))}%`,
                                      backgroundColor: download.error ? t.error : t.primary,
                                    },
                                  ]}
                                />
                              </View>
                            </View>
                          ) : null}
                        </View>
                        <View style={[styles.stepper, { borderColor: t.border }]}>
                          <Pressable
                            style={styles.stepperBtn}
                            disabled={item.playCount <= MIN_PLAY_COUNT}
                            onPress={() => updateQueuePlayCount(item.queueId, item.playCount - 1)}
                            hitSlop={4}
                            accessibilityLabel="Play fewer times"
                          >
                            <Icon name="remove" size={14} color={item.playCount <= MIN_PLAY_COUNT ? t.disabled : t.text} />
                          </Pressable>
                          <Text style={[styles.stepperValue, { color: t.text }]}>{item.playCount}×</Text>
                          <Pressable
                            style={styles.stepperBtn}
                            disabled={item.playCount >= MAX_PLAY_COUNT}
                            onPress={() => updateQueuePlayCount(item.queueId, item.playCount + 1)}
                            hitSlop={4}
                            accessibilityLabel="Play more times"
                          >
                            <Icon name="add" size={14} color={item.playCount >= MAX_PLAY_COUNT ? t.disabled : t.text} />
                          </Pressable>
                        </View>
                        <Pressable
                          style={styles.iconBtn}
                          onPress={() => removeFromPlayQueue(item.queueId)}
                          hitSlop={6}
                          accessibilityLabel="Remove from up next"
                        >
                          <Icon name="close" size={18} color={t.muted} />
                        </Pressable>
                      </Pressable>
                    );
                  })
                ) : (
                  <View style={styles.emptyList}>
                    <Icon name="queue-music" size={32} color={t.tertiary} />
                    <Text style={[styles.emptyListTitle, { color: t.text }]}>Your queue is empty</Text>
                    <Text style={[styles.hint, { color: t.tertiary }]}>
                      Search above, or add videos from your library or this phone.
                    </Text>
                    <View style={[styles.emptyActions, { marginTop: 10 }]}>
                      <Pressable
                        style={[styles.pillBtn, { backgroundColor: t.primarySoft }]}
                        onPress={() => setActiveTab('library')}
                      >
                        <Text style={[styles.pillBtnText, { color: t.primary }]}>Open library</Text>
                      </Pressable>
                      <Pressable
                        style={[styles.pillBtn, { backgroundColor: t.primarySoft }]}
                        onPress={choosePhoneVideos}
                        disabled={addingVideos}
                      >
                        <Text style={[styles.pillBtnText, { color: t.primary }]}>
                          {addingVideos ? 'Adding…' : 'From this phone'}
                        </Text>
                      </Pressable>
                    </View>
                  </View>
                )}
              </View>
            ) : null}

            {activeTab === 'saved' ? (
              <View style={[styles.card, { backgroundColor: t.surface, borderColor: t.border }]}>
                <View style={styles.cardHeader}>
                  <View style={{ flex: 1 }}>
                    <Text style={[styles.cardTitle, { color: t.text }]}>Saved playlists</Text>
                    <Text style={[styles.cardSubtitle, { color: t.muted }]}>
                      Synced across all your devices.
                    </Text>
                  </View>
                </View>
                {myProfileId ? (
                  <>
                    <View style={styles.playlistSaveForm}>
                      <TextInput
                        style={[styles.playlistNameInput, { color: t.text, backgroundColor: t.inputBg }]}
                        placeholder={playQueue.length ? 'Name this queue…' : 'Add videos to Up next first'}
                        placeholderTextColor={t.placeholder}
                        value={playlistName}
                        maxLength={120}
                        editable={playQueue.length > 0}
                        onChangeText={setPlaylistName}
                        onSubmitEditing={saveCurrentPlaylist}
                        returnKeyType="done"
                      />
                      <Pressable
                        style={[
                          styles.saveBtn,
                          { backgroundColor: t.primary },
                          (!playlistName.trim() || playQueue.length === 0) && styles.disabled,
                        ]}
                        disabled={!playlistName.trim() || playQueue.length === 0 || savingPlaylist}
                        onPress={saveCurrentPlaylist}
                      >
                        {savingPlaylist ? (
                          <ActivityIndicator size="small" color={t.ctaText} />
                        ) : (
                          <Text style={[styles.pillBtnText, { color: t.ctaText }]}>Save</Text>
                        )}
                      </Pressable>
                    </View>
                    {savedPlaylists.length > 0 ? savedPlaylists.map((playlist) => (
                      <Pressable
                        key={playlist._id}
                        style={[styles.savedPlaylistRow, { backgroundColor: t.listBg }]}
                        onPress={() => {
                          loadNamedPlaylist(playlist);
                          setActiveTab('queue');
                        }}
                      >
                        <View style={[styles.playlistIcon, { backgroundColor: t.primarySoft }]}>
                          <Icon name="playlist-play" size={22} color={t.primary} />
                        </View>
                        <View style={styles.itemInfo}>
                          <Text style={[styles.itemTitle, { color: t.text }]} numberOfLines={1}>{playlist.name}</Text>
                          <Text style={[styles.itemMeta, { color: t.muted }]}>
                            {playlist.items?.length || 0} videos · tap to load
                          </Text>
                        </View>
                        <Pressable
                          style={styles.iconBtn}
                          onPress={() => removeNamedPlaylist(playlist)}
                          hitSlop={6}
                          accessibilityLabel={`Delete ${playlist.name}`}
                        >
                          <Icon name="delete-outline" size={20} color={t.muted} />
                        </Pressable>
                      </Pressable>
                    )) : (
                      <View style={styles.emptyList}>
                        <Icon name="library-music" size={32} color={t.tertiary} />
                        <Text style={[styles.hint, { color: t.tertiary }]}>
                          No saved playlists yet. Name your current queue to save it.
                        </Text>
                      </View>
                    )}
                  </>
                ) : (
                  <Text style={[styles.hint, { color: t.tertiary }]}>Sign in to save playlists across devices.</Text>
                )}
              </View>
            ) : null}

            {activeTab === 'library' ? (
              <View style={[styles.card, { backgroundColor: t.surface, borderColor: t.border }]}>
                <View style={styles.cardHeader}>
                  <View style={{ flex: 1 }}>
                    <Text style={[styles.cardTitle, { color: t.text }]}>Library</Text>
                    <Text style={[styles.cardSubtitle, { color: t.muted }]}>
                      {stats.watches} watches · {stats.saved} saved · {stats.custom} custom
                    </Text>
                  </View>
                  {filteredVideos.length > 0 ? (
                    <Pressable
                      style={[styles.ghostBtn, { borderColor: t.border }]}
                      onPress={() => filteredVideos.forEach((video) => addToPlayQueue(video))}
                    >
                      <Icon
                        name={filteredVideos.every((video) => queuedCountOf(video) > 0) ? 'playlist-add-check' : 'playlist-add'}
                        size={16}
                        color={t.primary}
                      />
                      <Text style={[styles.ghostBtnText, { color: t.primary }]}>
                        {filteredVideos.every((video) => queuedCountOf(video) > 0) ? 'All added' : 'Add all'}
                      </Text>
                    </Pressable>
                  ) : null}
                </View>

                <View style={[styles.filterInputRow, { backgroundColor: t.inputBg }]}>
                  <Icon name="filter-list" size={18} color={t.muted} />
                  <TextInput
                    style={[styles.filterInput, { color: t.text }]}
                    placeholder="Filter your library"
                    placeholderTextColor={t.placeholder}
                    value={libraryQuery}
                    // The song that plays stays: searching only changes the list.
                    onChangeText={setLibraryQuery}
                    autoCorrect={false}
                  />
                  {libraryQuery ? (
                    <Pressable hitSlop={8} onPress={() => setLibraryQuery('')}>
                      <Icon name="close" size={16} color={t.muted} />
                    </Pressable>
                  ) : null}
                </View>

                <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.filters}>
                  {FILTER_OPTIONS.map((opt) => {
                    const active = filter === opt.id;
                    return (
                      <Pressable
                        key={opt.id}
                        style={[
                          styles.chip,
                          { backgroundColor: active ? t.primary : 'transparent', borderColor: active ? t.primary : t.border },
                        ]}
                        onPress={() => setFilter(opt.id)}
                      >
                        <Text style={[styles.chipText, { color: active ? t.ctaText : t.muted }, active && styles.chipTextActive]}>
                          {opt.label}
                        </Text>
                      </Pressable>
                    );
                  })}
                </ScrollView>

                <View style={styles.sortRow}>
                  <Text style={[styles.hint, { color: t.tertiary }]}>
                    {filteredVideos.length} video{filteredVideos.length === 1 ? '' : 's'}
                  </Text>
                  <Pressable
                    style={styles.sortBtn}
                    onPress={() => {
                      const idx = SORT_OPTIONS.findIndex((opt) => opt.id === sortMode);
                      setSortMode(SORT_OPTIONS[(idx + 1) % SORT_OPTIONS.length].id);
                    }}
                    accessibilityLabel="Change sort order"
                  >
                    <Icon name="sort" size={16} color={t.muted} />
                    <Text style={[styles.sortText, { color: t.muted }]}>
                      {SORT_OPTIONS.find((opt) => opt.id === sortMode)?.label}
                    </Text>
                  </Pressable>
                </View>

                {libraryLoading && filteredVideos.length === 0 ? (
                  <View style={styles.emptyList}>
                    <ActivityIndicator color={t.primary} />
                    <Text style={[styles.hint, { color: t.tertiary }]}>Loading your videos…</Text>
                  </View>
                ) : filteredVideos.length > 0 ? (
                  filteredVideos.map((video, index) => {
                    const isCurrent =
                      (!usingQueue && index === libraryIndex) ||
                      (usingQueue && currentPlayback?.videoId === video.id);
                    return (
                      <Pressable
                        key={video.id}
                        style={[styles.listItem, isCurrent && { backgroundColor: t.primarySoft }]}
                        onPress={() => handlePlayVideo(index)}
                      >
                        {sortMode === 'custom' && !libraryQuery.trim()
                          ? renderReorder(index, filteredVideos.length, applyPlaylistReorder)
                          : null}
                        <View style={[styles.thumbWide, { backgroundColor: t.chipBg }]}>
                          {video.thumbnail ? (
                            <Thumbnail uri={video.thumbnail} style={styles.coverImg} />
                          ) : (
                            <Icon name="movie" size={20} color={t.muted} />
                          )}
                          {isCurrent ? (
                            <View style={styles.thumbOverlay}>
                              <Icon name={playerIsPlaying ? 'graphic-eq' : 'pause'} size={20} color="#fff" />
                            </View>
                          ) : null}
                        </View>
                        <View style={styles.itemInfo}>
                          <Text
                            style={[styles.itemTitle, { color: isCurrent ? t.primary : t.text }]}
                            numberOfLines={2}
                          >
                            {video.title}
                          </Text>
                          <View style={styles.metaRow}>
                            <Icon
                              name={video.online && !savedCopies.has(video.url) ? 'cloud-queue' : 'phone-android'}
                              size={12}
                              color={t.tertiary}
                            />
                            <Text style={[styles.itemMeta, { color: t.muted, marginTop: 0 }]}>
                              {getSourceLabel(video)}
                              {savedCopies.has(video.url) ? ' · on this phone' : ''}
                            </Text>
                          </View>
                        </View>
                        <QueueAddButton
                          count={queuedCountOf(video)}
                          title={video.title}
                          onPress={() => addToPlayQueue(video)}
                        />
                        {(video.type === 'url' || video.type === 'file') && (
                          <Pressable
                            style={styles.iconBtn}
                            onPress={() => handleRemoveVideo(video)}
                            hitSlop={6}
                            accessibilityLabel="Remove from library"
                          >
                            <Icon name="close" size={18} color={t.muted} />
                          </Pressable>
                        )}
                      </Pressable>
                    );
                  })
                ) : (
                  <View style={styles.emptyList}>
                    <Icon name="search-off" size={32} color={t.tertiary} />
                    <Text style={[styles.emptyListTitle, { color: t.text }]}>No videos match</Text>
                    <Text style={[styles.hint, { color: t.tertiary }]}>
                      Try another filter, or search Watches{PLAY_STORE ? '' : ' & YouTube'} at the top.
                    </Text>
                  </View>
                )}
              </View>
            ) : null}

            {activeTab === 'add' ? (
              <View style={[styles.card, { backgroundColor: t.surface, borderColor: t.border }]}>
                <View style={styles.cardHeader}>
                  <View style={{ flex: 1 }}>
                    <Text style={[styles.cardTitle, { color: t.text }]}>Add videos</Text>
                    <Text style={[styles.cardSubtitle, { color: t.muted }]}>
                      Choose videos on this phone, or paste a direct link.
                    </Text>
                  </View>
                </View>
                <Pressable
                  style={[styles.uploadTile, { borderColor: t.border, backgroundColor: t.listBg }]}
                  onPress={choosePhoneVideos}
                  disabled={addingVideos}
                  accessibilityRole="button"
                >
                  <View style={[styles.emptyIconWrap, { backgroundColor: t.primarySoft, marginBottom: 0 }]}>
                    {addingVideos ? (
                      <ActivityIndicator color={t.primary} />
                    ) : (
                      <Icon name="video-library" size={24} color={t.primary} />
                    )}
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={[styles.itemTitle, { color: t.text }]}>Choose from this phone</Text>
                    <Text style={[styles.itemMeta, { color: t.muted }]}>
                      {addingVideos ? 'Adding your videos…' : 'Pick as many videos as you like'}
                    </Text>
                  </View>
                  <Icon name="chevron-right" size={22} color={t.muted} />
                </Pressable>
                <View style={styles.dividerRow}>
                  <View style={[styles.dividerLine, { backgroundColor: t.border }]} />
                  <Text style={[styles.hint, { color: t.tertiary }]}>or from a link</Text>
                  <View style={[styles.dividerLine, { backgroundColor: t.border }]} />
                </View>
                <Text style={[styles.inputLabel, { color: t.muted }]}>Video URL</Text>
                <VoiceTextInput
                  style={[styles.input, { backgroundColor: t.inputBg, color: t.text }]}
                  placeholder="https://example.com/video.mp4"
                  placeholderTextColor={t.placeholder}
                  value={videoUrl}
                  onChangeText={setVideoUrl}
                  autoCapitalize="none"
                  autoCorrect={false}
                  keyboardType="url"
                />
                <Text style={[styles.inputLabel, { color: t.muted }]}>Title (optional)</Text>
                <VoiceTextInput
                  style={[styles.input, { backgroundColor: t.inputBg, color: t.text }]}
                  placeholder="Give it a name"
                  placeholderTextColor={t.placeholder}
                  value={videoTitle}
                  onChangeText={setVideoTitle}
                />
                <Pressable
                  style={[styles.primaryBtn, { backgroundColor: t.primary }, !videoUrl.trim() && styles.disabled]}
                  disabled={!videoUrl.trim()}
                  onPress={() => {
                    handleAddVideo();
                    setActiveTab('queue');
                  }}
                >
                  <Icon name="add-link" size={18} color={t.ctaText} />
                  <Text style={[styles.primaryBtnText, { color: t.ctaText }]}>Add to Up next</Text>
                </Pressable>
              </View>
            ) : null}
          </ScrollView>

          {showSearchPanel ? (
            <>
              <Pressable
                style={[styles.searchBackdrop, { backgroundColor: t.isDarkMode ? 'rgba(0,0,0,0.5)' : 'rgba(0,0,0,0.25)' }]}
                onPress={() => setSearchOpen(false)}
                accessibilityLabel="Close search results"
              />
              <View
                style={[
                  styles.searchPanel,
                  { backgroundColor: t.surface, borderColor: t.border },
                  t.chromeElevation,
                ]}
              >
                <View style={SEARCH_SCOPES.length ? styles.scopeRow : null}>
                  {SEARCH_SCOPES.map((scope) => {
                    const active = searchScope === scope.id;
                    const count =
                      scope.id === 'watch'
                        ? watchResults.length
                        : scope.id === 'youtube'
                          ? youtubeResults.length
                          : watchResults.length + youtubeResults.length;
                    const loading =
                      scope.id === 'watch'
                        ? watchSearching
                        : scope.id === 'youtube'
                          ? youtubeSearching
                          : watchSearching || youtubeSearching;
                    return (
                      <Pressable
                        key={scope.id}
                        style={[
                          styles.scopeChip,
                          { backgroundColor: active ? t.primary : t.chipBg },
                        ]}
                        onPress={() => setSearchScope(scope.id)}
                      >
                        <Text style={[styles.scopeText, { color: active ? t.ctaText : t.text }]}>
                          {scope.label}
                        </Text>
                        {loading ? (
                          <ActivityIndicator size="small" color={active ? t.ctaText : t.muted} style={styles.scopeSpinner} />
                        ) : (
                          <Text style={[styles.scopeCount, { color: active ? t.ctaText : t.muted }]}>{count}</Text>
                        )}
                      </Pressable>
                    );
                  })}
                </View>

                <ScrollView
                  style={styles.searchScroll}
                  keyboardShouldPersistTaps="handled"
                  nestedScrollEnabled
                >
                  {searchScope !== 'youtube' ? (
                    <View style={styles.resultSection}>
                      <View style={styles.sectionHeader}>
                        <View style={[styles.sectionIcon, { backgroundColor: t.primarySoft }]}>
                          <Icon name="ondemand-video" size={14} color={t.primary} />
                        </View>
                        <Text style={[styles.sectionTitle, { color: t.text }]}>Watches</Text>
                        <Text style={[styles.sectionCaption, { color: t.tertiary }]}>on Connect</Text>
                        {watchSearching ? <ActivityIndicator size="small" color={t.primary} /> : null}
                      </View>
                      {watchSearchError && watchResults.length === 0 ? (
                        <Text style={[styles.resultNote, { color: t.error }]}>{watchSearchError}</Text>
                      ) : null}
                      {watchResults.map((video) => {
                        const author = watchAuthors[video.sourceId];
                        return (
                          <Pressable
                            key={`w-${video.id}`}
                            style={({ pressed }) => [styles.resultRow, pressed && { backgroundColor: t.overlay }]}
                            onPress={() => handlePlayWatchResult(video)}
                          >
                            <View style={[styles.resultThumb, { backgroundColor: t.chipBg }]}>
                              {video.thumbnail ? (
                                <Thumbnail uri={video.thumbnail} style={styles.coverImg} />
                              ) : (
                                <Icon name="movie" size={20} color={t.muted} />
                              )}
                              <View style={styles.resultPlayBadge}>
                                <Icon name="play-arrow" size={14} color="#fff" />
                              </View>
                            </View>
                            <View style={styles.itemInfo}>
                              <Text style={[styles.itemTitle, { color: t.text }]} numberOfLines={2}>
                                {video.title}
                              </Text>
                              <Text style={[styles.itemMeta, { color: t.muted }]} numberOfLines={1}>
                                {video.type === 'saved' ? 'Saved on this device' : author || 'Watch'}
                              </Text>
                            </View>
                            <QueueAddButton
                              count={queuedCountOf(video)}
                              title={video.title}
                              onPress={() => handleQueueWatchResult(video)}
                            />
                          </Pressable>
                        );
                      })}
                      {!watchSearching && !watchSearchError && watchResults.length === 0 ? (
                        <Text style={[styles.resultNote, { color: t.tertiary }]}>No Watches match “{searchQuery.trim()}”</Text>
                      ) : null}
                    </View>
                  ) : null}

                  {searchScope !== 'watch' && !PLAY_STORE ? (
                    <View style={[styles.resultSection, searchScope === 'all' && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: t.border }]}>
                      <View style={styles.sectionHeader}>
                        <View style={[styles.sectionIcon, { backgroundColor: 'rgba(255,0,0,0.12)' }]}>
                          <Icon name="smart-display" size={14} color="#FF0000" />
                        </View>
                        <Text style={[styles.sectionTitle, { color: t.text }]}>YouTube</Text>
                        <Text style={[styles.sectionCaption, { color: t.tertiary }]}>saved on this phone and on Watch</Text>
                        {youtubeSearching ? <ActivityIndicator size="small" color={t.primary} /> : null}
                      </View>
                      {youtubeSearchError ? (
                        <Text style={[styles.resultNote, { color: t.error }]}>{youtubeSearchError}</Text>
                      ) : null}
                      {youtubeResults.map((result) => (
                        <Pressable
                          key={`y-${result.videoId}`}
                          style={({ pressed }) => [styles.resultRow, pressed && { backgroundColor: t.overlay }]}
                          onPress={() => handleSelectYoutubeResult(result)}
                        >
                          <View style={[styles.resultThumb, { backgroundColor: t.chipBg }]}>
                            {result.thumbnail ? (
                              <Image source={{ uri: result.thumbnail }} style={styles.coverImg} />
                            ) : null}
                          </View>
                          <View style={styles.itemInfo}>
                            <Text style={[styles.itemTitle, { color: t.text }]} numberOfLines={2}>{result.title}</Text>
                            <View style={styles.metaRow}>
                              {result.localWatch ? (
                                <View style={[styles.inWatchBadge, { backgroundColor: t.success + '26' }]}>
                                  <Icon name="check" size={10} color={t.success} />
                                  <Text style={[styles.inWatchText, { color: t.success }]}>In Watch</Text>
                                </View>
                              ) : null}
                              <Text style={[styles.itemMeta, { color: t.muted, marginTop: 0, flexShrink: 1 }]} numberOfLines={1}>
                                {result.channelTitle}
                              </Text>
                            </View>
                          </View>
                          <Pressable
                            hitSlop={6}
                            style={[styles.roundBtn, { backgroundColor: t.chipBg }]}
                            onPress={() =>
                              setDownloadTarget({
                                videoId: result.videoId,
                                title: result.title || 'YouTube video',
                                thumbnail: result.thumbnail,
                              })
                            }
                            accessibilityLabel={`Download ${result.title || 'video'}`}
                          >
                            <Icon name="file-download" size={18} color={t.text} />
                          </Pressable>
                        </Pressable>
                      ))}
                      {!youtubeSearching && !youtubeSearchError && youtubeResults.length === 0 ? (
                        <Text style={[styles.resultNote, { color: t.tertiary }]}>No YouTube results</Text>
                      ) : null}
                    </View>
                  ) : null}
                </ScrollView>
              </View>
            </>
          ) : null}
        </View>
      </KeyboardSafeView>
      <YoutubeDownloadBanner jobs={backgroundDownloads} />
      <YoutubeDownloadSheet
        visible={!!downloadTarget}
        onClose={() => setDownloadTarget(null)}
        videoId={downloadTarget?.videoId || null}
        title={downloadTarget?.title}
        thumbnail={downloadTarget?.thumbnail}
        startDownload={startSheetDownload}
      />
      <PhoneVideoPicker
        visible={showPhoneVideos}
        onClose={() => setShowPhoneVideos(false)}
        onAdd={addPhoneVideos}
        addedIds={queuedIds}
      />
      <EqualizerModal
        visible={showEqualizerModal}
        onClose={() => setShowEqualizerModal(false)}
        state={equalizer.state}
        presets={equalizer.presets}
        onStateUpdate={equalizer.updateState}
        onLoadPreset={equalizer.loadPreset}
        onResetToDefaults={equalizer.resetToDefaults}
        isSupported={equalizer.isSupported}
        theme={{
          text: t.text,
          muted: t.muted,
          background: t.pageBgAlt,
          surface: t.surface,
          primary: t.primary,
          border: t.border,
          overlay: t.overlay,
        }}
      />
      <PlayerOptionSheet
        visible={sheet === 'speed'}
        title="Playback speed"
        subtitle="Songs keep their pitch."
        options={SPEED_OPTIONS}
        selected={listening.rate}
        onSelect={(rate) => setPlayerSettings({ rate })}
        onClose={() => setSheet('none')}
      />
      <PlayerOptionSheet
        visible={sheet === 'sleep'}
        title="Sleep timer"
        subtitle={
          sleepTimer.mode === 'time'
            ? `Pauses in ${sleepLabel}.`
            : sleepTimer.mode === 'track'
              ? 'Pauses when this song ends.'
              : 'Pause the music after a while.'
        }
        options={SLEEP_OPTIONS}
        selected={sleepTimer.mode === 'off' ? 'off' : sleepTimer.mode === 'track' ? 'track' : ''}
        onSelect={chooseSleepTimer}
        onClose={() => setSheet('none')}
      />
    </SafeAreaView>
  );
};

/**
 * "Add to Up next" button. Once the song is in Up next it shows a check and
 * "Added" (with "2×" etc. when it plays more than once); pressing it again
 * makes it play one more time.
 */
function QueueAddButton({ count, title, onPress }: { count: number; title: string; onPress: () => void }) {
  const t = useWatchTokens();
  const added = count > 0;
  return (
    <Pressable
      style={[
        added ? styles.addedBtn : styles.roundBtn,
        { backgroundColor: added ? t.primary : t.primarySoft },
      ]}
      onPress={onPress}
      hitSlop={6}
      accessibilityLabel={
        added
          ? `${title} is in Up next${count > 1 ? `, plays ${count} times` : ''}. Add it to play once more`
          : `Add ${title} to Up next`
      }
    >
      <Icon name={added ? 'playlist-add-check' : 'playlist-add'} size={18} color={added ? t.ctaText : t.primary} />
      {added ? (
        <Text style={[styles.addedText, { color: t.ctaText }]}>{count > 1 ? `${count}×` : 'Added'}</Text>
      ) : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 16,
    paddingTop: 8,
    paddingBottom: 10,
  },
  headerBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerCenter: { flex: 1, minWidth: 0 },
  headerTitle: { fontSize: 22, fontWeight: '800', letterSpacing: -0.3 },
  headerSubtitle: { fontSize: 12, marginTop: 1 },
  searchWrap: { paddingHorizontal: 16, paddingBottom: 12 },
  searchBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderRadius: 14,
    borderWidth: 1.5,
    paddingLeft: 12,
    paddingRight: 4,
    minHeight: 48,
  },
  searchInputWrap: { flex: 1 },
  searchInput: { fontSize: 15, paddingVertical: 10 },
  searchClear: {
    width: 22,
    height: 22,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 6,
  },
  body: { flex: 1 },
  searchBackdrop: { ...StyleSheet.absoluteFill },
  searchPanel: {
    position: 'absolute',
    top: 0,
    left: 12,
    right: 12,
    maxHeight: '88%',
    borderRadius: 18,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
  },
  scopeRow: { flexDirection: 'row', gap: 8, padding: 12, paddingBottom: 8 },
  scopeChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    height: 32,
    borderRadius: 16,
  },
  scopeText: { fontSize: 13, fontWeight: '600' },
  scopeCount: { fontSize: 12, fontWeight: '600', opacity: 0.85 },
  scopeSpinner: { transform: [{ scale: 0.7 }], width: 14, height: 14 },
  searchScroll: { flexGrow: 0 },
  resultSection: { paddingHorizontal: 8, paddingVertical: 6 },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 6,
    paddingVertical: 8,
  },
  sectionIcon: {
    width: 24,
    height: 24,
    borderRadius: 7,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sectionTitle: { fontSize: 14, fontWeight: '700' },
  sectionCaption: { flex: 1, fontSize: 12 },
  resultRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 6,
    paddingVertical: 7,
    borderRadius: 12,
  },
  resultThumb: {
    width: 104,
    height: 58,
    borderRadius: 10,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },
  resultPlayBadge: {
    position: 'absolute',
    right: 5,
    bottom: 5,
    width: 20,
    height: 20,
    borderRadius: 10,
    backgroundColor: 'rgba(0,0,0,0.6)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  resultNote: { fontSize: 13, paddingHorizontal: 6, paddingVertical: 10 },
  inWatchBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderRadius: 6,
  },
  inWatchText: { fontSize: 10, fontWeight: '700' },
  scroll: { paddingHorizontal: 16, paddingBottom: 110, gap: 14 },
  errorBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 12,
  },
  errorText: { flex: 1, fontSize: 13 },
  downloadProgress: { gap: 4, marginTop: 6 },
  downloadProgressHeader: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  downloadTrack: { height: 4, borderRadius: 99, overflow: 'hidden' },
  downloadFill: { height: '100%', borderRadius: 99 },
  stage: {
    borderRadius: 20,
    overflow: 'hidden',
    borderWidth: StyleSheet.hairlineWidth,
  },
  stageFrame: { width: '100%', aspectRatio: 16 / 9, backgroundColor: '#000', position: 'relative' },
  hiddenStageFrame: { opacity: 0 },
  video: { width: '100%', height: '100%', backgroundColor: '#000' },
  stageBadges: {
    position: 'absolute',
    top: 10,
    left: 10,
    right: 10,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  stageBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 999,
    backgroundColor: 'rgba(0,0,0,0.55)',
  },
  stageBadgeText: { color: '#fff', fontSize: 11, fontWeight: '700' },
  stageBody: { paddingHorizontal: 16, paddingTop: 14 },
  stageTitle: { fontSize: 17, fontWeight: '700', lineHeight: 22 },
  stageMeta: { fontSize: 12, marginTop: 4 },
  stageNote: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 10,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  stageNoteText: { flex: 1, fontSize: 13, lineHeight: 18 },
  stageNoteBtn: { borderRadius: 999, paddingHorizontal: 14, paddingVertical: 6 },
  stageNoteBtnText: { fontSize: 12, fontWeight: '700' },
  progressBlock: { marginTop: 8, marginHorizontal: -8 },
  scrubSlider: { width: '100%', height: 30 },
  timeRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 8 },
  timeText: { fontSize: 11, fontWeight: '600', fontVariant: ['tabular-nums'] },
  timeLabel: { minWidth: 48 },
  timeRight: { textAlign: 'right' },
  skipRow: { flexDirection: 'row', alignItems: 'center', gap: 18 },
  skipBtn: { width: 34, height: 30, alignItems: 'center', justifyContent: 'center' },
  rateBadge: {
    fontSize: 11,
    fontWeight: '800',
    borderWidth: 1.5,
    borderRadius: 6,
    paddingHorizontal: 4,
    minWidth: 30,
    textAlign: 'center',
    fontVariant: ['tabular-nums'],
  },
  transport: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 10,
  },
  transportSide: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  transportBtn: { width: 52, height: 52, alignItems: 'center', justifyContent: 'center' },
  playBtn: {
    width: 64,
    height: 64,
    borderRadius: 32,
    alignItems: 'center',
    justifyContent: 'center',
  },
  activeDot: { position: 'absolute', bottom: 6, width: 4, height: 4, borderRadius: 2 },
  actionRow: {
    flexDirection: 'row',
    justifyContent: 'space-around',
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingVertical: 10,
  },
  actionItem: { alignItems: 'center', justifyContent: 'center', gap: 4, minWidth: 60, paddingVertical: 2 },
  actionLabel: { fontSize: 11, fontWeight: '500' },
  disabled: { opacity: 0.35 },
  fullscreenOverlay: {
    flex: 1,
    backgroundColor: '#000',
    justifyContent: 'space-between',
  },
  fullscreenVideo: {
    ...StyleSheet.absoluteFill,
    backgroundColor: '#000',
  },
  fullscreenTopBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 16,
    paddingTop: 12,
    paddingBottom: 20,
    backgroundColor: 'rgba(0,0,0,0.62)',
    zIndex: 2,
  },
  fullscreenTitle: {
    flex: 1,
    color: '#fff',
    fontSize: 16,
    fontWeight: '700',
  },
  fullscreenIconBtn: {
    width: 42,
    height: 42,
    borderRadius: 21,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(0,0,0,0.5)',
  },
  fullscreenBottomBar: {
    paddingHorizontal: 20,
    paddingTop: 12,
    paddingBottom: 18,
    backgroundColor: 'rgba(0,0,0,0.7)',
    zIndex: 2,
  },
  fullscreenTimeText: {
    color: '#fff',
    fontSize: 12,
    fontWeight: '600',
  },
  fullscreenScrubSlider: { width: '100%', height: 32 },
  fullscreenActions: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 28,
    marginTop: 8,
  },
  fullscreenActionBtn: {
    width: 48,
    height: 48,
    borderRadius: 24,
    alignItems: 'center',
    justifyContent: 'center',
  },
  fullscreenPlayBtn: {
    width: 58,
    height: 58,
    borderRadius: 29,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cover: {
    ...StyleSheet.absoluteFill,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#000',
  },
  coverSpinner: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center' },
  coverImg: { ...StyleSheet.absoluteFill, width: '100%', height: '100%' },
  pipPlaceholder: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
  },
  pipPlaceholderText: { fontSize: 14, fontWeight: '600' },
  pillBtn: {
    borderRadius: 999,
    paddingHorizontal: 18,
    paddingVertical: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pillBtnText: { fontSize: 14, fontWeight: '700' },
  emptyStage: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 20,
    paddingVertical: 32,
    paddingHorizontal: 24,
    alignItems: 'center',
  },
  emptyIconWrap: {
    width: 56,
    height: 56,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 14,
  },
  emptyTitle: { fontSize: 18, fontWeight: '700' },
  emptyHint: { textAlign: 'center', marginTop: 6, marginBottom: 18, fontSize: 13, lineHeight: 19 },
  emptyActions: { flexDirection: 'row', gap: 10 },
  tabs: { flexDirection: 'row', borderRadius: 14, padding: 4, gap: 4 },
  tab: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    paddingVertical: 9,
    borderRadius: 10,
  },
  tabActive: {},
  tabText: { fontSize: 12, fontWeight: '600', flexShrink: 1 },
  tabTextActive: { fontWeight: '700' },
  tabCount: { fontSize: 11, fontWeight: '700' },
  card: {
    borderRadius: 20,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 14,
    gap: 8,
  },
  cardHeader: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 4 },
  cardTitle: { fontSize: 17, fontWeight: '700' },
  cardSubtitle: { fontSize: 12, marginTop: 2 },
  ghostBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  ghostBtnText: { fontSize: 12, fontWeight: '700' },
  hint: { fontSize: 12, textAlign: 'center' },
  playlistSaveForm: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  playlistNameInput: {
    flex: 1,
    height: 44,
    borderRadius: 12,
    paddingHorizontal: 12,
    fontSize: 14,
  },
  saveBtn: {
    height: 44,
    minWidth: 72,
    borderRadius: 12,
    paddingHorizontal: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  savedPlaylistRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    borderRadius: 14,
    padding: 10,
  },
  playlistIcon: {
    width: 42,
    height: 42,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  listItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 8,
    paddingHorizontal: 6,
    borderRadius: 14,
  },
  thumb: {
    width: 56,
    height: 56,
    borderRadius: 10,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },
  thumbWide: {
    width: 88,
    height: 50,
    borderRadius: 10,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },
  thumbOverlay: {
    ...StyleSheet.absoluteFill,
    backgroundColor: 'rgba(0,0,0,0.45)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  itemInfo: { flex: 1, minWidth: 0 },
  itemTitle: { fontSize: 14, fontWeight: '600', lineHeight: 19 },
  itemMeta: { fontSize: 12, marginTop: 3 },
  metaRow: { flexDirection: 'row', alignItems: 'center', gap: 5, marginTop: 4 },
  reorderCol: { gap: 2 },
  reorderBtn: {
    width: 22,
    height: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepper: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 999,
    height: 30,
  },
  stepperBtn: { width: 26, height: 28, alignItems: 'center', justifyContent: 'center' },
  stepperValue: { minWidth: 22, textAlign: 'center', fontSize: 12, fontWeight: '700' },
  iconBtn: { width: 32, height: 32, alignItems: 'center', justifyContent: 'center' },
  roundBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  addedBtn: {
    height: 36,
    minWidth: 36,
    borderRadius: 18,
    paddingHorizontal: 10,
    flexDirection: 'row',
    gap: 4,
    alignItems: 'center',
    justifyContent: 'center',
  },
  addedText: { fontSize: 11, fontWeight: '700', fontVariant: ['tabular-nums'] },
  emptyList: { paddingVertical: 24, alignItems: 'center', gap: 6 },
  emptyListTitle: { fontSize: 15, fontWeight: '600' },
  filterInputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderRadius: 12,
    paddingHorizontal: 12,
    height: 42,
  },
  filterInput: { flex: 1, fontSize: 14, paddingVertical: 0 },
  filters: { flexGrow: 0 },
  chip: {
    paddingHorizontal: 14,
    height: 32,
    justifyContent: 'center',
    borderRadius: 16,
    borderWidth: 1,
    marginRight: 8,
  },
  chipText: { fontSize: 13, fontWeight: '500' },
  chipTextActive: { fontWeight: '700' },
  sortRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  sortBtn: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingVertical: 4 },
  sortText: { fontSize: 12, fontWeight: '600' },
  uploadTile: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderRadius: 14,
    padding: 12,
  },
  dividerRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginVertical: 4 },
  dividerLine: { flex: 1, height: StyleSheet.hairlineWidth },
  input: {
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 11,
    fontSize: 14,
  },
  inputLabel: { fontSize: 12, fontWeight: '600', marginTop: 2 },
  primaryBtn: {
    flexDirection: 'row',
    gap: 8,
    borderRadius: 14,
    paddingVertical: 14,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 6,
  },
  primaryBtnText: { fontSize: 15, fontWeight: '700' },
});

export default MediaPlayer;
