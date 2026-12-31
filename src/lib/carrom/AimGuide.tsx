import React, { memo, useSyncExternalStore } from 'react';
import { StyleSheet, Text, View, type ViewStyle } from 'react-native';
import Svg, { Circle, Line, Path } from 'react-native-svg';
import { onScreen } from './flight';
import { BASE_Y, MAX_POWER, PIECE_R, STRIKER_R, aimLine } from './physics';
import type { AimStore } from './aim';
import type { Spot } from './types';

const LONGEST = 1420; // from one corner to the other
const LINE_W = 9;
const DOT_R = 4;
const DOT_GAP = 24;
const DOTS = Array.from({ length: Math.floor((LONGEST - LINE_W) / DOT_GAP) + 1 }, (_, i) => LINE_W / 2 + i * DOT_GAP);
const DOTS_PATH = DOTS.map((x) => `M${x - DOT_R} ${LINE_W / 2}a${DOT_R} ${DOT_R} 0 1 0 ${DOT_R * 2} 0a${DOT_R} ${DOT_R} 0 1 0 ${-DOT_R * 2} 0Z`).join('');
const ARROW = 96;
const ARROW_W = 34;
const RING = STRIKER_R + 14;
const RING_W = 9;
const RING_HALF = RING + RING_W;
const ROUND = 2 * Math.PI * RING;

/** Soft, firm, hard. */
export const powerColor = (power: number) => (power < MAX_POWER * 0.45 ? '#12C8EA' : power < MAX_POWER * 0.78 ? '#F5B81F' : '#F0414F');

// Both are drawn once and then only turned and cut to length: a picture of the
// whole board for every step of the finger would be too much for a small phone.
// "slice" from the left: a phone rounds this very low picture to whole pixels,
// and would else shrink all of it to fit and move it away from the striker.
const Dots: React.FC<{ unit: number }> = memo(({ unit }) => (
  <Svg width={LONGEST * unit} height={LINE_W * unit} viewBox={`0 0 ${LONGEST} ${LINE_W}`} preserveAspectRatio="xMinYMid slice">
    <Path d={DOTS_PATH} fill="#FFFFFF" />
  </Svg>
));
Dots.displayName = 'Dots';
const Arrow: React.FC<{ unit: number }> = memo(({ unit }) => (
  <Svg width={ARROW * unit} height={ARROW_W * unit} viewBox={`0 0 ${ARROW} ${ARROW_W}`}>
    <Line x1={4} y1={ARROW_W / 2} x2={ARROW - 26} y2={ARROW_W / 2} stroke="#FFFFFF" strokeWidth={8} strokeLinecap="round" />
    <Path d={`M${ARROW - 34} 3L${ARROW - 3} ${ARROW_W / 2}L${ARROW - 34} ${ARROW_W - 3}Z`} fill="#FFFFFF" />
  </Svg>
));
Arrow.displayName = 'Arrow';

/** A strip that starts at (x, y) and points along (ux, uy). */
const strip = (x: number, y: number, ux: number, uy: number, length: number, height: number): ViewStyle => ({
  left: x,
  top: y - height / 2,
  width: length,
  height,
  // Turned about its start, not its middle.
  transform: [{ translateX: -length / 2 }, { rotate: `${Math.atan2(uy, ux)}rad` }, { translateX: length / 2 }],
});

interface Props {
  store: AimStore;
  pieces: (Spot | null)[];
  seat: number;
  unit: number;
  turned: boolean;
}

/**
 * The aim of whoever plays: a dotted line to the first contact and the power
 * around the striker. For the player's own aim also where the striker will be
 * then, and the way that piece will go. Follows the finger by itself.
 */
export const AimGuide: React.FC<Props> = memo(({ store, pieces, seat, unit, turned }) => {
  const { x, aim, mine } = useSyncExternalStore(store.subscribe, store.get, store.get);
  if (!aim) return null;
  const view = { unit, turned };
  const way = turned ? -1 : 1;
  const length = Math.hypot(aim.dx, aim.dy) || 1;
  const ux = (aim.dx / length) * way;
  const uy = (aim.dy / length) * way;
  const meet = aimLine(pieces, seat, { x, ...aim });
  const [sx, sy] = onScreen(x, BASE_Y[seat], view);
  const [gx, gy] = onScreen(meet.x, meet.y, view);
  const from = (RING_HALF + 8) * unit;
  const drawn = aim.power > 1; // else it is only a direction
  const run = Math.max(0, Math.hypot(gx - sx, gy - sy) - from - (mine ? STRIKER_R * unit : 0));
  const color = powerColor(aim.power);
  const ringSize = RING_HALF * 2 * unit;
  const ghost = STRIKER_R * 2 * unit;
  // The number stands on the player's own side, clear of the line.
  const label = sy + (uy < 0 ? 1 : -1) * (RING_HALF * unit + 11);
  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="none" testID="carrom-aim">
      <View style={[styles.strip, strip(sx + ux * from, sy + uy * from, ux, uy, run, LINE_W * unit)]}>
        <Dots unit={unit} />
      </View>
      {mine && <View testID="carrom-ghost" style={[styles.ghost, { left: gx - ghost / 2, top: gy - ghost / 2, width: ghost, height: ghost, borderRadius: ghost / 2 }]} />}
      {mine && meet.hit !== null && (
        <View
          style={[
            styles.strip,
            strip(
              // From the edge of the piece, on its way.
              gx + meet.nx * way * (STRIKER_R + PIECE_R * 2 + 6) * unit,
              gy + meet.ny * way * (STRIKER_R + PIECE_R * 2 + 6) * unit,
              meet.nx * way,
              meet.ny * way,
              ARROW * unit,
              ARROW_W * unit,
            ),
          ]}
        >
          <Arrow unit={unit} />
        </View>
      )}
      {drawn && (
      <View style={[styles.ring, { left: sx - ringSize / 2, top: sy - ringSize / 2 }]}>
        <Svg width={ringSize} height={ringSize} viewBox={`${-RING_HALF} ${-RING_HALF} ${RING_HALF * 2} ${RING_HALF * 2}`}>
          <Circle r={RING} fill="none" stroke="#0A111C" strokeOpacity={0.4} strokeWidth={RING_W} />
          <Circle
            r={RING}
            fill="none"
            stroke={color}
            strokeWidth={RING_W}
            strokeLinecap="round"
            strokeDasharray={[(ROUND * aim.power) / MAX_POWER, ROUND]}
            rotation={-90}
          />
        </Svg>
      </View>
      )}
      {drawn && (
      <View style={[styles.label, { left: sx - 22, top: label - 9, borderColor: color }]}>
        <Text allowFontScaling={false} style={styles.labelText} testID="carrom-power">
          {Math.round(aim.power / 10)}
        </Text>
      </View>
      )}
    </View>
  );
});
AimGuide.displayName = 'AimGuide';

const styles = StyleSheet.create({
  strip: { position: 'absolute', overflow: 'hidden', opacity: 0.92 },
  ghost: { position: 'absolute', borderWidth: 2, borderColor: 'rgba(255, 255, 255, 0.95)', backgroundColor: 'rgba(18, 200, 234, 0.35)' },
  ring: { position: 'absolute' },
  label: {
    position: 'absolute',
    width: 44,
    height: 18,
    borderRadius: 9,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(10, 17, 28, 0.86)',
  },
  labelText: { color: '#FFFFFF', fontSize: 11.5, lineHeight: 15, fontWeight: '800' },
});
