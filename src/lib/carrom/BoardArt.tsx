import React, { memo } from 'react';
import Svg, { Circle, Defs, Line, LinearGradient, Path, RadialGradient, Rect, Stop } from 'react-native-svg';
import { COLORS, FRAME, MARKINGS, PIECES, PIECE_R, POCKETS, POCKET_R, SIZE, type BoardShape } from './art';
import { kindOf } from './physics';
import type { Spot } from './types';

/** Width of the whole board with its frame, in board units. */
export const WHOLE = SIZE + FRAME * 2;
const VIEW = `${-FRAME} ${-FRAME} ${WHOLE} ${WHOLE}`;

const Shape: React.FC<{ shape: BoardShape }> = ({ shape }) => {
  const look = { fill: shape.fill || 'none', stroke: shape.stroke || 'none', strokeWidth: shape.width || 0, opacity: shape.opacity ?? 1 };
  if (shape.type === 'circle') return <Circle cx={shape.cx} cy={shape.cy} r={shape.r} {...look} />;
  if (shape.type === 'line') return <Line x1={shape.x1} y1={shape.y1} x2={shape.x2} y2={shape.y2} strokeLinecap="round" {...look} />;
  return <Path d={shape.d} strokeLinecap="round" {...look} />;
};

/** Everything on the empty board, for a picture of all of it or of a part. */
export const BoardShapes: React.FC = memo(() => (
  <>
    <Defs>
      <RadialGradient id="carrom-wood" cx="0.5" cy="0.42" r="0.75">
        <Stop offset="0" stopColor={COLORS.woodLight} />
        <Stop offset="0.6" stopColor={COLORS.wood} />
        <Stop offset="1" stopColor={COLORS.woodDark} />
      </RadialGradient>
      <LinearGradient id="carrom-frame" x1="0" y1="0" x2="0" y2="1">
        <Stop offset="0" stopColor={COLORS.frameLight} />
        <Stop offset="0.5" stopColor={COLORS.frame} />
        <Stop offset="1" stopColor={COLORS.frameDark} />
      </LinearGradient>
    </Defs>
    <Rect x={-FRAME} y={-FRAME} width={WHOLE} height={WHOLE} rx={54} fill="url(#carrom-frame)" />
    <Rect x={-6} y={-6} width={SIZE + 12} height={SIZE + 12} rx={10} fill={COLORS.frameDark} />
    <Rect width={SIZE} height={SIZE} rx={6} fill="url(#carrom-wood)" />
    {MARKINGS.map((shape, index) => (
      <Shape key={index} shape={shape} />
    ))}
    {POCKETS.map(([x, y]) => (
      <React.Fragment key={`${x}-${y}`}>
        <Circle cx={x} cy={y} r={POCKET_R + 4} fill={COLORS.pocketRim} />
        <Circle cx={x} cy={y} r={POCKET_R} fill={COLORS.pocket} />
        <Circle cx={x} cy={y} r={POCKET_R * 0.55} fill="none" stroke={COLORS.net} strokeWidth={3} />
      </React.Fragment>
    ))}
  </>
));
BoardShapes.displayName = 'BoardShapes';

/** The empty board. Drawn once for its size: nothing on it ever changes. */
export const BoardArt: React.FC<{ size: number }> = memo(({ size }) => (
  <Svg width={size} height={size} viewBox={VIEW}>
    <BoardShapes />
  </Svg>
));
BoardArt.displayName = 'BoardArt';

/** A small picture of a table, for the list of games. */
export const MiniBoard: React.FC<{ pieces: (Spot | null)[]; turned?: boolean; size?: number }> = memo(({ pieces, turned = false, size = 72 }) => (
  <Svg width={size} height={size} viewBox={VIEW}>
    <Rect x={-FRAME} y={-FRAME} width={WHOLE} height={WHOLE} rx={110} fill={COLORS.frame} />
    <Rect width={SIZE} height={SIZE} rx={30} fill={COLORS.wood} />
    <Circle cx={SIZE / 2} cy={SIZE / 2} r={124} fill="none" stroke={COLORS.ink} strokeWidth={8} />
    {POCKETS.map(([x, y]) => (
      <Circle key={`${x}-${y}`} cx={x} cy={y} r={POCKET_R * 1.3} fill={COLORS.pocket} />
    ))}
    {pieces.map((spot, id) => {
      if (!spot) return null;
      const look = PIECES[kindOf(id)];
      return (
        <Circle
          key={id}
          cx={turned ? SIZE - spot[0] : spot[0]}
          cy={turned ? SIZE - spot[1] : spot[1]}
          r={PIECE_R * 1.25}
          fill={look.face}
          stroke={look.edge}
          strokeWidth={7}
        />
      );
    })}
  </Svg>
));
MiniBoard.displayName = 'MiniBoard';
