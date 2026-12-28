// Power, spin and fine aim.
import React, { memo, useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View, type GestureResponderEvent } from 'react-native';
import { C } from '../../chess/theme';
import { useAim, type AimStore } from './aimStore';
import { turnAim } from './geometry';

/** Less than this and the cue is put back without a shot. */
export const LEAST_POWER = 40;
const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));

/** Pull the cue down and let go. */
export const PowerBar = memo(({ store, height, enabled, onShoot }: { store: AimStore; height: number; enabled: boolean; onShoot: () => void }) => {
  const { power } = useAim(store);
  const start = useRef<number | null>(null);
  const live = useRef({ enabled, onShoot });
  live.current = { enabled, onShoot };
  useEffect(() => {
    if (!enabled) start.current = null;
  }, [enabled]);
  const release = () => {
    if (start.current === null) return;
    start.current = null;
    if (live.current.enabled && store.get().power >= LEAST_POWER) live.current.onShoot();
    else store.set({ power: 0 });
  };
  const step = (by: number) => store.set({ power: clamp(store.get().power + by, 0, 1000) });
  return (
    <View
      testID="pool-power"
      style={[styles.power, { height }, !enabled && styles.off]}
      accessible
      accessibilityRole="adjustable"
      accessibilityLabel="Shot power. Pull down and let go to shoot."
      accessibilityValue={{ min: 0, max: 100, now: Math.round(power / 10) }}
      accessibilityState={{ disabled: !enabled }}
      accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }, { name: 'activate', label: 'Shoot' }]}
      onAccessibilityAction={({ nativeEvent }) => {
        if (!live.current.enabled) return;
        if (nativeEvent.actionName === 'increment') step(100);
        else if (nativeEvent.actionName === 'decrement') step(-100);
        else if (nativeEvent.actionName === 'activate') {
          if (store.get().power < LEAST_POWER) store.set({ power: 500 });
          live.current.onShoot();
        }
      }}
      onStartShouldSetResponder={() => live.current.enabled}
      onResponderTerminationRequest={() => false}
      onResponderGrant={(e: GestureResponderEvent) => {
        start.current = e.nativeEvent.pageY;
      }}
      onResponderMove={(e: GestureResponderEvent) => {
        if (start.current === null || !live.current.enabled) return;
        store.set({ power: clamp(Math.round(((e.nativeEvent.pageY - start.current) / (height * 0.75)) * 1000), 0, 1000) });
      }}
      onResponderRelease={release}
      onResponderTerminate={() => {
        start.current = null;
        store.set({ power: 0 });
      }}
    >
      <View pointerEvents="none" style={[styles.fill, { height: `${power / 10}%`, backgroundColor: power < 450 ? '#12C8EA' : power < 780 ? '#F5B81F' : '#F0414F' }]} />
      <View pointerEvents="none" style={styles.rod} />
      <Text pointerEvents="none" style={styles.percent} allowFontScaling={false}>
        {power ? `${Math.round(power / 10)}%` : 'Pull'}
      </Text>
    </View>
  );
});
PowerBar.displayName = 'PowerBar';

const SpinDot = ({ top, side, size }: { top: number; side: number; size: number }) => (
  <View style={[styles.ball, { width: size, height: size, borderRadius: size / 2 }]} pointerEvents="none">
    <View style={[styles.dot, { left: size / 2 - size * 0.11 + (side / 100) * size * 0.33, top: size / 2 - size * 0.11 - (top / 100) * size * 0.33, width: size * 0.22, height: size * 0.22, borderRadius: size * 0.11 }]} />
  </View>
);

export const SpinButton = memo(({ store, enabled, onPress }: { store: AimStore; enabled: boolean; onPress: () => void }) => {
  const { top, side } = useAim(store);
  return (
    <Pressable testID="pool-spin" disabled={!enabled} onPress={onPress} style={[styles.button, !enabled && styles.off]} accessibilityRole="button" accessibilityLabel={`Spin. ${spinText(top, side)}`} accessibilityState={{ disabled: !enabled }}>
      <SpinDot top={top} side={side} size={32} />
      <Text style={styles.caption} allowFontScaling={false}>
        Spin
      </Text>
    </Pressable>
  );
});
SpinButton.displayName = 'SpinButton';

export const spinText = (top: number, side: number) => {
  const parts = [top > 0 ? 'Follow' : top < 0 ? 'Back' : '', side > 0 ? 'Right' : side < 0 ? 'Left' : ''].filter(Boolean);
  return parts.length ? parts.join(' and ') : 'No spin';
};

const PAD = 140;

