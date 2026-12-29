import React, { memo, useMemo, useRef, useSyncExternalStore } from 'react';
import { PanResponder, StyleSheet, View } from 'react-native';
import Svg, { Circle, Line, Rect } from 'react-native-svg';
import { COLORS, FRAME } from './art';
import { WHOLE } from './BoardArt';
import { halfOf, PieceArt } from './PieceArt';
import { BASE_MAX_X, BASE_MIN_X, PIECE_R, SIZE } from './physics';
import type { AimStore } from './aim';

const HALF = 30; // half the height of the track, in board units
const EDGE = 44; // how far it goes on past the ends of the line
const LEFT = BASE_MIN_X - EDGE;
const LONG = BASE_MAX_X - BASE_MIN_X + EDGE * 2;
const STEP = 30; // one step of a screen reader

/** The board's own line once more, with room for a finger. */
const Track: React.FC<{ unit: number }> = memo(({ unit }) => (
  <Svg width={LONG * unit} height={HALF * 2 * unit} viewBox={`${LEFT} ${-HALF} ${LONG} ${HALF * 2}`}>
    <Rect x={LEFT} y={-HALF} width={LONG} height={HALF * 2} rx={HALF} fill={COLORS.wood} />
    <Line x1={BASE_MIN_X} y1={PIECE_R} x2={BASE_MAX_X} y2={PIECE_R} stroke={COLORS.ink} strokeWidth={5} />
    <Line x1={BASE_MIN_X} y1={-PIECE_R} x2={BASE_MAX_X} y2={-PIECE_R} stroke={COLORS.ink} strokeWidth={2.5} />
    {[BASE_MIN_X, BASE_MAX_X].map((x) => (
      <Circle key={x} cx={x} cy={0} r={PIECE_R * 0.72} fill={COLORS.red} stroke={COLORS.ink} strokeWidth={3} />
    ))}
  </Svg>
));
Track.displayName = 'Track';

interface Props {
  store: AimStore;
  /** Width of the board with its frame; the slider stands right under it. */
  size: number;
  height: number;
  /** The board is turned for the player at the top: left stays left. */
  turned: boolean;
  /** This player may place the striker now. */
  enabled: boolean;
  /** Where on the line, in board units. The striker takes the nearest free place. */
  onPlace: (x: number) => void;
  /** The finger has put the striker down somewhere else. */
  onPlaced?: () => void;
  /** One step along the line, for screen readers. */
  onStep: (step: number) => void;
}

/** Moves the striker along the player's line. */
export const PlaceSlider: React.FC<Props> = memo(({ store, size, height, turned, enabled, onPlace, onPlaced, onStep }) => {
  const { x } = useSyncExternalStore(store.subscribe, store.get, store.get);
  const unit = size / WHOLE;
  const live = useRef({ unit, turned, enabled, onPlace, onPlaced });
  live.current = { unit, turned, enabled, onPlace, onPlaced };

  const responder = useMemo(() => {
    let from = 0;
    let lifted = 0;
    const putDown = () => {
      if (store.get().x !== lifted) live.current.onPlaced?.();
    };
    const place = (at: number) => {
      const now = live.current;
      if (!now.enabled) return;
      const seen = at / now.unit - FRAME;
      now.onPlace(now.turned ? SIZE - seen : seen);
    };
    return PanResponder.create({
      onStartShouldSetPanResponder: () => live.current.enabled,
      onMoveShouldSetPanResponder: () => false,
      // Neither a scrolling page nor the swipe back may take the striker away.
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: (event) => {
        from = event.nativeEvent.locationX;
        lifted = store.get().x;
        place(from);
      },
      onPanResponderMove: (_event, move) => place(from + move.dx),
      onPanResponderRelease: putDown,
      onPanResponderTerminate: putDown,
    });
  }, [store]);

  const seen = turned ? SIZE - x : x;
  const percent = Math.round(((seen - BASE_MIN_X) / (BASE_MAX_X - BASE_MIN_X)) * 100);
  const knob = halfOf('s') * 2 * unit * 1.25;
  return (
    <View
      {...responder.panHandlers}
      style={[styles.row, { width: size, height }, !enabled && styles.off]}
      testID="carrom-slider"
      accessible
      accessibilityRole="adjustable"
      accessibilityLabel="Place of the striker"
      accessibilityHint="Swipe up or down to move it along your line"
      accessibilityState={{ disabled: !enabled }}
      accessibilityValue={{ min: 0, max: 100, now: percent, text: `${percent} percent from the left` }}
      accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
      onAccessibilityAction={({ nativeEvent: { actionName } }) => {
        if (!enabled) return;
        const right = actionName === 'increment' ? 1 : -1;
        onStep(STEP * right * (turned ? -1 : 1));
      }}
    >
      {/* The finger's place is measured from the row, so nothing inside it takes a touch. */}
      <View pointerEvents="none" style={[styles.part, { left: (FRAME + LEFT) * unit, top: height / 2 - HALF * unit }]}>
        <Track unit={unit} />
      </View>
      {enabled && (
        <View
          pointerEvents="none"
          testID="carrom-knob"
          style={[styles.part, { left: -knob / 2, top: (height - knob) / 2, transform: [{ translateX: (FRAME + seen) * unit }] }]}
        >
          <PieceArt kind="s" size={knob} />
        </View>
      )}
    </View>
  );
});
PlaceSlider.displayName = 'PlaceSlider';

const styles = StyleSheet.create({
  row: { alignSelf: 'center', direction: 'ltr' },
  off: { opacity: 0.4 },
  part: { position: 'absolute' },
});
