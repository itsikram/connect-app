import React, { useEffect, useRef } from 'react';
import { Animated } from 'react-native';
import { useReduceMotion } from '../glass';

/** Ids already shown once, so a message scrolled back into view stays still. */
const shown = new Set<string>();
const FRESH_MS = 20000;

/**
 * Whether a message should pop in: none of its ids (server id, temporary id)
 * was shown before and it was only just sent. Marks the ids as shown.
 */
export function shouldAnimateMessage(ids: Array<string | null | undefined>, time: number, now: number = Date.now()) {
  const list = ids.filter((id): id is string => typeof id === 'string' && id.length > 0);
  if (!list.length) return false;
  const seen = list.some(id => shown.has(id));
  if (shown.size > 4000) shown.clear();
  list.forEach(id => shown.add(id));
  return !seen && Number.isFinite(time) && now - time < FRESH_MS;
}

type Props = {
  children: React.ReactNode;
  ids: Array<string | null | undefined>;
  time: number;
  /** Mine come in from the right, theirs from the left. */
  fromRight: boolean;
};

/** A new message slides up and settles with a light spring. */
export default function MessageAppear({ children, ids, time, fromRight }: Props) {
  const reduceMotion = useReduceMotion();
  // Decided once, when the cell first mounts.
  const animate = useRef<boolean | null>(null);
  if (animate.current === null) animate.current = shouldAnimateMessage(ids, time) && !reduceMotion;
  const progress = useRef(new Animated.Value(animate.current ? 0 : 1)).current;

  useEffect(() => {
    if (!animate.current) return;
    Animated.spring(progress, {
      toValue: 1,
      useNativeDriver: true,
      speed: 16,
      bounciness: 7,
    }).start();
  }, [progress]);

  return (
    <Animated.View
      style={{
        opacity: progress.interpolate({ inputRange: [0, 0.6, 1], outputRange: [0, 1, 1] }),
        transform: [
          { translateY: progress.interpolate({ inputRange: [0, 1], outputRange: [18, 0] }) },
          { translateX: progress.interpolate({ inputRange: [0, 1], outputRange: [fromRight ? 10 : -10, 0] }) },
          { scale: progress.interpolate({ inputRange: [0, 1], outputRange: [0.92, 1] }) },
        ],
      }}
    >
      {children}
    </Animated.View>
  );
}
