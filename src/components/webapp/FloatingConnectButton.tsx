import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Animated,
  Image,
  LayoutChangeEvent,
  PanResponder,
  StyleSheet,
  View,
  type ViewInstance,
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';

const LOGO = require('../../assets/images/logo.png');

export const FAB_SIZE = 54;
const EDGE_MARGIN = 10;
const TAP_SLOP = 8;
const STORAGE_KEY = 'connect.webAppFab.position';

type Side = 'left' | 'right';
type StoredPosition = { side: Side; yRatio: number };

// One position for every web screen, so the button stays where the user
// last dropped it when they move between web apps.
let savedPosition: StoredPosition = { side: 'right', yRatio: 0.62 };
let loadedFromStorage = false;

function loadSavedPosition(): Promise<StoredPosition> {
  if (loadedFromStorage) return Promise.resolve(savedPosition);
  return AsyncStorage.getItem(STORAGE_KEY)
    .then(raw => {
      loadedFromStorage = true;
      if (!raw) return savedPosition;
      const parsed = JSON.parse(raw);
      if (
        (parsed?.side === 'left' || parsed?.side === 'right') &&
        typeof parsed?.yRatio === 'number' &&
        parsed.yRatio >= 0 &&
        parsed.yRatio <= 1
      ) {
        savedPosition = { side: parsed.side, yRatio: parsed.yRatio };
      }
      return savedPosition;
    })
    .catch(() => {
      loadedFromStorage = true;
      return savedPosition;
    });
}

function storePosition(position: StoredPosition) {
  savedPosition = position;
  AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(position)).catch(() => {});
}

/** The button's frame in window coordinates (same space as a Modal). */
export type FabFrame = {
  x: number;
  y: number;
  size: number;
};

type Props = {
  onPress: (frame: FabFrame) => void;
  /** Ring colour around the logo, usually the web app's brand colour. */
  accentColor?: string;
  /** Shows a small spinner badge (e.g. a download is running). */
  busy?: boolean;
  /** Hides the button, e.g. while its menu is open. */
  hidden?: boolean;
};

/**
 * Draggable Connect-logo button that floats over a full-screen WebView.
 * Tap opens the screen's menu; drag moves it and it snaps to the nearest
 * side edge on release.
 */
