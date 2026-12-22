import React from 'react';
import { AccessibilityInfo, Animated } from 'react-native';
import { GLASS_PRESS, GLASS_SPRING } from '../../theme/glass';

// One shared "Reduce Motion" subscription for every glass control.
let reduceMotion = false;
let reduceMotionLoaded = false;
const listeners = new Set<(value: boolean) => void>();

function subscribeReduceMotion(listener: (value: boolean) => void) {
  listeners.add(listener);
  if (!reduceMotionLoaded) {
    reduceMotionLoaded = true;
    try {
      AccessibilityInfo.isReduceMotionEnabled()
        .then(value => {
          reduceMotion = value;
          listeners.forEach(fn => fn(value));
        })
        .catch(() => {});
      AccessibilityInfo.addEventListener('reduceMotionChanged', value => {
        reduceMotion = value;
        listeners.forEach(fn => fn(value));
      });
    } catch (_) {
      // Older runtimes without the API: keep animations on.
    }
  }
  return () => {
    listeners.delete(listener);
  };
}

/** True while the user has "Reduce Motion" turned on. */
export function useReduceMotion(): boolean {
  const [value, setValue] = React.useState(reduceMotion);
  React.useEffect(() => subscribeReduceMotion(setValue), []);
  return value;
}

/**
 * Subtle spring scale for pressable glass. Spread `handlers` on a Pressable
 * and put `style` on the Animated.View that should shrink.
 */
export function usePressScale(scaleTo: number = GLASS_PRESS.scale) {
  const reduce = useReduceMotion();
  const scale = React.useRef(new Animated.Value(1)).current;

  const to = React.useCallback(
    (value: number) => {
      if (reduce) {
        scale.setValue(1);
        return;
      }
      Animated.spring(scale, {
        toValue: value,
        useNativeDriver: true,
        ...GLASS_PRESS.spring,
      }).start();
    },
    [reduce, scale],
  );

  const handlers = React.useMemo(
    () => ({
      onPressIn: () => to(scaleTo),
      onPressOut: () => to(1),
    }),
    [to, scaleTo],
  );

  return { handlers, style: { transform: [{ scale }] } };
}

/**
 * Spring a sheet or modal card into place when `visible` turns on.
 * Returns an animated style (translate + fade); no motion with Reduce Motion.
 */
export function useSheetSpring(visible: boolean, distance = 40) {
  const reduce = useReduceMotion();
  const progress = React.useRef(new Animated.Value(visible ? 1 : 0)).current;

  React.useEffect(() => {
    if (!visible) {
      progress.setValue(0);
      return;
    }
    if (reduce) {
      progress.setValue(1);
      return;
    }
    progress.setValue(0);
    Animated.spring(progress, {
      toValue: 1,
      useNativeDriver: true,
      speed: 18,
      bounciness: 5,
    }).start();
  }, [visible, reduce, progress]);

  return {
    opacity: progress.interpolate({
      inputRange: [0, 0.4, 1],
      outputRange: [0, 1, 1],
    }),
    transform: [
      {
        translateY: progress.interpolate({
          inputRange: [0, 1],
          outputRange: [distance, 0],
        }),
      },
    ],
  };
}

/**
 * An Animated.Value that springs to `target` with the glass spring (the tab
 * lens, segmented thumb, switch). Jumps straight there with Reduce Motion.
 * `native` uses the native driver (transforms and opacity only).
 */
export function useGlassSpring(
  target: number,
  {
    native = false,
    spring = GLASS_SPRING,
    jump,
  }: {
    native?: boolean;
    spring?: { speed: number; bounciness: number };
    /** When this changes (e.g. a measured width), jump instead of springing. */
    jump?: unknown;
  } = {},
) {
  const reduce = useReduceMotion();
  const value = React.useRef(new Animated.Value(target)).current;
  const first = React.useRef(true);
  const lastJump = React.useRef(jump);
  React.useEffect(() => {
    const jumped = lastJump.current !== jump;
    lastJump.current = jump;
    if (first.current || reduce || jumped) {
      first.current = false;
      value.setValue(target);
      return;
    }
    const animation = Animated.spring(value, {
      toValue: target,
      useNativeDriver: native,
      ...spring,
    });
    animation.start();
    return () => animation.stop();
  }, [target, reduce, value, native, spring, jump]);
  return value;
}