/** Where the cue strikes the ball: up follows, down draws back. */
export const SpinPanel = ({ store, onClose }: { store: AimStore; onClose: () => void }) => {
  const { top, side } = useAim(store);
  const offset = useRef({ x: 0, y: 0 });
  const strike = (e: GestureResponderEvent) => {
    let x = (e.nativeEvent.pageX - offset.current.x - PAD / 2) / (PAD * 0.4);
    let y = (e.nativeEvent.pageY - offset.current.y - PAD / 2) / (PAD * 0.4);
    const far = Math.max(1, Math.hypot(x, y));
    x /= far;
    y /= far;
    store.set({ side: Math.round(x * 100) || 0, top: Math.round(-y * 100) || 0 });
  };
  const step = (dTop: number, dSide: number) => {
    const now = store.get();
    store.set({ top: clamp(now.top + dTop, -100, 100), side: clamp(now.side + dSide, -100, 100) });
  };
  const arrow = (id: string, label: string, text: string, dTop: number, dSide: number) => (
    <Pressable testID={`pool-spin-${id}`} style={styles.arrow} onPress={() => step(dTop, dSide)} accessibilityRole="button" accessibilityLabel={label}>
      <Text style={styles.glyph} allowFontScaling={false}>
        {text}
      </Text>
    </Pressable>
  );
  return (
    <View style={styles.over} testID="pool-spin-panel" accessibilityViewIsModal>
      <View style={styles.card}>
        <Text style={styles.title}>{spinText(top, side)}</Text>
        {arrow('up', 'More follow', '▲', 25, 0)}
        <View style={styles.row}>
          {arrow('left', 'More left spin', '◀', 0, -25)}
          <View
            testID="pool-spin-pad"
            onStartShouldSetResponder={() => true}
            onResponderTerminationRequest={() => false}
            onResponderGrant={(e) => {
              offset.current = { x: e.nativeEvent.pageX - e.nativeEvent.locationX, y: e.nativeEvent.pageY - e.nativeEvent.locationY };
              strike(e);
            }}
            onResponderMove={strike}
          >
            <SpinDot top={top} side={side} size={PAD} />
          </View>
          {arrow('right', 'More right spin', '▶', 0, 25)}
        </View>
        {arrow('down', 'More back spin', '▼', -25, 0)}
        <View style={styles.row}>
          <Pressable testID="pool-spin-centre" style={styles.wideButton} onPress={() => store.set({ top: 0, side: 0 })} accessibilityRole="button">
            <Text style={styles.label}>Centre</Text>
          </Pressable>
          <Pressable testID="pool-spin-done" style={[styles.wideButton, styles.main]} onPress={onClose} accessibilityRole="button">
            <Text style={[styles.label, styles.onMain]}>Done</Text>
          </Pressable>
        </View>
      </View>
    </View>
  );
};

/** One small step of the aim; held down it goes on. */
export const Nudge = ({ store, way, enabled }: { store: AimStore; way: -1 | 1; enabled: boolean }) => {
  const [held, setHeld] = useState(false);
  const turn = (degrees: number) => {
    const { dx, dy } = store.get();
    const next = (dx || dy) && turnAim(dx, dy, degrees * way);
    if (next) store.set(next);
  };
  const live = useRef(turn);
  live.current = turn;
  useEffect(() => {
    if (!held || !enabled) return undefined;
    const timer = setInterval(() => live.current(0.6), 60);
    return () => clearInterval(timer);
  }, [held, enabled]);
  return (
    <Pressable
      testID={way < 0 ? 'pool-aim-left' : 'pool-aim-right'}
      disabled={!enabled}
      style={[styles.button, !enabled && styles.off]}
      onPress={() => turn(0.25)}
      onLongPress={() => setHeld(true)}
      onPressOut={() => setHeld(false)}
      accessibilityRole="button"
      accessibilityLabel={way < 0 ? 'Turn the aim left' : 'Turn the aim right'}
      accessibilityState={{ disabled: !enabled }}
    >
      <Text style={styles.glyph} allowFontScaling={false}>
        {way < 0 ? '↺' : '↻'}
      </Text>
      <Text style={styles.caption} allowFontScaling={false}>
        Aim
      </Text>
    </Pressable>
  );
};

const styles = StyleSheet.create({
  off: { opacity: 0.4 },
  power: { width: 44, borderRadius: 14, borderWidth: 1, borderColor: C.line2, backgroundColor: C.raised, overflow: 'hidden', alignItems: 'center' },
  fill: { position: 'absolute', top: 0, left: 0, right: 0, opacity: 0.75 },
  rod: { position: 'absolute', top: 10, bottom: 26, width: 6, borderRadius: 3, backgroundColor: '#E2BC7E' },
  percent: { position: 'absolute', bottom: 6, color: C.text, fontSize: 11.5, fontWeight: '800' },
  button: { width: 46, height: 52, borderRadius: 14, borderWidth: 1, borderColor: C.line2, backgroundColor: C.raised, alignItems: 'center', justifyContent: 'center' },
  caption: { color: C.muted, fontSize: 10, fontWeight: '700' },
  glyph: { color: C.text, fontSize: 18, fontWeight: '800' },
  ball: { backgroundColor: '#F4F1E8' },
  dot: { position: 'absolute', backgroundColor: '#D5332B' },
  over: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(5, 9, 16, 0.6)' },
  card: { alignItems: 'center', gap: 4, padding: 10, borderRadius: 18, borderWidth: 1, borderColor: C.line2, backgroundColor: C.raised2 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  arrow: { width: 40, height: 30, alignItems: 'center', justifyContent: 'center' },
  title: { color: C.text, fontSize: 14, fontWeight: '800' },
  wideButton: { minWidth: 86, height: 40, borderRadius: 12, borderWidth: 1, borderColor: C.line2, alignItems: 'center', justifyContent: 'center' },
  main: { backgroundColor: C.accent, borderColor: C.accent },
  label: { color: C.text, fontSize: 14, fontWeight: '800' },
  onMain: { color: '#04131A' },
});
