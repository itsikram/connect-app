import React, { memo, useEffect, useRef } from 'react';
import { Animated, Easing, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import ProfileImage from '../../components/ProfileImage';
import { SEAT_THEME, THEME } from './constants';
import { LudoIcon } from './LudoIcons';

interface SeatPanelProps {
  /** Board corner: 0 red, 1 green, 2 blue, 3 yellow. */
  seat: number;
  name: string;
  avatar?: string | null;
  /** One short line under the name: "Your turn", "Computer", "Away"… */
  status: string;
  /** Tokens already home (0 to 4). */
  home: number;
  active: boolean;
  isBot?: boolean;
  away?: boolean;
  rank?: number | null;
  /** Mirrored for the right-hand side of the board. */
  right?: boolean;
  reduceMotion?: boolean;
  /** Lower, for a short screen. */
  slim?: boolean;
  onPress?: () => void;
}

/** A player's name plate beside their corner of the board. */
export const SeatPanel = memo(function SeatPanel({
  seat,
  name,
  avatar,
  status,
  home,
  active,
  isBot,
  away,
  rank,
  right,
  reduceMotion,
  slim,
  onPress,
}: SeatPanelProps) {
  const theme = SEAT_THEME[seat] || SEAT_THEME[0];
  const glow = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (!active) {
      glow.stopAnimation();
      glow.setValue(0);
      return undefined;
    }
    if (reduceMotion) {
      glow.setValue(1);
      return undefined;
    }
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(glow, { toValue: 1, duration: 650, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
        Animated.timing(glow, { toValue: 0.35, duration: 650, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [active, reduceMotion, glow]);

  return (
    <TouchableOpacity
      style={[styles.panel, right && styles.panelRight, slim && styles.slim, away && { opacity: 0.6 }]}
      onPress={onPress}
      disabled={!onPress}
      activeOpacity={0.8}
      accessibilityLabel={`${name}, ${status}`}
    >
      <Animated.View pointerEvents="none" style={[styles.glow, { borderColor: theme.base, backgroundColor: `${theme.base}22`, opacity: glow }]} />
      <View style={[styles.avatarRing, { borderColor: theme.base }]}>
        {avatar ? (
          <ProfileImage uri={avatar} pixelSize={96} style={styles.avatar} />
        ) : (
          <View style={[styles.avatar, styles.avatarFallback, { backgroundColor: theme.base }]}>
            {isBot ? (
              <LudoIcon name="computer" size={18} color={theme.ink} />
            ) : (
              <Text style={[styles.initial, { color: theme.ink }]}>{(name || '?').trim().charAt(0).toUpperCase() || '?'}</Text>
            )}
          </View>
        )}
        {rank ? (
          <View style={styles.rank}>
            <Text style={styles.rankText}>{rank}</Text>
          </View>
        ) : null}
      </View>
      <View style={[styles.text, right && { alignItems: 'flex-end' }]}>
        <Text style={styles.name} numberOfLines={1}>
          {name}
        </Text>
        <Text style={[styles.status, active && { color: theme.light }]} numberOfLines={1}>
          {status}
        </Text>
        <View style={[styles.pips, slim && { marginTop: 2 }]}>
          {[0, 1, 2, 3].map((i) => (
            <View
              key={i}
              style={[styles.pip, { borderColor: theme.base }, i < home && { backgroundColor: theme.base }]}
            />
          ))}
        </View>
      </View>
    </TouchableOpacity>
  );
});

const styles = StyleSheet.create({
  // A fixed share of the row, not "flex: 1" with a percentage maxWidth: on
  // Android that pair squeezes the first plate of a row down to its padding.
  panel: {
    width: '48.6%',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
    paddingHorizontal: 9,
    paddingVertical: 7,
    borderRadius: 16,
    backgroundColor: THEME.bgPanel,
    borderWidth: 1,
    borderColor: THEME.border,
  },
  slim: { paddingVertical: 3 },
  panelRight: { flexDirection: 'row-reverse' },
  glow: { ...StyleSheet.absoluteFill, borderRadius: 16, borderWidth: 2, margin: -1 },
  avatarRing: { width: 42, height: 42, borderRadius: 21, borderWidth: 2.5, alignItems: 'center', justifyContent: 'center' },
  avatar: { width: 34, height: 34, borderRadius: 17 },
  avatarFallback: { alignItems: 'center', justifyContent: 'center' },
  initial: { fontWeight: '800', fontSize: 15 },
  rank: {
    position: 'absolute',
    right: -6,
    bottom: -5,
    minWidth: 18,
    height: 18,
    borderRadius: 9,
    paddingHorizontal: 4,
    backgroundColor: '#FFD75E',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1.5,
    borderColor: THEME.bg,
  },
  rankText: { color: '#3B2A00', fontWeight: '900', fontSize: 10 },
  text: { flex: 1, minWidth: 0 },
  name: { color: THEME.text, fontWeight: '700', fontSize: 13 },
  status: { color: THEME.muted, fontSize: 11, marginTop: 1 },
  pips: { flexDirection: 'row', gap: 4, marginTop: 4 },
  pip: { width: 8, height: 8, borderRadius: 4, borderWidth: 1.5 },
});
