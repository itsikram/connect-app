import React, { createContext, useContext, useEffect, useMemo, useRef } from 'react';
import {
  AccessibilityInfo,
  Animated,
  Easing,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  type ScrollViewProps,
} from 'react-native';
import { useReduceMotion } from '../components/glass/motion';

/** Height the floating app header takes at the top of a screen. */
export const APP_HEADER_HEIGHT = 56;

// Past the header's own height, so its shadow leaves the screen too.
const HIDDEN_OFFSET = -(APP_HEADER_HEIGHT + 12);
// Distance the list must travel one way before the header reacts.
const SCROLL_THRESHOLD = 10;

type ScrollEvent = NativeSyntheticEvent<NativeScrollEvent>;

type HeaderVisibilityContextType = {
  /** The header's own position. */
  translateY: Animated.Value;
  /** The bottom tab bar: 0 in view, 1 off the screen. */
  tabBarHidden: Animated.Value;
  hide: () => void;
  show: () => void;
  /** Give this to a list's onScroll: scrolling down hides the header and the tab bar, up shows them. */
  onScroll: (event: ScrollEvent) => void;
  /** The same for a page whose header stays put: only the tab bar moves (see useTabBarScroll). */
  onTabBarScroll: (event: ScrollEvent) => void;
};

const HeaderVisibilityContext = createContext<HeaderVisibilityContextType | undefined>(undefined);

export const HeaderVisibilityProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const translateY = useRef(new Animated.Value(0)).current;
  const tabBarHidden = useRef(new Animated.Value(0)).current;
  const reduceMotion = useReduceMotion();
  const reduceMotionRef = useRef(reduceMotion);
  reduceMotionRef.current = reduceMotion;
  const screenReaderRef = useRef(false);

  const value = useMemo(() => {
    // Scroll position where the list last changed direction.
    let anchor: number | null = null;

    const mover = (position: Animated.Value, hiddenAt: number) => {
      let hidden = false;
      return (next: boolean) => {
        if (hidden === next) return;
        hidden = next;
        Animated.timing(position, {
          toValue: next ? hiddenAt : 0,
          duration: reduceMotionRef.current ? 0 : 220,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: true,
        }).start();
      };
    };
    const setHeaderHidden = mover(translateY, HIDDEN_OFFSET);
    const setTabBarHidden = mover(tabBarHidden, 1);
    const setHidden = (next: boolean) => {
      setHeaderHidden(next);
      setTabBarHidden(next);
    };
    const show = () => {
      anchor = null;
      setHidden(false);
    };
    const hide = () => setHidden(true);

    const follow = (event: ScrollEvent, move: (hidden: boolean) => void) => {
      const { contentOffset, contentSize, layoutMeasurement } = event.nativeEvent;
      const end = Math.max(0, contentSize.height - layoutMeasurement.height);
      // Clamped, so the iOS bounce at either end doesn't count as scrolling.
      const y = Math.min(Math.max(0, contentOffset.y), end);
      if (y <= APP_HEADER_HEIGHT || screenReaderRef.current) {
        move(false);
        anchor = y;
        return;
      }
      if (anchor === null) anchor = y;
      const travelled = y - anchor;
      if (Math.abs(travelled) < SCROLL_THRESHOLD) return;
      move(travelled > 0);
      anchor = y;
    };
    const onScroll = (event: ScrollEvent) => follow(event, setHidden);
    const onTabBarScroll = (event: ScrollEvent) => follow(event, setTabBarHidden);

    return { translateY, tabBarHidden, hide, show, onScroll, onTabBarScroll };
  }, [translateY, tabBarHidden]);

  const { show } = value;
  useEffect(() => {
    let mounted = true;
    const update = (enabled: boolean) => {
      if (!mounted) return;
      screenReaderRef.current = enabled;
      if (enabled) show();
    };
    AccessibilityInfo.isScreenReaderEnabled().then(update, () => {});
    const subscription = AccessibilityInfo.addEventListener('screenReaderChanged', update);
    return () => {
      mounted = false;
      subscription?.remove?.();
    };
  }, [show]);

  return (
    <HeaderVisibilityContext.Provider value={value}>{children}</HeaderVisibilityContext.Provider>
  );
};

export const useHeaderVisibility = () => {
  const ctx = useContext(HeaderVisibilityContext);
  if (!ctx) throw new Error('useHeaderVisibility must be used within HeaderVisibilityProvider');
  return ctx;
};

type TabBarScrollProps = Pick<
  ScrollViewProps,
  'onScroll' | 'scrollEventThrottle' | 'onScrollBeginDrag' | 'onScrollEndDrag'
>;

/**
 * Spread this on the vertical list of a page that shows the bottom tab bar:
 * scrolling down slides the bar away, scrolling up brings it back. Pages whose
 * app header hides too use `onScroll` of useHeaderVisibility instead.
 *
 * `paged` is for full-screen pages that snap: only the finger counts, so a
 * short pull down brings the bar back and the snap does not hide it again.
 */
export const useTabBarScroll = ({ paged = false }: { paged?: boolean } = {}): TabBarScrollProps => {
  const onTabBarScroll = useContext(HeaderVisibilityContext)?.onTabBarScroll;
  const draggingRef = useRef(false);
  return useMemo(() => {
    if (!onTabBarScroll) return {};
    if (!paged) return { onScroll: onTabBarScroll, scrollEventThrottle: 16 };
    return {
      scrollEventThrottle: 16,
      onScrollBeginDrag: () => {
        draggingRef.current = true;
      },
      onScrollEndDrag: () => {
        draggingRef.current = false;
      },
      onScroll: (event: ScrollEvent) => {
        const atTop = event.nativeEvent.contentOffset.y <= APP_HEADER_HEIGHT;
        if (draggingRef.current || atTop) onTabBarScroll(event);
      },
    };
  }, [onTabBarScroll, paged]);
};
