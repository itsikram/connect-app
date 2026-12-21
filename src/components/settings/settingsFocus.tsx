import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  AccessibilityInfo,
  Animated,
  Dimensions,
  StyleSheet,
  View,
  type LayoutChangeEvent,
  type ScrollViewInstance,
} from 'react-native';
import { useTheme } from '../../contexts/ThemeContext';
import { GLASS_RADIUS } from '../../theme/glass';

/**
 * The header search opens one setting:
 * navigate('Settings', { tab: 'account', focus: 'Password', focusAt: Date.now() }).
 * The row with that label, or the card with that title, scrolls to the middle
 * of the screen and lights up for a moment.
 */
type ViewRef = React.RefObject<React.ElementRef<typeof View> | null>;

type SettingsFocus = {
  wanted: string;
  /** True for the first row or card that asks; two can have the same name. */
  claim: (view: ViewRef) => boolean;
  scrollTo: (view: ViewRef) => void;
};

const SettingsFocusContext = createContext<SettingsFocus | null>(null);
export const SettingsFocusProvider = SettingsFocusContext.Provider;

// Once the page has slid in, and again after rows above that load late.
const SCROLL_AFTER_MS = [350, 1200];
const SHOW_FOR_MS = 2600;
const FADE_MS = 500;

/** For the settings page: what it was asked to show, and its scrolling. */
export const useSettingsFocusPage = (
  scrollRef: React.RefObject<ScrollViewInstance | null>,
  wanted?: string,
  askedAt?: number,
) => {
  const contentRef = useRef<React.ElementRef<typeof View>>(null);
  const viewportRef = useRef(Dimensions.get('window').height);
  const touchedRef = useRef(false);

  const focus = useMemo<SettingsFocus | null>(() => {
    if (!wanted) return null;
    touchedRef.current = false;
    let owner: ViewRef | null = null;
    return {
      wanted,
      claim: (view) => {
        owner = owner || view;
        return owner === view;
      },
      scrollTo: (view) => {
        // Never pull the page away from someone who is already scrolling it.
        if (touchedRef.current || !view.current || !contentRef.current) return;
        view.current.measureLayout(
          contentRef.current,
          (_x, y, _width, height) =>
            scrollRef.current?.scrollTo?.({
              y: Math.max(0, y + height / 2 - viewportRef.current / 2),
              animated: true,
            }),
          () => {},
        );
      },
    };
    // askedAt: asking for the same setting again shows it again.
  }, [askedAt, scrollRef, wanted]);

  const onLayout = useCallback((event: LayoutChangeEvent) => {
    viewportRef.current = event.nativeEvent.layout.height;
  }, []);
  const onScrollBeginDrag = useCallback(() => {
    touchedRef.current = true;
  }, []);

  return { focus, contentRef, scrollProps: { onLayout, onScrollBeginDrag } };
};

/** For a row or card: put `ref` on its view and `glow` first inside it. */
export const useSettingsFocusTarget = (name?: string, wide = false) => {
  const focus = useContext(SettingsFocusContext);
  const ref = useRef<React.ElementRef<typeof View>>(null);
  const [lit, setLit] = useState(false);

  useEffect(() => {
    if (!focus || !name || focus.wanted !== name || !focus.claim(ref)) return undefined;
    setLit(true);
    AccessibilityInfo.announceForAccessibility?.(name);
    const timers = [
      ...SCROLL_AFTER_MS.map((ms) => setTimeout(() => focus.scrollTo(ref), ms)),
      setTimeout(() => setLit(false), SHOW_FOR_MS + FADE_MS),
    ];
    return () => {
      timers.forEach(clearTimeout);
      setLit(false);
    };
  }, [focus, name]);

  return { ref, glow: lit ? <Glow wide={wide} /> : null };
};

const Glow = ({ wide }: { wide: boolean }) => {
  const { colors } = useTheme();
  const opacity = useRef(new Animated.Value(1)).current;
  useEffect(() => {
    const fade = Animated.timing(opacity, {
      toValue: 0,
      delay: SHOW_FOR_MS,
      duration: FADE_MS,
      useNativeDriver: true,
    });
    fade.start();
    return () => fade.stop();
  }, [opacity]);
  return (
    <Animated.View
      testID="settings-found"
      pointerEvents="none"
      style={[
        styles.glow,
        wide && styles.wide,
        { backgroundColor: colors.primary + '26', borderColor: colors.primary, opacity },
      ]}
    />
  );
};

const styles = StyleSheet.create({
  glow: {
    position: 'absolute',
    top: 3,
    bottom: 3,
    left: -8,
    right: -8,
    borderRadius: 12,
    borderWidth: 1,
  },
  // Over a whole card, edge to edge.
  wide: {
    top: 0,
    bottom: 0,
    left: 0,
    right: 0,
    borderRadius: GLASS_RADIUS.card,
  },
});
