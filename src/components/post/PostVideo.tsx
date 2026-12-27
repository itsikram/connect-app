import React, { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  StyleProp,
  StyleSheet,
  Text,
  View,
  ViewStyle,
  type ViewInstance,
} from 'react-native';
import { useIsFocused } from '@react-navigation/native';
import { useVideoPlayer, VideoView, type VideoPlayer } from 'expo-video';
import Icon from 'react-native-vector-icons/MaterialIcons';
import { useOneAudibleVideo } from '../../lib/avCompat';
import { watchVideo, type WatchedVideo } from '../../lib/videosOnScreen';
import { isSavingData, SAVING_BUFFER_SECONDS, useDataSaver } from '../../lib/dataSaver';

/** Frames it takes Android to give a new view something to draw on. */
const FRAMES_TO_SURFACE = 3;
const MAX_HEIGHT = 620;
const MIN_HEIGHT = 180;

// Width / height of the videos seen so far, so a post keeps its height when it
// comes back on screen
const shapes = new Map<string, number>();

type PostVideoProps = {
  uri: string;
  /** Sizes the box. Without it the box takes the shape of the video. */
  style?: StyleProp<ViewStyle>;
  /** Only the first frame: touches go to whatever is around it. */
  still?: boolean;
  /** For a viewer that was opened to see this video. */
  autoPlay?: boolean;
};

type PlayerProps = {
  uri: string;
  still: boolean;
  started: boolean;
  startAt: number;
  watched: WatchedVideo;
  pauseRef: React.MutableRefObject<() => void>;
  onShape: (ratio: number) => void;
  onPausedAt: (seconds: number) => void;
  onFailed: () => void;
};

/** The player itself. Only there while the post is on screen. */
const Player = ({
  uri,
  still,
  started,
  startAt,
  watched,
  pauseRef,
  onShape,
  onPausedAt,
  onFailed,
}: PlayerProps) => {
  const player: VideoPlayer = useVideoPlayer(null, created => {
    created.muted = still;
    // Just enough for the first frame, until someone presses play
    if (!started) created.bufferOptions = { preferredForwardBufferDuration: 1 };
  });
  const [status, setStatus] = useState(player.status);
  useOneAudibleVideo(player);

  const callbacks = useRef({ onShape, onPausedAt, onFailed });
  callbacks.current = { onShape, onPausedAt, onFailed };

  useEffect(() => {
    const update = (next: string) => {
      setStatus(next as typeof player.status);
      if (next === 'error') callbacks.current.onFailed();
    };
    const shape = (size?: { width: number; height: number }) => {
      if (size?.width && size.height) callbacks.current.onShape(size.width / size.height);
    };
    const keepPlace = () => {
      const at = player.currentTime;
      callbacks.current.onPausedAt(at < player.duration - 0.3 ? at : 0);
    };
    const subscriptions = [
      player.addListener('statusChange', event => update(event.status)),
      player.addListener('videoTrackChange', event => shape(event.videoTrack?.size)),
      player.addListener('playingChange', event => {
        if (!event.isPlaying) keepPlace();
      }),
    ];
    update(player.status);
    shape(player.videoTrack?.size);
    pauseRef.current = () => {
      if (!player.playing) return;
      // Now: the player may be gone before it says that it paused
      keepPlace();
      player.pause();
    };
    return () => {
      subscriptions.forEach(subscription => subscription.remove());
      pauseRef.current = () => {};
    };
  }, [player, pauseRef]);

  // The video comes once the view can draw: see videosOnScreen
  const from = useRef(startAt).current;
  useEffect(() => {
    let gone = false;
    let framesLeft = FRAMES_TO_SURFACE;
    const load = async () => {
      try {
        await player.replaceAsync({ uri });
        if (!gone && from) player.currentTime = from;
      } catch {
        if (!gone) callbacks.current.onFailed();
      }
    };
    const onFrame = () => {
      framesLeft -= 1;
      if (framesLeft) frame = requestAnimationFrame(onFrame);
      else load();
    };
    let frame = requestAnimationFrame(onFrame);
    return () => {
      gone = true;
      cancelAnimationFrame(frame);
    };
  }, [player, uri, from]);

  useEffect(() => {
    if (!started) return;
    player.bufferOptions = isSavingData()
      ? { preferredForwardBufferDuration: SAVING_BUFFER_SECONDS }
      : {};
    player.play();
  }, [player, started]);

  return (
    <>
      <VideoView
        player={player}
        style={styles.video}
        contentFit={still ? 'cover' : 'contain'}
        nativeControls={started}
        // The default surface is drawn outside the list and lags behind it
        surfaceType="textureView"
        fullscreenOptions={{ enable: true }}
        onFullscreenEnter={() => {
          watched.fullscreen = true;
        }}
        onFullscreenExit={() => {
          watched.fullscreen = false;
        }}
      />
      {started && status === 'loading' ? (
        <View pointerEvents="none" style={styles.centre}>
          <ActivityIndicator size="large" color="#fff" />
        </View>
      ) : null}
    </>
  );
};

