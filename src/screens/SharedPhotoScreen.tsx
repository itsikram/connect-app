import React, { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Animated,
  FlatList,
  Image,
  Linking,
  PanResponder,
  Pressable,
  StatusBar,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
  type GestureResponderEvent,
} from 'react-native';
import { useNavigation, useRoute } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Icon from 'react-native-vector-icons/MaterialIcons';
import useChatPhoto from '../hooks/useChatPhoto';
import { screenImage, sizedImage } from '../lib/imageUrl';
import {
  DOUBLE_TAP_SCALE,
  MAX_SCALE,
  RESTING,
  clamp,
  contain,
  fittedSize,
  middle,
  spread,
  zoomAt,
  type Point,
  type Size,
  type View as Zoom,
} from '../lib/photoZoom';
import { driveChatFile } from '../lib/privateChatFiles';
import { isDownloadWaiting } from '../lib/downloadQueue';
import { savePhoto } from '../lib/savePhoto';

type Photo = { key: string; url: string; caption: string };

const DOUBLE_TAP_MS = 300;
const TAP_REACH = 24;
const THUMB = 56;
const THUMB_GAP = 8;
const MAX_FONT_SCALE = 1.3;

/** One photo, as large as the screen lets it be. */
const Picture = ({ photo, onSize }: { photo: Photo; onSize: (size: Size) => void }) => {
  const { uri, failed: driveFailed } = useChatPhoto(photo.url, screenImage);
  const [status, setStatus] = useState<'loading' | 'loaded' | 'failed'>('loading');

  if (status === 'failed' || driveFailed) {
    return (
      <View style={[styles.fill, styles.center]}>
        <Icon name="broken-image" size={48} color="#83969E" />
        <Text style={styles.missing}>This photo is not available</Text>
      </View>
    );
  }
  return (
    <>
      {uri ? (
        <Image
          source={{ uri }}
          style={styles.fill}
          resizeMode="contain"
          onLoad={event => {
            const { width, height } = event.nativeEvent.source || {};
            if (width && height) onSize({ width, height });
            setStatus('loaded');
          }}
          onError={() => setStatus('failed')}
        />
      ) : null}
      {status === 'loading' ? (
        <View style={[StyleSheet.absoluteFill, styles.center]} pointerEvents="none">
          <ActivityIndicator size="large" color="#FFFFFF" />
        </View>
      ) : null}
    </>
  );
};

type SaveStatus = 'idle' | 'waiting' | 'saving' | 'saved';
const SAVE_LABEL: Record<SaveStatus, string> = {
  idle: 'Save',
  waiting: 'Waiting…',
  saving: 'Saving…',
  saved: 'Saved',
};

/** Puts the photo in the phone's gallery, and says so. */
const SaveButton = ({ url }: { url: string }) => {
  const [status, setStatus] = useState<SaveStatus>('idle');
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  const save = async () => {
    try {
      const saved = savePhoto(url);
      // Behind a download that was asked for earlier
      setStatus(isDownloadWaiting(url) ? 'waiting' : 'saving');
      await saved;
      if (alive.current) setStatus('saved');
    } catch (error) {
      console.warn('Could not save the photo:', error);
      if (!alive.current) return;
      setStatus('idle');
      Alert.alert(
        'Photo not saved',
        'Check your internet connection. If that is fine, allow Connect to use Photos in your phone’s settings.',
        [
          { text: 'Open settings', onPress: () => Linking.openSettings() },
          { text: 'OK', style: 'cancel' },
        ],
      );
    }
  };

  return (
    <Pressable
      onPress={save}
      disabled={status !== 'idle'}
      accessibilityRole="button"
      accessibilityLabel={status === 'idle' ? 'Save photo' : SAVE_LABEL[status]}
      accessibilityLiveRegion="polite"
      style={({ pressed }) => [styles.save, styles.center, pressed && styles.pressed]}
    >
      {status === 'saving' || status === 'waiting' ? (
        <ActivityIndicator size="small" color="#FFFFFF" />
      ) : (
        <Icon name={status === 'saved' ? 'check' : 'file-download'} size={20} color="#FFFFFF" />
      )}
      <Text style={styles.saveText} maxFontSizeMultiplier={MAX_FONT_SCALE}>
        {SAVE_LABEL[status]}
      </Text>
    </Pressable>
  );
};