export default function FloatingConnectButton({
  onPress,
  accentColor = '#00C8F5',
  busy = false,
  hidden = false,
}: Props) {
  const [area, setArea] = useState({ width: 0, height: 0 });
  const position = useRef(new Animated.ValueXY({ x: -999, y: -999 })).current;
  const scale = useRef(new Animated.Value(1)).current;
  const current = useRef({ x: 0, y: 0 });
  const dragStart = useRef({ x: 0, y: 0 });
  const moved = useRef(false);
  const areaViewRef = useRef<ViewInstance>(null);
  const areaRef = useRef(area);
  areaRef.current = area;
  const onPressRef = useRef(onPress);
  onPressRef.current = onPress;

  // The button lives inside the screen's safe area, so the area's own
  // edges are the limits.
  const minY = EDGE_MARGIN;
  const bounds = useRef({ minY, maxY: 0 });
  bounds.current = {
    minY,
    maxY: Math.max(minY, area.height - FAB_SIZE - EDGE_MARGIN),
  };

  const sideX = useCallback(
    (side: Side, width: number) =>
      side === 'left' ? EDGE_MARGIN : width - FAB_SIZE - EDGE_MARGIN,
    [],
  );

  const place = useCallback(
    (x: number, y: number, animated: boolean) => {
      current.current = { x, y };
      if (animated) {
        Animated.spring(position, {
          toValue: { x, y },
          useNativeDriver: false,
          friction: 7,
          tension: 70,
        }).start();
      } else {
        position.setValue({ x, y });
      }
    },
    [position],
  );

  // Place the button once the area size is known (and again on resize).
  useEffect(() => {
    if (!area.width || !area.height) return;
    let cancelled = false;
    loadSavedPosition().then(saved => {
      if (cancelled) return;
      const { minY: top, maxY } = bounds.current;
      const y = top + saved.yRatio * (maxY - top);
      place(sideX(saved.side, area.width), y, false);
    });
    return () => {
      cancelled = true;
    };
  }, [area.width, area.height, place, sideX]);

  const panResponder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: (_, g) =>
        Math.abs(g.dx) > 2 || Math.abs(g.dy) > 2,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: () => {
        moved.current = false;
        dragStart.current = { ...current.current };
        position.stopAnimation();
        Animated.spring(scale, {
          toValue: 1.12,
          useNativeDriver: false,
          friction: 6,
        }).start();
      },
      onPanResponderMove: (_, g) => {
        if (!moved.current && Math.hypot(g.dx, g.dy) < TAP_SLOP) return;
        moved.current = true;
        const { width } = areaRef.current;
        const { minY: top, maxY } = bounds.current;
        const x = Math.min(
          Math.max(dragStart.current.x + g.dx, 0),
          Math.max(0, width - FAB_SIZE),
        );
        const y = Math.min(Math.max(dragStart.current.y + g.dy, top), maxY);
        current.current = { x, y };
        position.setValue({ x, y });
      },
      onPanResponderRelease: () => {
        Animated.spring(scale, {
          toValue: 1,
          useNativeDriver: false,
          friction: 6,
        }).start();
        const { width } = areaRef.current;
        if (!moved.current) {
          const { x, y } = current.current;
          const area = areaViewRef.current;
          if (!area) return;
          area.measureInWindow((areaX, areaY) => {
            onPressRef.current({ x: areaX + x, y: areaY + y, size: FAB_SIZE });
          });
          return;
        }
        const { minY: top, maxY } = bounds.current;
        const side: Side =
          current.current.x + FAB_SIZE / 2 < width / 2 ? 'left' : 'right';
        const y = current.current.y;
        place(sideX(side, width), y, true);
        storePosition({
          side,
          yRatio: maxY > top ? (y - top) / (maxY - top) : 0,
        });
      },
      onPanResponderTerminate: () => {
        Animated.spring(scale, {
          toValue: 1,
          useNativeDriver: false,
        }).start();
      },
    }),
  ).current;

  const onLayout = useCallback((e: LayoutChangeEvent) => {
    const { width, height } = e.nativeEvent.layout;
    setArea(prev =>
      prev.width === width && prev.height === height
        ? prev
        : { width, height },
    );
  }, []);

  return (
    <View
      ref={areaViewRef}
      style={StyleSheet.absoluteFill}
      pointerEvents="box-none"
      onLayout={onLayout}
      collapsable={false}
    >
      {area.width > 0 && !hidden ? (
        <Animated.View
          {...panResponder.panHandlers}
          accessibilityRole="button"
          accessibilityLabel="Open Connect menu"
          accessibilityHint="Drag to move the button"
          style={[
            styles.fab,
            {
              borderColor: accentColor,
              transform: [
                { translateX: position.x },
                { translateY: position.y },
                { scale },
              ],
            },
          ]}
        >
          <Image source={LOGO} style={styles.logo} resizeMode="contain" />
          {busy ? (
            <View style={[styles.badge, { backgroundColor: accentColor }]}>
              <ActivityIndicator size="small" color="#FFFFFF" />
            </View>
          ) : null}
        </Animated.View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  fab: {
    position: 'absolute',
    left: 0,
    top: 0,
    width: FAB_SIZE,
    height: FAB_SIZE,
    borderRadius: FAB_SIZE / 2,
    backgroundColor: '#FFFFFF',
    borderWidth: 2.5,
    alignItems: 'center',
    justifyContent: 'center',
    elevation: 10,
    shadowColor: '#000',
    shadowOpacity: 0.28,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 4 },
    zIndex: 1000,
  },
  logo: {
    width: FAB_SIZE - 8,
    height: FAB_SIZE - 8,
    borderRadius: (FAB_SIZE - 8) / 2,
  },
  badge: {
    position: 'absolute',
    right: -4,
    top: -4,
    width: 22,
    height: 22,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
    transform: [{ scale: 0.8 }],
  },
});