/**
 * A post whose media is a video file. It shows the first frame and plays when
 * pressed; nothing is loaded until the post is on screen, and it stops when it
 * is scrolled away. On mobile data not even the first frame is loaded before
 * someone presses play: that alone can take a megabyte or more.
 */
const PostVideo = ({ uri, style, still = false, autoPlay = false }: PostVideoProps) => {
  const focused = useIsFocused();
  const boxRef = useRef<ViewInstance>(null);
  const pauseRef = useRef<() => void>(() => {});
  const pausedAtRef = useRef(0);
  const [live, setLive] = useState(false);
  const [started, setStarted] = useState(autoPlay);
  const [failed, setFailed] = useState(false);
  const waits = useDataSaver() && !started;
  const [ratio, setRatio] = useState(() => shapes.get(uri) || 1);

  const watched = useRef<WatchedVideo>({
    measure: found =>
      boxRef.current?.measureInWindow((_x, top, _width, height) => found(top, height)),
    focused,
    started,
    fullscreen: false,
    setLive,
    leftScreen: () => pauseRef.current(),
  }).current;
  watched.focused = focused;
  watched.started = started;

  useEffect(() => watchVideo(watched), [watched]);

  // Scrolled away: back to one still frame, the one where it stopped
  const wasLive = useRef(false);
  useEffect(() => {
    if (!live && wasLive.current) {
      setStarted(false);
      setFailed(false);
    }
    wasLive.current = live;
  }, [live]);

  const onShape = (next: number) => {
    shapes.set(uri, next);
    setRatio(next);
  };

  return (
    <View
      ref={boxRef}
      collapsable={false}
      pointerEvents={still ? 'none' : 'auto'}
      style={[styles.box, style || [styles.ownShape, { aspectRatio: ratio }]]}
    >
      {live && !failed && !waits ? (
        <Player
          uri={uri}
          still={still}
          started={started}
          startAt={pausedAtRef.current}
          watched={watched}
          pauseRef={pauseRef}
          onShape={onShape}
          onPausedAt={seconds => {
            pausedAtRef.current = seconds;
          }}
          onFailed={() => setFailed(true)}
        />
      ) : null}
      {failed && !still ? (
        <Pressable
          onPress={() => setFailed(false)}
          style={styles.centre}
          accessibilityRole="button"
          accessibilityLabel="Reload post video"
        >
          <View style={styles.badge}>
            <Icon name="refresh" size={30} color="#fff" />
          </View>
        </Pressable>
      ) : null}
      {started && !live ? (
        <View pointerEvents="none" style={styles.centre}>
          <ActivityIndicator size="large" color="#fff" />
        </View>
      ) : null}
      {!started && (still || !failed) ? (
        <Pressable
          onPress={() => setStarted(true)}
          style={styles.centre}
          accessibilityRole="button"
          accessibilityLabel="Play post video"
        >
          <View style={styles.badge}>
            <Icon name="play-arrow" size={38} color="#fff" />
          </View>
          {waits && !still ? <Text style={styles.waits}>Tap to play</Text> : null}
        </Pressable>
      ) : null}
    </View>
  );
};

const styles = StyleSheet.create({
  box: {
    overflow: 'hidden',
    backgroundColor: '#000',
  },
  ownShape: {
    width: '100%',
    minHeight: MIN_HEIGHT,
    maxHeight: MAX_HEIGHT,
  },
  video: {
    width: '100%',
    height: '100%',
  },
  centre: {
    ...StyleSheet.absoluteFill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  waits: {
    marginTop: 10,
    color: 'rgba(255, 255, 255, 0.85)',
    fontSize: 14,
    fontWeight: '600',
  },
  badge: {
    width: 60,
    height: 60,
    borderRadius: 30,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(0, 0, 0, 0.55)',
  },
});

export default React.memo(PostVideo);