const Arrow = ({ side, onPress }: { side: 'left' | 'right'; onPress: () => void }) => (
  <Pressable
    onPress={onPress}
    accessibilityRole="button"
    accessibilityLabel={side === 'left' ? 'Previous photo' : 'Next photo'}
    style={({ pressed }) => [styles.arrow, styles.center, { [side]: 8 }, pressed && styles.pressed]}
  >
    <Icon name={side === 'left' ? 'chevron-left' : 'chevron-right'} size={30} color="#FFFFFF" />
  </Pressable>
);

/**
 * Photos from a chat, full screen: swipe for the next one, pinch or double-tap
 * to zoom, Save to keep it. A page of its own, so the phone's back button and
 * back gesture return to the photo grid.
 */
const SharedPhotoScreen = () => {
  const navigation = useNavigation<any>();
  const { photos = [], index: firstIndex = 0 } = (useRoute().params || {}) as {
    photos: Photo[];
    index: number;
  };
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const [index, setIndex] = useState(() => clamp(firstIndex, 0, Math.max(photos.length - 1, 0)));
  const [zoomed, setZoomed] = useState(false);
  const photo = photos[index];
  const strip = useRef<FlatList<Photo>>(null);

  // Opens the strip with the photo near its middle
  const firstThumb = useRef(Math.max(index - Math.floor(width / (THUMB + THUMB_GAP) / 2) + 1, 0)).current;

  const move = useRef({
    page: new Animated.Value(-index * width),
    scale: new Animated.Value(1),
    x: new Animated.Value(0),
    y: new Animated.Value(0),
  }).current;
  const view = useRef<Zoom>(RESTING);
  const stage = useRef({ width, height: 1, top: 0 });
  const sizes = useRef<Record<string, Size>>({});

  const show = (next: Zoom) => {
    view.current = next;
    move.scale.setValue(next.scale);
    move.x.setValue(next.x);
    move.y.setValue(next.y);
    setZoomed(next.scale > 1);
  };

  const goTo = (next: number, animated = true) => {
    const target = clamp(next, 0, photos.length - 1);
    if (target !== index) {
      show(RESTING);
      setIndex(target);
    }
    // Further than next door there is nothing drawn in between to slide past
    if (animated && Math.abs(target - index) <= 1) {
      Animated.timing(move.page, { toValue: -target * width, duration: 220, useNativeDriver: true }).start();
    } else {
      move.page.setValue(-target * width);
    }
  };

  // The screen was turned
  const turned = useRef(width);
  useEffect(() => {
    if (turned.current === width) return;
    turned.current = width;
    show(RESTING);
    move.page.setValue(-index * width);
  });

  useEffect(() => {
    strip.current?.scrollToOffset({
      offset: Math.max(index * (THUMB + THUMB_GAP) - (width - THUMB) / 2 + 16, 0),
      animated: true,
    });
  }, [index, width]);

  const gesture = useRef<{
    points: Point[];
    view: Zoom;
    at: number;
    moved: boolean;
    /** Going to another photo, and how far the finger has gone. */
    sideways: boolean;
    dx: number;
  } | null>(null);
  const lastTap = useRef<{ at: number; point: Point } | null>(null);

  // Touch points measured from the middle of the stage
  const pointsOf = (event: GestureResponderEvent): Point[] =>
    (event.nativeEvent.touches || []).slice(0, 2).map(touch => ({
      x: touch.pageX - stage.current.width / 2,
      y: touch.pageY - stage.current.top - stage.current.height / 2,
    }));
  const fit = (next: Zoom) =>
    contain(next, stage.current, fittedSize(sizes.current[photo.key], stage.current));
  const begin = (points: Point[], moved: boolean) => {
    gesture.current = { points, view: view.current, moved, sideways: false, dx: 0, at: Date.now() };
  };

  const onMove = (event: GestureResponderEvent) => {
    const points = pointsOf(event);
    if (!points.length) return;
    // A finger came or went: carry on from here with the ones that are down
    if (!gesture.current || gesture.current.points.length !== points.length) {
      if (gesture.current?.sideways) move.page.setValue(-index * width);
      begin(points, true);
      return;
    }
    const start = gesture.current;

    if (points.length === 2) {
      const scale = clamp(start.view.scale * (spread(points) / spread(start.points)), 1, MAX_SCALE);
      start.moved = true;
      show(fit(zoomAt(start.view, scale, middle(start.points), middle(points))));
      return;
    }

    const x = points[0].x - start.points[0].x;
    const y = points[0].y - start.points[0].y;
    if (Math.hypot(x, y) > 8) start.moved = true;
    if (start.view.scale > 1) {
      show(fit({ ...start.view, x: start.view.x + x, y: start.view.y + y }));
      return;
    }
    if (!start.sideways && start.moved && Math.abs(x) > Math.abs(y)) start.sideways = true;
    if (!start.sideways) return;
    start.dx = x;
    // Past the first or last photo it only gives a little
    const atEnd = x > 0 ? index === 0 : index === photos.length - 1;
    move.page.setValue(-index * width + (atEnd ? x * 0.3 : x));
  };

  const onEnd = (speed: number, cancelled = false) => {
    const start = gesture.current;
    gesture.current = null;
    if (!start) return;
    if (start.sideways) {
      const { dx } = start;
      const far = Math.abs(dx) > width * 0.22 || Math.abs(speed) > 0.35;
      // Pushed back the other way at the end: the person changed their mind
      const turnedBack = dx * speed < 0;
      goTo(far && !turnedBack && !cancelled ? index + (dx < 0 ? 1 : -1) : index);
      return;
    }
    if (cancelled || start.moved || start.points.length !== 1) {
      lastTap.current = null;
      return;
    }
    const [point] = start.points;
    const previous = lastTap.current;
    if (
      previous &&
      start.at - previous.at < DOUBLE_TAP_MS &&
      Math.hypot(point.x - previous.point.x, point.y - previous.point.y) < TAP_REACH
    ) {
      lastTap.current = null;
      show(view.current.scale > 1 ? RESTING : fit(zoomAt(view.current, DOUBLE_TAP_SCALE, point)));
    } else {
      lastTap.current = { at: Date.now(), point };
    }
  };

  // One responder for the life of the page, always calling the newest functions
  const latest = useRef({ begin, onMove, onEnd, pointsOf });
  latest.current = { begin, onMove, onEnd, pointsOf };
  const pan = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: event => {
        const points = latest.current.pointsOf(event);
        latest.current.begin(points, points.length !== 1);
      },
      onPanResponderMove: event => latest.current.onMove(event),
      onPanResponderRelease: (_, { vx }) => latest.current.onEnd(vx),
      onPanResponderTerminate: () => latest.current.onEnd(0, true),
    }),
  ).current;

  if (!photo) return <View style={styles.screen} />;

  const close = () => navigation.goBack();
  const nearby = [index - 1, index, index + 1].filter(i => photos[i]);

  return (
    <View
      style={[
        styles.screen,
        { paddingBottom: insets.bottom, paddingLeft: insets.left, paddingRight: insets.right },
      ]}
    >
      <StatusBar barStyle="light-content" />
      <View style={[styles.bar, { paddingTop: insets.top + 8 }]}>
        <View style={styles.about}>
          {photo.caption ? (
            <Text style={styles.caption} numberOfLines={1} maxFontSizeMultiplier={MAX_FONT_SCALE}>
              {photo.caption}
            </Text>
          ) : null}
          <Text style={styles.place} maxFontSizeMultiplier={MAX_FONT_SCALE}>
            {index + 1} / {photos.length}
          </Text>
        </View>
        <SaveButton key={photo.key} url={photo.url} />
        <Pressable
          onPress={close}
          accessibilityRole="button"
          accessibilityLabel="Close photo"
          style={({ pressed }) => [styles.close, styles.center, pressed && styles.pressed]}
        >
          <Icon name="close" size={22} color="#FFFFFF" />
        </Pressable>
      </View>
      <View
        style={styles.stage}
        onLayout={({ nativeEvent: { layout } }) => {
          stage.current = { width: layout.width, height: layout.height, top: layout.y };
        }}
        accessible
        accessibilityRole="image"
        accessibilityLabel={`Photo ${index + 1} of ${photos.length}${photo.caption ? `, ${photo.caption}` : ''}`}
        {...pan.panHandlers}
      >
        <Animated.View style={[styles.fill, { transform: [{ translateX: move.page }] }]}>
          {nearby.map(i => (
            <Animated.View
              key={photos[i].key}
              style={[
                styles.page,
                { left: i * width, width },
                i === index
                  ? { transform: [{ translateX: move.x }, { translateY: move.y }, { scale: move.scale }] }
                  : null,
              ]}
            >
              <Picture
                photo={photos[i]}
                onSize={size => {
                  sizes.current[photos[i].key] = size;
                }}
              />
            </Animated.View>
          ))}
        </Animated.View>
      </View>
      {!zoomed && index > 0 ? <Arrow side="left" onPress={() => goTo(index - 1)} /> : null}
      {!zoomed && index < photos.length - 1 ? <Arrow side="right" onPress={() => goTo(index + 1)} /> : null}
      <View style={[styles.strip, zoomed && styles.hidden]} pointerEvents={zoomed ? 'none' : 'auto'}>
        {photos.length > 1 ? (
          <FlatList
            ref={strip}
            horizontal
            data={photos}
            extraData={index}
            keyExtractor={item => item.key}
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.thumbs}
            initialScrollIndex={firstThumb}
            getItemLayout={(_, i) => ({ length: THUMB + THUMB_GAP, offset: (THUMB + THUMB_GAP) * i, index: i })}
            renderItem={({ item, index: i }) => (
              <Pressable
                onPress={() => goTo(i)}
                accessibilityRole="button"
                accessibilityLabel={`Photo ${i + 1}`}
                accessibilityState={{ selected: i === index }}
                style={[styles.thumb, styles.center, i === index ? styles.thumbActive : null]}
              >
                <Icon name="image" size={20} color="#83969E" />
                {/* Private Drive photos have no small copy: don't download them all for the strip */}
                {driveChatFile(item.url) ? null : (
                  <Image source={{ uri: sizedImage(item.url, THUMB) }} style={StyleSheet.absoluteFill} resizeMode="cover" />
                )}
              </Pressable>
            )}
          />
        ) : null}
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  center: { alignItems: 'center', justifyContent: 'center' },
  fill: { width: '100%', height: '100%' },
  hidden: { opacity: 0 },
  pressed: { opacity: 0.6 },
  screen: { flex: 1, backgroundColor: '#080B0D', overflow: 'hidden' },

  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingBottom: 8,
    paddingLeft: 16,
    paddingRight: 12,
    // Over a zoomed photo
    zIndex: 2,
    backgroundColor: 'rgba(8, 11, 13, 0.72)',
  },
  about: { flex: 1, minWidth: 0 },
  caption: { color: '#FFFFFF', fontSize: 16, fontWeight: '600' },
  place: { marginTop: 2, color: '#C1CDD2', fontSize: 14, fontVariant: ['tabular-nums'] },
  save: {
    flexDirection: 'row',
    gap: 7,
    minHeight: 44,
    paddingHorizontal: 16,
    borderRadius: 22,
    backgroundColor: 'rgba(255, 255, 255, 0.16)',
  },
  saveText: { color: '#FFFFFF', fontSize: 15, fontWeight: '600' },
  close: { width: 44, height: 44, borderRadius: 22, backgroundColor: 'rgba(255, 255, 255, 0.16)' },

  stage: { flex: 1 },
  page: { position: 'absolute', top: 0, bottom: 0 },
  missing: { marginTop: 12, color: '#C1CDD2', fontSize: 16 },
  arrow: {
    position: 'absolute',
    top: '50%',
    width: 44,
    height: 44,
    marginTop: -22,
    borderRadius: 22,
    backgroundColor: 'rgba(8, 11, 13, 0.6)',
  },

  strip: { height: THUMB + 32 },
  thumbs: { gap: THUMB_GAP, paddingVertical: 16, paddingHorizontal: 16 },
  thumb: {
    width: THUMB,
    height: THUMB,
    overflow: 'hidden',
    borderRadius: 10,
    borderWidth: 2,
    borderColor: 'transparent',
    backgroundColor: '#192225',
    opacity: 0.6,
  },
  thumbActive: { borderColor: '#12C8EA', opacity: 1 },
});

export default SharedPhotoScreen;
