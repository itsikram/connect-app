// Cards, chits and suits, drawn for Connect from the shared shapes (cards.js).
import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Svg, { Path, Rect } from 'react-native-svg';
import { C } from '../chess/theme';
import { cards, words } from './shared';
import type { ParlorKey } from './types';

const INK = '#16202E';
const RED = '#C9242F';

export const SuitIcon: React.FC<{ suit: number; size: number; color?: string }> = ({ suit, size, color }) => (
  <Svg width={size} height={size} viewBox="0 0 24 24">
    <Path d={cards.SUIT_PATHS[suit]} fill={color || (cards.SUITS[suit].red ? RED : INK)} />
  </Svg>
);

/** One card face up. `width` sets every size on it. */
export const CardFace: React.FC<{ card: number; width: number; dim?: boolean }> = React.memo(({ card, width, dim }) => {
  const suit = cards.suitOf(card);
  const rank = cards.rankOf(card);
  const color = cards.isRed(card) ? RED : INK;
  const court = cards.COURT_PATHS[rank];
  return (
    <View style={[styles.card, { width, height: width * 1.42, borderRadius: width * 0.13 }]}>
      <View style={{ position: 'absolute', top: width * 0.05, left: width * 0.07, alignItems: 'center' }}>
        <Text allowFontScaling={false} style={[styles.rank, { color, fontSize: width * 0.3, lineHeight: width * 0.34 }]}>
          {cards.RANKS[rank]}
        </Text>
        <SuitIcon suit={suit} size={width * 0.23} />
      </View>
      <View style={{ position: 'absolute', right: width * 0.08, bottom: width * 0.08 }}>
        {court ? (
          <Svg width={width * 0.62} height={width * 0.62} viewBox="0 0 24 24">
            <Path d={court} fill={color} />
          </Svg>
        ) : (
          <SuitIcon suit={suit} size={width * (rank === 12 ? 0.66 : 0.5)} />
        )}
      </View>
      {dim && <View style={[StyleSheet.absoluteFill, styles.dim, { borderRadius: width * 0.13 }]} />}
    </View>
  );
});

export const CardBack: React.FC<{ width: number }> = React.memo(({ width }) => (
  <Svg width={width} height={width * 1.42} viewBox="0 0 40 57">
    <Rect x="0.5" y="0.5" width="39" height="56" rx="5" fill="#0B6E89" stroke="#FFFFFF" strokeWidth="1" />
    <Rect x="4" y="4" width="32" height="49" rx="3" fill="none" stroke="#7FE1F2" strokeWidth="1" />
    <Path d="M20 14l10 14.5L20 43 10 28.500z" fill="none" stroke="#7FE1F2" strokeWidth="1.5" />
    <Path d="M20 22l4.5 6.5L20 35l-4.5-6.500z" fill="#7FE1F2" />
  </Svg>
));

/** A Chor Police chit: folded while nobody may see it. */
export const Chit: React.FC<{ role: string | null; size: number }> = ({ role, size }) => {
  if (!role) {
    return (
      <Svg width={size} height={size} viewBox="0 0 48 48">
        <Path d="M8 8l32 3-2 30-32-3z" fill="#EFE3C4" />
        <Path d="M8 8l15 16-17 14zM40 11L23 24l15 17z" fill="#E2D2A8" />
        <Path d="M20.500 20c0-5 8-5 8 0 0 3-4 3-4 6M24.500 31v.500" stroke="#7A6A45" strokeWidth="2.600" strokeLinecap="round" fill="none" />
      </Svg>
    );
  }
  const art = cards.ROLE_ART[role];
  return (
    <View style={[styles.chit, { width: size, height: size, borderRadius: size * 0.2, backgroundColor: art.soft }]}>
      <Svg width={size * 0.7} height={size * 0.7} viewBox="0 0 24 24">
        <Path d={art.path} fill={art.color} />
      </Svg>
    </View>
  );
};

/** The picture of a game, for its menu and its result. */
export const Hero: React.FC<{ game: ParlorKey; size: number }> = ({ game, size }) => {
  if (game === 'police') {
    return (
      <View style={styles.row} accessibilityLabel={words.GAME_NAMES.police}>
        {['babu', 'police', 'dakat', 'chor'].map((role, i) => (
          <View key={role} style={{ marginLeft: i ? -size * 0.08 : 0, transform: [{ rotate: `${(i - 1.5) * 8}deg` }] }}>
            <Chit role={role} size={size * 0.62} />
          </View>
        ))}
      </View>
    );
  }
  if (game === 'callbreak') {
    return (
      <View style={styles.row}>
        {[12, 24, 36, 48].map((card, i) => (
          <View key={card} style={{ marginLeft: i ? -size * 0.14 : 0, transform: [{ rotate: `${(i - 1.5) * 10}deg` }, { translateY: Math.abs(i - 1.5) * size * 0.05 }] }}>
            <CardFace card={card} width={size * 0.46} />
          </View>
        ))}
      </View>
    );
  }
  return (
    <Svg width={size} height={size} viewBox="0 0 48 48">
      <Path d="M4 24a20 20 0 1 0 40 0a20 20 0 1 0-40 0z" fill="#111827" stroke={C.accent} strokeWidth="1.500" />
      <Path d="M14 24a10 10 0 1 0 20 0a10 10 0 1 0-20 0z" fill="#FFFFFF" />
      <Path d="M24 17.500c2 0 3.400 1.300 3.400 3 0 1.200-.7 2.100-1.700 2.600 1.300.5 2.200 1.600 2.200 3.200 0 2.200-1.700 3.600-3.900 3.600s-3.900-1.400-3.900-3.600c0-1.600.9-2.700 2.2-3.2-1-.5-1.700-1.400-1.700-2.600 0-1.700 1.400-3 3.400-3zm0 1.800c-.9 0-1.500.6-1.500 1.400s.6 1.4 1.5 1.4 1.500-.6 1.500-1.4-.6-1.400-1.500-1.400zm0 4.800c-1.100 0-1.800.8-1.8 1.800s.7 1.800 1.8 1.800 1.800-.8 1.8-1.8-.7-1.8-1.8-1.8z" fill="#111827" />
    </Svg>
  );
};

const styles = StyleSheet.create({
  card: { backgroundColor: '#FFFFFF', borderWidth: 0.800, borderColor: 'rgba(10, 20, 35, 0.350)', overflow: 'hidden' },
  rank: { fontWeight: '800', includeFontPadding: false },
  dim: { backgroundColor: 'rgba(10, 17, 28, 0.450)' },
  chit: { alignItems: 'center', justifyContent: 'center' },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center' },
});
