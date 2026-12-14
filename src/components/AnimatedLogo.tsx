import React from 'react';
import {
  Animated,
  AppState,
  Easing,
  StyleSheet,
  View,
} from 'react-native';
import Svg, { Circle, Defs, LinearGradient, Rect, Stop } from 'react-native-svg';
import { useReduceMotion } from './glass/motion';

interface AnimatedLogoProps {
  size?: number;
  /** False while the logo is out of view, so the loop does not use battery. */
  active?: boolean;
}

// The symbol on a 100 x 100 grid. Same geometry as BrandLogo.js on the website.
const MAIN = { x: 33.5, y: 58.8, r: 12.5 };
const FAR = { x: 66.5, y: 32.8, r: 12 };
const STUB = { x: 58, y: 75.4 };
const LINK_WIDTH = 7.5;
const SIGNAL_R = 4.6;

const INTRO_MS = 1200;
const LOOP_MS = 3600;
const REST_MS = 3000;

// Every tab has its own header; the entrance plays once per app start.
let introPlayed = false;

const clamp = { extrapolate: 'clamp' as const };

/**
 * The animated Connect logo: the dots and lines draw themselves when the app
 * opens, then a signal travels between the dots every few seconds.
 *
 * Only transforms and opacity move, all on the native driver.
 */
