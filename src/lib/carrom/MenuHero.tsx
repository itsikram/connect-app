import React, { memo, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import Svg, { Circle, Line } from 'react-native-svg';
import { Rise } from '../chess/ui';
import { COLORS } from './art';
import { halfOf, PieceArt } from './PieceArt';
import type { PieceKind } from './types';

// A strip of the board, a moment before the shot: places in units of a thousandth of its width.
const WIDE = 1000;
const HIGH = 230;
const SCENE: { kind: PieceKind; x: number; y: number; r: number }[] = [
  { kind: 'w', x: 494, y: 66, r: 32 },
  { kind: 'b', x: 560, y: 66, r: 32 },
  { kind: 'w', x: 461, y: 122, r: 32 },
  { kind: 'q', x: 527, y: 122, r: 32 },
  { kind: 'b', x: 593, y: 122, r: 32 },
  { kind: 'b', x: 494, y: 178, r: 32 },
  { kind: 'w', x: 560, y: 178, r: 32 },
  { kind: 'w', x: 780, y: 84, r: 32 },
  { kind: 'b', x: 268, y: 58, r: 32 },
  { kind: 's', x: 112, y: 180, r: 41 },
];

/** The strip over the menu. */
export const MenuHero: React.FC<{ still: boolean }> = memo(({ still }) => {
  const [width, setWidth] = useState(0);
  const unit = width / WIDE;
  return (
    <View
      style={[styles.strip, { height: HIGH * unit }]}
      onLayout={({ nativeEvent: { layout } }) => setWidth(layout.width)}
      accessible={false}
      importantForAccessibility="no-hide-descendants"
      accessibilityElementsHidden
    >
      {width > 0 && (
        <>
          <Svg width={width} height={HIGH * unit} viewBox={`0 0 ${WIDE} ${HIGH}`}>
            <Circle cx={527} cy={122} r={150} fill="none" stroke={COLORS.ink} strokeWidth={6} opacity={0.75} />
            <Circle cx={527} cy={122} r={138} fill="none" stroke={COLORS.red} strokeWidth={3} opacity={0.75} />
            <Circle cx={950} cy={32} r={64} fill={COLORS.pocketRim} />
            <Circle cx={950} cy={32} r={56} fill={COLORS.pocket} />
            <Line x1={168} y1={172} x2={700} y2={96} stroke="#FFFFFF" strokeWidth={8} strokeLinecap="round" strokeDasharray={[0.1, 26]} />
            <Line x1={822} y1={76} x2={886} y2={54} stroke="#FFFFFF" strokeWidth={6} strokeLinecap="round" strokeDasharray={[0.1, 18]} opacity={0.75} />
          </Svg>
          {SCENE.map(({ kind, x, y, r }, index) => {
            const size = r * 2 * unit * (halfOf(kind) / (halfOf(kind) - 7));
            return (
              <View key={index} style={[styles.piece, { left: x * unit - size / 2, top: y * unit - size / 2 }]}>
                <Rise delay={index * 45} still={still}>
                  <PieceArt kind={kind} size={size} />
                </Rise>
              </View>
            );
          })}
        </>
      )}
    </View>
  );
});
MenuHero.displayName = 'MenuHero';

const styles = StyleSheet.create({
  strip: { direction: 'ltr', borderRadius: 16, overflow: 'hidden', borderWidth: 1, borderColor: COLORS.frame, backgroundColor: COLORS.wood },
  piece: { position: 'absolute' },
});
