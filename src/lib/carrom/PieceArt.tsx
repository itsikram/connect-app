import React, { memo } from 'react';
import Svg, { Circle, Defs, RadialGradient, Stop } from 'react-native-svg';
import { PIECES, PIECE_R, RINGS, STRIKER_R } from './art';
import type { PieceKind } from './types';

const SHADE = 5; // how far the shadow falls below a piece
export const radiusOf = (kind: PieceKind) => (kind === 's' ? STRIKER_R : PIECE_R);
/** Half the width of the picture of a piece in board units: the piece, its shadow, and a hair for the edge. */
export const halfOf = (kind: PieceKind) => radiusOf(kind) + SHADE + 2;

/** One piece, or the striker: turned wood, or acrylic. `plain` leaves out the rings. */
export const PieceArt: React.FC<{ kind: PieceKind; size: number; plain?: boolean }> = memo(({ kind, size, plain }) => {
  const look = PIECES[kind];
  const r = radiusOf(kind);
  const half = halfOf(kind);
  const face = `carrom-face-${kind}`;
  return (
    <Svg width={size} height={size} viewBox={`${-half} ${-half} ${half * 2} ${half * 2}`}>
      <Defs>
        <RadialGradient id={face} cx="0.36" cy="0.3" r="0.9">
          <Stop offset="0" stopColor={look.light} />
          <Stop offset="0.55" stopColor={look.face} />
          <Stop offset="1" stopColor={look.edge} />
        </RadialGradient>
      </Defs>
      <Circle cx={2} cy={SHADE} r={r} fill="#000000" opacity={0.28} />
      <Circle r={r} fill={look.edge} />
      <Circle r={r * 0.9} fill={`url(#${face})`} />
      {!plain && RINGS.map((part) => <Circle key={part} r={r * part} fill="none" stroke={look.ring} strokeWidth={r * 0.06} opacity={0.75} />)}
    </Svg>
  );
});
PieceArt.displayName = 'PieceArt';
