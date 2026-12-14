import React, { createContext, useContext, useEffect, useMemo, useRef } from 'react';
import {
  AccessibilityInfo,
  Animated,
  Easing,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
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
  translateY: Animated.Value;
  hide: () => void;
  show: () => void;
  /** Give this to a list's onScroll: scrolling down hides the header, up shows it. */
  onScroll: (event: ScrollEvent) => void;
};

const HeaderVisibilityContext = createContext<HeaderVisibilityContextType | undefined>(undefined);

export const HeaderVisibilityProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const translateY = useRef(new Animated.Value(0)).current;
  const reduceMotion = useReduceMotion();
  const reduceMotionRef = useRef(reduceMotion);
  reduceMotionRef.current = reduceMotion;
  const screenReaderRef = useRef(false);

  useEffect(() => {
    let mounted = true;
    const update = (enabled: boolean) => {
      if (mounted) screenReaderRef.current = enabled;
    };
    AccessibilityInfo.isScreenReaderEnabled().then(update, () => {});
    const subscription = AccessibilityInfo.addEventListener('screenReaderChanged', update);
    return () => {
      mounted = false;
      subscription?.remove?.();
    };
  }, []);

  const value = useMemo(() => {
    let hidden = false;
    // Scroll position where the list last changed direction.
    let anchor: number | null = null;

    const setHidden = (next: boolean) => {
      if (hidden === next) return;
      hidden = next;
      Animated.timing(translateY, {
        toValue: next ? HIDDEN_OFFSET : 0,
        duration: reduceMotionRef.current ? 0 : 220,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }).start();
    };
    const show = () => {
      anchor = null;
      setHidden(false);
    };
    const hide = () => setHidden(true);

    const onScroll = (event: ScrollEvent) => {
      const { contentOffset, contentSize, layoutMeasurement } = event.nativeEvent;
      const end = Math.max(0, contentSize.height - layoutMeasurement.height);
      // Clamped, so the iOS bounce at either end doesn't count as scrolling.
      const y = Math.min(Math.max(0, contentOffset.y), end);
      if (y <= APP_HEADER_HEIGHT || screenReaderRef.current) {
        setHidden(false);
        anchor = y;
        return;
      }
      if (anchor === null) anchor = y;
      const travelled = y - anchor;
      if (Math.abs(travelled) < SCROLL_THRESHOLD) return;
      setHidden(travelled > 0);
      anchor = y;
    };

    return { translateY, hide, show, onScroll };
  }, [translateY]);

  return (
    <HeaderVisibilityContext.Provider value={value}>{children}</HeaderVisibilityContext.Provider>
  );
};

export const useHeaderVisibility = () => {
  const ctx = useContext(HeaderVisibilityContext);
  if (!ctx) throw new Error('useHeaderVisibility must be used within HeaderVisibilityProvider');
  return ctx;
};
