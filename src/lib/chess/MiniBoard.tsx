import React, { memo, useMemo } from 'react';
import { StyleSheet, View } from 'react-native';
import Svg, { Rect } from 'react-native-svg';
import { placementOf } from './boardFeed';
import { placeOf } from './BoardPiece';
import { PieceArt } from './PieceArt';
import { C } from './theme';

const DARK = Array.from({ length: 64 }, (_, i) => ({ x: i % 8, y: Math.floor(i / 8) })).filter(({ x, y }) => (x + y) % 2);

/** A small picture of a position. */
export const MiniBoard: React.FC<{ fen: string; flipped?: boolean; lastMove?: { from: string; to: string } | null; size?: number }> = memo(
  ({ fen, flipped = false, lastMove, size = 72 }) => {
    const pieces = useMemo(() => placementOf(fen), [fen]);
    const cell = size / 8;
    return (
      <View style={[styles.board, { width: size, height: size }]} accessible={false} importantForAccessibility="no-hide-descendants">
        <Svg width={size} height={size} viewBox="0 0 8 8">
          <Rect width={8} height={8} fill={C.boardLight} />
          {DARK.map(({ x, y }) => (
            <Rect key={`${x}${y}`} x={x} y={y} width={1} height={1} fill={C.boardDark} />
          ))}
          {[lastMove?.from, lastMove?.to].filter(Boolean).map((square) => {
            const { x, y } = placeOf(square as string, flipped);
            return <Rect key={square} x={x} y={y} width={1} height={1} fill="#1FC7E6" opacity={0.5} />;
          })}
        </Svg>
        {pieces.map((piece) => {
          const { x, y } = placeOf(piece.square, flipped);
          return (
            <View key={piece.square} style={[styles.piece, { left: x * cell, top: y * cell }]}>
              <PieceArt type={piece.type} color={piece.color} size={cell} />
            </View>
          );
        })}
      </View>
    );
  },
);
MiniBoard.displayName = 'MiniBoard';

const styles = StyleSheet.create({
  board: { borderRadius: 9, overflow: 'hidden' },
  piece: { position: 'absolute' },
});
