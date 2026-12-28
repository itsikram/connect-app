// The cue stick and the guide: where the cue ball goes, what it touches first
// and where that ball goes. Plain views only, so a moving finger costs little.
import React, { memo, useEffect, useMemo } from 'react';
import { Animated, StyleSheet, View, type ViewStyle } from 'react-native';
import { useAim, type AimStore } from './aimStore';
import { physics, rules, type Ball } from './engine';
import { LEAD_MS } from './flight';
import { dirOnScreen, toScreen, type View2D } from './geometry';

const { R } = physics;
const STICK = 820;
const STICK_W = 24;
const GAP = 16;
const PULL = 260;

/** A strip that starts at (x, y) and points along (ux, uy). */
const strip = (x: number, y: number, ux: number, uy: number, length: number, height: number): ViewStyle => ({
  left: x,
  top: y - height / 2,
  width: length,
  height,
  // Turned about its start, not its middle.
  transform: [{ translateX: -length / 2 }, { rotate: `${Math.atan2(uy, ux)}rad` }, { translateX: length / 2 }],
});

const Wood = ({ u }: { u: number }) => (
  <View style={styles.stick}>
    <View style={[styles.tip, { width: 10 * u }]} />
    <View style={[styles.ferrule, { width: 30 * u }]} />
    <View style={styles.shaft} />
    <View style={styles.butt} />
  </View>
);

/** The stick behind the ball, the tip `back` table units from its middle. */
const stickAt = (bx: number, by: number, ux: number, uy: number, back: number, u: number) =>
  strip(bx - ux * back * u, by - uy * back * u, -ux, -uy, STICK * u, Math.max(3, STICK_W * u));

interface Props {
  store: AimStore;
  balls: Ball[];
  need: string;
  view: View2D;
  /** This player aims: show what the shot would do. */
  mine: boolean;
}

export const AimLayer = memo(({ store, balls, need, view, mine }: Props) => {
  const aim = useAim(store);
  const x = aim.x ?? balls[0]?.[0];
  const y = aim.y ?? balls[0]?.[1];
  if ((!aim.dx && !aim.dy) || x === undefined || y === undefined) return null;
  const { u, turned } = view;
  const meet = physics.aimLine(balls, { dx: aim.dx, dy: aim.dy, top: aim.top, x, y });
  const [sx, sy] = toScreen(x, y, view);
  const [gx, gy] = toScreen(meet.x, meet.y, view);
  const length = Math.hypot(aim.dx, aim.dy);
  const [ux, uy] = dirOnScreen(aim.dx / length, aim.dy / length, turned);
  const wrong = meet.ball !== null && !rules.mayHit(need, meet.ball);
  const size = R * 2 * u;
  const run = Math.max(0, Math.hypot(gx - sx, gy - sy) - size);

  const line = (fromX: number, fromY: number, dx: number, dy: number, units: number, key: string, color: string) => {
    const part = Math.hypot(dx, dy);
    if (!(part > 0)) return null;
    const [ax, ay] = dirOnScreen(dx / part, dy / part, turned);
    return <View key={key} style={[styles.line, strip(fromX, fromY, ax, ay, units * u, 2), { backgroundColor: color }]} />;
  };
  let after: React.ReactNode = null;
  if (mine && meet.ball !== null && !wrong && meet.object) {
    const [tx, ty] = toScreen(balls[meet.ball]![0], balls[meet.ball]![1], view);
    after = line(tx, ty, meet.object.x, meet.object.y, 90 + 260 * Math.hypot(meet.object.x, meet.object.y), 'object', '#FFD45E');
  }

  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="none" testID="pool-aim">
      <View style={[styles.line, strip(sx + ux * size * 0.5, sy + uy * size * 0.5, ux, uy, run, 1.5), styles.way]} />
      <View testID={wrong ? 'pool-ghost-wrong' : 'pool-ghost'} style={[styles.ghost, wrong && styles.wrong, { left: gx - size / 2, top: gy - size / 2, width: size, height: size, borderRadius: size / 2 }]} />
      {after}
      {mine && meet.cue && line(gx, gy, meet.cue.x, meet.cue.y, 130, 'cue', 'rgba(255, 255, 255, 0.55)')}
      <View testID="pool-stick" style={[styles.line, stickAt(sx, sy, ux, uy, R + GAP + (aim.power / 1000) * PULL, u)]}>
        <Wood u={u} />
      </View>
    </View>
  );
});
AimLayer.displayName = 'AimLayer';

/** The stick hitting the ball, then going away, while a shot starts. */
export const Strike = memo(({ from, shot, view }: { from: Ball[]; shot: { dx: number; dy: number; power: number }; view: View2D }) => {
  const time = useMemo(() => new Animated.Value(0), []);
  useEffect(() => {
    const run = Animated.timing(time, { toValue: LEAD_MS * 3, duration: LEAD_MS * 3, useNativeDriver: true, isInteraction: false });
    run.start();
    return () => run.stop();
  }, [time]);
  if (!from[0]) return null;
  const [sx, sy] = toScreen(from[0][0], from[0][1], view);
  const length = Math.hypot(shot.dx, shot.dy);
  const [ux, uy] = dirOnScreen(shot.dx / length, shot.dy / length, view.turned);
  const back = (shot.power / 1000) * PULL * view.u;
  return (
    <Animated.View
      pointerEvents="none"
      style={[
        StyleSheet.absoluteFill,
        {
          opacity: time.interpolate({ inputRange: [0, LEAD_MS * 2, LEAD_MS * 3], outputRange: [1, 1, 0] }),
          transform: [
            { translateX: time.interpolate({ inputRange: [0, LEAD_MS], outputRange: [-ux * back, ux * GAP * view.u], extrapolate: 'clamp' }) },
            { translateY: time.interpolate({ inputRange: [0, LEAD_MS], outputRange: [-uy * back, uy * GAP * view.u], extrapolate: 'clamp' }) },
          ],
        },
      ]}
    >
      <View style={[styles.line, stickAt(sx, sy, ux, uy, R + GAP, view.u)]}>
        <Wood u={view.u} />
      </View>
    </Animated.View>
  );
});
Strike.displayName = 'Strike';

const styles = StyleSheet.create({
  line: { position: 'absolute' },
  way: { backgroundColor: 'rgba(255, 255, 255, 0.85)' },
  ghost: { position: 'absolute', borderWidth: 1.5, borderColor: '#FFFFFF', backgroundColor: 'rgba(255, 255, 255, 0.18)' },
  wrong: { borderColor: '#FF5A68', backgroundColor: 'rgba(240, 65, 79, 0.45)' },
  stick: { flex: 1, flexDirection: 'row', borderRadius: 3, overflow: 'hidden' },
  tip: { backgroundColor: '#3E7FB5' },
  ferrule: { backgroundColor: '#F4F1E8' },
  shaft: { flex: 3, backgroundColor: '#E2BC7E' },
  butt: { flex: 2, backgroundColor: '#3A2416' },
});
