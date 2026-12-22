import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Easing, StyleSheet, View } from 'react-native';
import { useSocket } from '../contexts/SocketContext';
import {
  RAINBOW_MS,
  createMoodWatcher,
  layoutMoodRainbow,
  type MoodRainbowLayout,
} from '../lib/moodRainbow';
import { useReduceMotion } from './glass/motion';

type Burst = MoodRainbowLayout & { id: number; emoji: string };

/** One burst: a single native-driven value moves every emoji. */
const RainbowBurst = ({ burst, onEnd }: { burst: Burst; onEnd: () => void }) => {
  const progress = useRef(new Animated.Value(0)).current;
  const onEndRef = useRef(onEnd);
  onEndRef.current = onEnd;

  useEffect(() => {
    const animation = Animated.timing(progress, {
      toValue: 1,
      duration: RAINBOW_MS,
      easing: Easing.linear,
      useNativeDriver: true,
      isInteraction: false,
    });
    animation.start();
    // Every emoji is invisible by then.
    const timer = setTimeout(() => onEndRef.current(), RAINBOW_MS);
    return () => {
      clearTimeout(timer);
      animation.stop();
    };
  }, [progress]);

  // Built once: the values move on the native side, without another render.
  return useMemo(() => {
    const along = (outputRange: number[]) =>
      progress.interpolate({ inputRange: burst.moments, outputRange });
    return (
      <>
        {burst.flakes.map((flake, index) => (
          <Animated.Text
            key={index}
            allowFontScaling={false}
            style={[
              styles.emoji,
              {
                width: burst.box,
                height: burst.box,
                fontSize: burst.size,
                lineHeight: burst.box,
                opacity: along(flake.opacity),
                transform: [
                  { translateX: along(flake.x) },
                  { translateY: along(flake.y) },
                  {
                    rotate: progress.interpolate({
                      inputRange: burst.moments,
                      outputRange: flake.rotate.map(degrees => `${degrees}deg`),
                    }),
                  },
                  { scale: along(flake.scale) },
                ],
              },
            ]}
          >
            {burst.emoji}
          </Animated.Text>
        ))}
      </>
    );
  }, [burst, progress]);
};

/**
 * Every new expression of the friend sweeps across the open chat as an arc of
 * its emoji and falls away. A newer one replaces the one that is playing.
 * `active` is false while the chat is not on screen: nothing plays then.
 */
const MoodRainbow = ({ friendId, active }: { friendId?: string; active: boolean }) => {
  const { on, off, isConnected } = useSocket();
  const reduceMotion = useReduceMotion();
  const watcher = useRef(createMoodWatcher()).current;
  const area = useRef({ width: 0, height: 0 });
  const count = useRef(0);
  const [burst, setBurst] = useState<Burst | null>(null);
  const canPlay = active && !reduceMotion;
  const canPlayRef = useRef(canPlay);
  canPlayRef.current = canPlay;

  // Another chat, or not on screen any more: what was playing is over.
  useEffect(() => () => setBurst(null), [friendId, canPlay]);

  useEffect(() => {
    const handleEmotionChange = (data: any) => {
      const emoji = watcher.next(data, friendId);
      const { width, height } = area.current;
      if (!emoji || !canPlayRef.current || !width || !height) return;
      count.current += 1;
      setBurst({ id: count.current, emoji, ...layoutMoodRainbow(width, height) });
    };
    on('emotion_change', handleEmotionChange);
    return () => off('emotion_change', handleEmotionChange);
  }, [friendId, isConnected, on, off, watcher]);

  return (
    <View
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={styles.overlay}
      onLayout={event => {
        area.current = event.nativeEvent.layout;
      }}
    >
      {burst ? <RainbowBurst key={burst.id} burst={burst} onEnd={() => setBurst(null)} /> : null}
    </View>
  );
};

const styles = StyleSheet.create({
  overlay: {
    ...StyleSheet.absoluteFill,
    overflow: 'hidden',
    zIndex: 3,
  },
  emoji: {
    position: 'absolute',
    top: 0,
    left: 0,
    textAlign: 'center',
    includeFontPadding: false,
  },
});

export default MoodRainbow;
