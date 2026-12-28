// What both card and chit tables say about a seat.
import React, { useEffect, useRef } from 'react';
import { Animated, StyleSheet, Text, View } from 'react-native';
import { C } from '../chess/theme';
import { Avatar } from '../chess/ui';
import { words } from './shared';
import type { ParlorPlayer } from './types';

/**
 * A seat's short name. Friends on this phone keep their whole name ("Player 2"):
 * the blank in it does not split it where words.js takes a first name.
 */
export const nameOf = (player: ParlorPlayer) => (player.kind === 'local' ? player.name.replace(/\s/g, '\u2800') : words.firstName(player.name));

/** "You" for the seat this phone's player sits on, else the first name. */
export const seatName = (names: string[], seat: number, me: number) => (seat === me ? 'You' : names[seat] || 'Player');

export const SeatBadge: React.FC<{
  player: ParlorPlayer;
  name: string;
  line: string;
  active: boolean;
  size?: number;
  testID?: string;
}> = ({ player, name, line, active, size = 30, testID }) => (
  <View
    style={[styles.badge, active && styles.active]}
    testID={testID}
    accessible
    accessibilityLabel={`${name}${player.kind === 'bot' ? ', computer' : ''}. ${line}.${player.isOffline ? ' Away.' : ''}${active ? ' Playing now.' : ''}`}
  >
    <Avatar player={player} size={size} />
    <View style={styles.words}>
      <Text style={styles.name} numberOfLines={1} maxFontSizeMultiplier={1.2}>
        {name}
      </Text>
      <Text style={[styles.line, player.isOffline && { color: C.warn }]} numberOfLines={1} maxFontSizeMultiplier={1.2}>
        {player.isOffline ? 'Away' : line}
      </Text>
    </View>
  </View>
);

/** Fades and grows its content in, once for every `on`. */
export const Pop: React.FC<{ on: string | number; still: boolean; style?: any; children: React.ReactNode }> = ({ on, still, style, children }) => {
  const time = useRef(new Animated.Value(still ? 1 : 0)).current;
  useEffect(() => {
    if (still) {
      time.setValue(1);
      return;
    }
    time.setValue(0);
    Animated.spring(time, { toValue: 1, friction: 7, tension: 80, useNativeDriver: true }).start();
  }, [on, still, time]);
  return (
    <Animated.View style={[style, { opacity: time, transform: [{ scale: time.interpolate({ inputRange: [0, 1], outputRange: [0.8, 1] }) }] }]}>
      {children}
    </Animated.View>
  );
};

export const totalText = (game: 'police' | 'callbreak', points: number) =>
  game === 'police' ? `${points} points` : `${words.scoreText(points)} score`;

const styles = StyleSheet.create({
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingVertical: 4,
    paddingHorizontal: 6,
    borderRadius: 13,
    borderWidth: 1.5,
    borderColor: C.line,
    backgroundColor: C.raised,
  },
  active: { borderColor: C.accent, backgroundColor: '#12303F' },
  words: { flexShrink: 1, minWidth: 0 },
  name: { color: C.text, fontSize: 13, fontWeight: '800' },
  line: { color: C.muted, fontSize: 11.5, fontWeight: '600' },
});
