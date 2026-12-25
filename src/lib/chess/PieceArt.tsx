import React, { memo } from 'react';
import Svg, { Defs, LinearGradient, Path, Stop } from 'react-native-svg';
import { PIECE_COLORS, PIECE_NAMES, PIECE_PARTS } from './pieces';
import type { ChessColor, PieceType } from './types';

export const pieceName = (type: PieceType, color: ChessColor) => `${color === 'w' ? 'white' : 'black'} ${PIECE_NAMES[type] || 'piece'}`;

/** One of Connect's own chess pieces. */
export const PieceArt: React.FC<{ type: PieceType; color: ChessColor; size: number }> = memo(({ type, color, size }) => {
  const tone = PIECE_COLORS[color] || PIECE_COLORS.w;
  const fill = `chess-tone-${color}`;
  return (
    <Svg width={size} height={size} viewBox="0 0 100 100">
      <Defs>
        <LinearGradient id={fill} gradientUnits="userSpaceOnUse" x1="20" y1="8" x2="78" y2="92">
          <Stop offset="0" stopColor={tone.top} />
          <Stop offset="0.45" stopColor={tone.mid} />
          <Stop offset="1" stopColor={tone.bottom} />
        </LinearGradient>
      </Defs>
      {(PIECE_PARTS[type] || []).map((part, index) => {
        switch (part.as) {
          case 'line':
            return <Path key={index} d={part.d} fill="none" stroke={tone.line} strokeWidth={2.4} strokeLinecap="round" />;
          case 'dot':
            return <Path key={index} d={part.d} fill={tone.dot} />;
          case 'shine':
            return <Path key={index} d={part.d} fill="none" stroke={tone.shine} strokeWidth={3.4} strokeLinecap="round" opacity={0.7} />;
          default:
            return <Path key={index} d={part.d} fill={`url(#${fill})`} stroke={tone.edge} strokeWidth={3} strokeLinejoin="round" />;
        }
      })}
    </Svg>
  );
});
PieceArt.displayName = 'PieceArt';
