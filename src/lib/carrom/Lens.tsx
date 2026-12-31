import React, { memo, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { StyleSheet, View } from 'react-native';
import Svg, { Circle, Line } from 'react-native-svg';
import { BoardShapes } from './BoardArt';
import { PIECES, RINGS } from './art';
import { onScreen } from './flight';
import { BASE_Y, PIECE_R, SIZE, STRIKER_R, aimLine, kindOf } from './physics';
import type { AimStore } from './aim';
import type { Spot } from './types';

const ZOOM = 2.5;
const STAYS_MS = 1500;
const UNITS = { unit: 1 };
/** The lens changes corners only once the contact is well over the middle. */
const SLACK = 60;

interface Props {
  store: AimStore;
  pieces: (Spot | null)[];
  seat: number;
  unit: number;
  turned: boolean;
}

/**
 * The spot where the striker will meet a piece, larger, in the top corner away
 * from it. It is there while this player aims, and for a moment after.
 */
export const Lens: React.FC<Props> = memo(({ store, pieces, seat, unit, turned }) => {
  const { x, aim, mine, look, held } = useSyncExternalStore(store.subscribe, store.get, store.get);
  const [open, setOpen] = useState(false);
  const seen = useRef(look);
  const left = useRef(true);
  useEffect(() => {
    if (look === seen.current) return undefined;
    setOpen(true);
    if (held) return undefined;
    const timer = setTimeout(() => {
      seen.current = store.get().look;
      setOpen(false);
    }, STAYS_MS);
    return () => clearTimeout(timer);
  }, [look, held, store]);

  // With the finger on the bar the whole board matters.
  if (!open || !mine || !aim || aim.power > 0) return null;
  const meet = aimLine(pieces, seat, { x, ...aim });
  if (meet.hit === null) return null;
  const view = { ...UNITS, turned };
  const [gx, gy] = onScreen(meet.x, meet.y, view);
  const [sx, sy] = onScreen(x, BASE_Y[seat], view);
  const way = turned ? -1 : 1;
  if (gx > SIZE / 2 + SLACK) left.current = true;
  else if (gx < SIZE / 2 - SLACK) left.current = false;

  const inner = SIZE * unit;
  const size = Math.round(Math.max(84, Math.min(150, inner * 0.36)));
  const wide = size / (unit * ZOOM); // what it shows, in board units
  const half = wide / 2;
  const far = Math.hypot(gx - sx, gy - sy) || 1;
  const near = STRIKER_R + PIECE_R + 60;
  const goesX = meet.nx * way;
  const goesY = meet.ny * way;
  const [px, py] = onScreen(pieces[meet.hit]![0], pieces[meet.hit]![1], view);
  // Both in the middle: the striker, and the piece on its way.
  const cx0 = (gx + px) / 2;
  const cy0 = (gy + py) / 2;
  return (
    <View
      pointerEvents="none"
      testID="carrom-lens"
      style={[styles.lens, { width: size, height: size, borderRadius: size / 2 }, left.current ? { left: 12 } : { right: 12 }]}
    >
      <Svg style={styles.inside} width={size} height={size} viewBox={`${cx0 - half} ${cy0 - half} ${wide} ${wide}`}>
        <BoardShapes />
        {pieces.map((spot, id) => {
          if (!spot) return null;
          const [cx, cy] = onScreen(spot[0], spot[1], view);
          if (Math.hypot(cx - cx0, cy - cy0) > half + PIECE_R) return null;
          const looks = PIECES[kindOf(id)];
          return (
            <React.Fragment key={id}>
              <Circle cx={cx} cy={cy} r={PIECE_R} fill={looks.edge} />
              <Circle cx={cx} cy={cy} r={PIECE_R * 0.9} fill={looks.face} />
              {RINGS.map((part) => (
                <Circle key={part} cx={cx} cy={cy} r={PIECE_R * part} fill="none" stroke={looks.ring} strokeWidth={PIECE_R * 0.06} opacity={0.75} />
              ))}
            </React.Fragment>
          );
        })}
        <Line
          x1={gx - ((gx - sx) / far) * near}
          y1={gy - ((gy - sy) / far) * near}
          x2={gx - ((gx - sx) / far) * STRIKER_R}
          y2={gy - ((gy - sy) / far) * STRIKER_R}
          stroke="#FFFFFF"
          strokeWidth={4}
          strokeDasharray={[1, 10]}
          strokeLinecap="round"
        />
        <Line x1={px + goesX * (PIECE_R + 5)} y1={py + goesY * (PIECE_R + 5)} x2={px + goesX * wide} y2={py + goesY * wide} stroke="#FFFFFF" strokeWidth={4} strokeLinecap="round" />
        <Circle cx={gx} cy={gy} r={STRIKER_R - 1} fill="#12C8EA" fillOpacity={0.35} stroke="#FFFFFF" strokeWidth={2} />
      </Svg>
    </View>
  );
});
Lens.displayName = 'Lens';

const styles = StyleSheet.create({
  // The border takes its room from the inside.
  inside: { margin: -3 },
  lens: { position: 'absolute', top: 12, overflow: 'hidden', borderWidth: 3, borderColor: '#FFFFFF', backgroundColor: '#E9C583', elevation: 6 },
});