const AnimatedLogo: React.FC<AnimatedLogoProps> = ({ size = 40, active = true }) => {
  const reduceMotion = useReduceMotion();
  const intro = React.useRef(new Animated.Value(introPlayed ? 1 : 0)).current;
  const loop = React.useRef(new Animated.Value(0)).current;
  const [foreground, setForeground] = React.useState(
    AppState.currentState !== 'background',
  );

  React.useEffect(() => {
    const subscription = AppState.addEventListener('change', state =>
      setForeground(state === 'active'),
    );
    return () => subscription?.remove?.();
  }, []);

  React.useEffect(() => {
    if (reduceMotion) {
      introPlayed = true;
      intro.setValue(1);
      loop.setValue(0);
      return undefined;
    }
    if (!active || !foreground) return undefined;

    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const runLoop = () => {
      loop.setValue(0);
      Animated.timing(loop, {
        toValue: 1,
        duration: LOOP_MS,
        easing: Easing.linear,
        useNativeDriver: true,
      }).start(({ finished }) => {
        if (finished && !stopped) timer = setTimeout(runLoop, REST_MS);
      });
    };

    if (introPlayed) {
      intro.setValue(1);
      timer = setTimeout(runLoop, REST_MS);
    } else {
      introPlayed = true;
      Animated.timing(intro, {
        toValue: 1,
        duration: INTRO_MS,
        easing: Easing.linear,
        useNativeDriver: true,
      }).start(({ finished }) => {
        if (finished && !stopped) timer = setTimeout(runLoop, 400);
      });
    }

    return () => {
      stopped = true;
      if (timer) clearTimeout(timer);
      intro.stopAnimation();
      loop.stopAnimation();
      // Never leave a half-drawn logo behind.
      intro.setValue(1);
      loop.setValue(0);
    };
  }, [active, foreground, intro, loop, reduceMotion]);

  const u = size / 100;

  const dot = (x: number, y: number, r: number) => ({
    position: 'absolute' as const,
    left: (x - r) * u,
    top: (y - r) * u,
    width: r * 2 * u,
    height: r * 2 * u,
    borderRadius: r * u,
  });

  // Twice as long as the line and centred on the main dot, with only the outer
  // half painted: scaling it then grows the line outwards from that dot.
  const link = (to: { x: number; y: number }) => {
    const dx = to.x - MAIN.x;
    const dy = to.y - MAIN.y;
    const length = Math.hypot(dx, dy) + LINK_WIDTH / 2;
    const angle = (Math.atan2(dy, dx) * 180) / Math.PI;
    return (
      <Animated.View
        style={[
          styles.link,
          {
            left: (MAIN.x - length) * u,
            top: (MAIN.y - LINK_WIDTH / 2) * u,
            width: length * 2 * u,
            height: LINK_WIDTH * u,
            opacity: linkOpacity,
            transform: [{ rotate: `${angle}deg` }, { scaleX: linkScale }],
          },
        ]}
      >
        <View
          style={[
            styles.white,
            { width: length * u, height: '100%', borderRadius: (LINK_WIDTH / 2) * u },
          ]}
        />
      </Animated.View>
    );
  };

  const mainScale = intro.interpolate({
    inputRange: [0, 0.25, 0.4],
    outputRange: [0.001, 1.12, 1],
    ...clamp,
  });
  const linkScale = intro.interpolate({
    inputRange: [0.25, 0.65],
    outputRange: [0.001, 1],
    ...clamp,
  });
  const linkOpacity = intro.interpolate({
    inputRange: [0.25, 0.3],
    outputRange: [0, 1],
    ...clamp,
  });
  const farScale = intro.interpolate({
    inputRange: [0.58, 0.85, 1],
    outputRange: [0.001, 1.12, 1],
    ...clamp,
  });
  // Scaled to almost nothing it would still show as a speck.
  const farOpacity = intro.interpolate({
    inputRange: [0.58, 0.6],
    outputRange: [0, 1],
    ...clamp,
  });

  const signalMove = { inputRange: [0.08, 0.34], ...clamp };
  const signalStyle = {
    opacity: loop.interpolate({
      inputRange: [0, 0.08, 0.34, 0.42],
      outputRange: [0, 1, 1, 0],
      ...clamp,
    }),
    transform: [
      {
        translateX: loop.interpolate({
          ...signalMove,
          outputRange: [0, (FAR.x - MAIN.x) * u],
        }),
      },
      {
        translateY: loop.interpolate({
          ...signalMove,
          outputRange: [0, (FAR.y - MAIN.y) * u],
        }),
      },
    ],
  };
  const rippleStyle = {
    opacity: loop.interpolate({
      inputRange: [0.32, 0.36, 0.62],
      outputRange: [0, 0.85, 0],
      ...clamp,
    }),
    transform: [
      {
        scale: loop.interpolate({
          inputRange: [0.32, 0.62],
          outputRange: [1, 1.75],
          ...clamp,
        }),
      },
    ],
  };
  const shineStyle = {
    transform: [
      {
        translateX: loop.interpolate({
          inputRange: [0.6, 1],
          outputRange: [-size, size * 1.4],
          ...clamp,
        }),
      },
      { rotate: '20deg' },
    ],
  };

  return (
    <View
      testID="animated-logo"
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={[styles.badge, { width: size, height: size, borderRadius: size / 2 }]}
    >
      <Svg width={size} height={size} viewBox="0 0 100 100" style={styles.fill}>
        <Defs>
          <LinearGradient id="connectLogoBg" x1="0.1" y1="0" x2="0.85" y2="1">
            <Stop offset="0" stopColor="#12c8ff" />
            <Stop offset="0.5" stopColor="#0a84ff" />
            <Stop offset="1" stopColor="#1238e0" />
          </LinearGradient>
        </Defs>
        <Circle cx="50" cy="50" r="50" fill="url(#connectLogoBg)" />
      </Svg>

      <Animated.View
        style={[
          styles.shine,
          { top: -size * 0.2, width: size * 0.36, height: size * 1.4 },
          shineStyle,
        ]}
      >
        <Svg width="100%" height="100%">
          <Defs>
            <LinearGradient id="connectLogoShine" x1="0" y1="0" x2="1" y2="0">
              <Stop offset="0" stopColor="#fff" stopOpacity="0" />
              <Stop offset="0.5" stopColor="#fff" stopOpacity="0.45" />
              <Stop offset="1" stopColor="#fff" stopOpacity="0" />
            </LinearGradient>
          </Defs>
          <Rect width="100%" height="100%" fill="url(#connectLogoShine)" />
        </Svg>
      </Animated.View>

      {link(FAR)}
      {link(STUB)}
      <Animated.View
        style={[dot(FAR.x, FAR.y, FAR.r), styles.ripple, rippleStyle]}
      />
      <Animated.View
        style={[
          dot(MAIN.x, MAIN.y, MAIN.r),
          styles.white,
          { transform: [{ scale: mainScale }] },
        ]}
      />
      <Animated.View
        style={[
          dot(FAR.x, FAR.y, FAR.r),
          styles.white,
          { opacity: farOpacity, transform: [{ scale: farScale }] },
        ]}
      />
      <Animated.View
        style={[dot(MAIN.x, MAIN.y, SIGNAL_R), styles.signal, signalStyle]}
      />
    </View>
  );
};

const styles = StyleSheet.create({
  badge: { overflow: 'hidden' },
  fill: { position: 'absolute', left: 0, top: 0 },
  shine: { position: 'absolute', left: 0 },
  link: { position: 'absolute', alignItems: 'flex-end' },
  white: { backgroundColor: '#FFFFFF' },
  ripple: { borderWidth: 1, borderColor: '#FFFFFF' },
  signal: { backgroundColor: '#0A6CFF' },
});

export default AnimatedLogo;
