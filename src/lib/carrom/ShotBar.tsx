import React, { memo, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { PanResponder, StyleSheet, Text, View } from 'react-native';
import { ChessIcon } from '../chess/icons';
import { C } from '../chess/theme';
import { powerColor } from './AimGuide';
import { LEAST_POWER, type AimStore } from './aim';
import { MAX_POWER } from './physics';

const GRIP = 50;
/** The finger's way to full power, as parts of the bar: at most, and when it starts far to the right. */
const LONGEST = 0.75;
const SHORTEST = 0.4;
const END = 12;
const STEP = 100; // one step of a screen reader, and one tick of the phone

interface Props {
  store: AimStore;
  height: number;
  enabled: boolean;
  onPower: (power: number) => void;
  /** Ten percent more or less: something to feel. */
  onTick: () => void;
  onShoot: () => void;
}

/** Slide it for the power and let go to shoot. A tap does nothing, and sliding back calls it off. */
export const ShotBar: React.FC<Props> = memo(({ store, height, enabled, onPower, onTick, onShoot }) => {
  const { aim } = useSyncExternalStore(store.subscribe, store.get, store.get);
  const [width, setWidth] = useState(0);
  const [held, setHeld] = useState(false);
  const [drawn, setDrawn] = useState(false); // this finger has been far enough for a shot
  const sliding = useRef(false);
  const ready = enabled && Boolean(aim);
  const live = useRef({ ready, width, onPower, onTick, onShoot });
  live.current = { ready, width, onPower, onTick, onShoot };

  const responder = useMemo(() => {
    let reach = 1;
    let from = 0;
    const powerAt = (dx: number) => Math.round(Math.max(0, Math.min(1, dx / reach)) * MAX_POWER);
    const end = () => {
      sliding.current = false;
      setHeld(false);
      setDrawn(false);
    };
    return PanResponder.create({
      onStartShouldSetPanResponder: () => live.current.ready,
      onMoveShouldSetPanResponder: () => false,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: ({ nativeEvent }) => {
        const wide = live.current.width || 1;
        reach = Math.max(wide * SHORTEST, Math.min(wide * LONGEST, wide - nativeEvent.locationX - END));
        from = nativeEvent.pageX;
        sliding.current = true;
        setHeld(true);
      },
      onPanResponderMove: ({ nativeEvent }, { numberActiveTouches }) => {
        if (!sliding.current || !live.current.ready || numberActiveTouches > 1) return;
        const before = store.get().aim?.power || 0;
        // Not the responder's own dx: that adds up steps, and can count one twice.
        const power = powerAt(nativeEvent.pageX - from);
        if (power === before) return;
        if (Math.floor(power / STEP) !== Math.floor(before / STEP)) live.current.onTick();
        if (power >= LEAST_POWER) setDrawn(true);
        live.current.onPower(power);
      },
      onPanResponderRelease: ({ nativeEvent }) => {
        const was = sliding.current;
        end();
        if (!was || !live.current.ready) return;
        // The last bit of a quick way back may only come with the finger's leaving.
        const back = powerAt(nativeEvent.pageX - from) < LEAST_POWER;
        if (!back && (store.get().aim?.power || 0) >= LEAST_POWER) live.current.onShoot();
        else live.current.onPower(0);
      },
      onPanResponderTerminate: () => {
        const was = sliding.current;
        end();
        if (was && live.current.ready) live.current.onPower(0);
      },
    });
  }, [store]);

  // The turn is over or the game is paused: nothing stays drawn back.
  useEffect(() => {
    if (enabled) return;
    const { aim: now, mine } = store.get();
    if (sliding.current && now && mine) store.set({ aim: { ...now, power: 0 } });
    sliding.current = false;
    setHeld(false);
    setDrawn(false);
  }, [enabled, store]);

  const power = ready && aim ? aim.power : 0;
  const off = power < LEAST_POWER;
  const say = !held ? 'Slide to shoot' : off ? (drawn ? 'Let go to cancel' : 'Slide to shoot') : `${Math.round(power / 10)}%`;
  return (
    <View
      {...responder.panHandlers}
      onLayout={({ nativeEvent }) => setWidth(nativeEvent.layout.width)}
      testID="carrom-shot-bar"
      style={[styles.bar, { height }, !ready && styles.off]}
      accessible
      accessibilityRole="adjustable"
      accessibilityLabel="Power of the shot"
      accessibilityHint="Swipe up or down for the power, then double tap to shoot"
      accessibilityState={{ disabled: !ready }}
      accessibilityValue={{ min: 0, max: 100, now: Math.round(power / 10) }}
      accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }, { name: 'activate', label: 'Shoot' }]}
      onAccessibilityAction={({ nativeEvent: { actionName } }) => {
        if (!ready) return;
        if (actionName === 'activate') {
          if (power < LEAST_POWER) onPower(MAX_POWER / 2);
          onShoot();
        } else onPower(Math.max(0, Math.min(MAX_POWER, power + (actionName === 'increment' ? STEP : -STEP))));
      }}
    >
      <View
        pointerEvents="none"
        testID="carrom-shot-fill"
        style={[styles.fill, { width: GRIP + (Math.max(0, width - GRIP) * power) / MAX_POWER, backgroundColor: held && drawn && off ? C.muted : powerColor(power) }]}
      >
        {power === 0 && <ChessIcon name="next" size={22} strokeWidth={3} color={C.onAccent} />}
      </View>
      <Text pointerEvents="none" allowFontScaling={false} numberOfLines={1} style={[styles.text, power < 300 && styles.beside]}>
        {say}
      </Text>
    </View>
  );
});
ShotBar.displayName = 'ShotBar';

const styles = StyleSheet.create({
  // Left stays left in Arabic or Urdu: the finger goes to the right.
  bar: {
    flex: 1,
    direction: 'ltr',
    justifyContent: 'center',
    borderRadius: 18,
    borderWidth: 1,
    borderColor: C.line2,
    backgroundColor: C.raised2,
    overflow: 'hidden',
  },
  off: { opacity: 0.4 },
  fill: { position: 'absolute', left: 0, top: 0, bottom: 0, borderRadius: 17, alignItems: 'flex-end', justifyContent: 'center', paddingRight: 13 },
  text: {
    color: C.text,
    fontSize: 16,
    fontWeight: '800',
    textAlign: 'center',
    textShadowColor: 'rgba(4, 9, 16, 0.75)',
    textShadowRadius: 4,
  },
  beside: { paddingLeft: GRIP },
});
