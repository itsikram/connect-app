import React, { useLayoutEffect, useRef, useSyncExternalStore } from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import { useIsFocused } from '@react-navigation/native';

type TargetRef = React.RefObject<React.ComponentRef<typeof View> | null>;

/**
 * Android 12+ can blur what is behind a bar, but only a view that was set up
 * for it (older versions are too slow at it and keep the solid bar).
 */
export const ANDROID_CAN_BLUR =
  Platform.OS === 'android' && Number(Platform.Version) >= 31;

let BlurTargetView: React.ComponentType<any> | null = null;
if (ANDROID_CAN_BLUR) {
  try {
    BlurTargetView = require('expo-blur').BlurTargetView;
  } catch (_) {
    // A build without the module keeps the solid bars.
  }
}

// The focused screen of each tab, for the bar that floats over it.
const targets = new Map<string, TargetRef>();
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

/** What a bar over this tab can blur now; undefined means it stays solid. */
export function useGlassBlurTarget(tab?: string): TargetRef | undefined {
  return useSyncExternalStore(subscribe, () =>
    tab ? targets.get(tab) : undefined,
  );
}

function BlurTarget({
  tab,
  children,
}: {
  tab: string;
  children: React.ReactNode;
}) {
  const ref = useRef<React.ComponentRef<typeof View>>(null);
  const isFocused = useIsFocused();

  useLayoutEffect(() => {
    if (!isFocused) return undefined;
    targets.set(tab, ref);
    listeners.forEach(listener => listener());
    return () => {
      if (targets.get(tab) !== ref) return;
      targets.delete(tab);
      listeners.forEach(listener => listener());
    };
  }, [isFocused, tab]);

  const Target = BlurTargetView as React.ComponentType<any>;
  return (
    <Target ref={ref} style={styles.fill}>
      {children}
    </Target>
  );
}

/**
 * Lets the header of `tab` blur this screen on Android. Keep it off screens
 * that show a camera or video: those draw outside the normal view tree.
 */
export function withGlassBlur<P extends object>(
  tab: string,
  Screen: React.ComponentType<P>,
): React.ComponentType<P> {
  if (!BlurTargetView) return Screen;
  return function GlassBlurScreen(props: P) {
    return (
      <BlurTarget tab={tab}>
        <Screen {...props} />
      </BlurTarget>
    );
  };
}

const styles = StyleSheet.create({ fill: { flex: 1 } });
