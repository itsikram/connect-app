import React, { useEffect, useRef } from 'react';
import { Animated, Easing, StyleSheet, Text, View } from 'react-native';
import { SEAT_THEME, THEME } from './constants';

/**
 * Effects over the board: a burst of sparks where something happened (a
 * capture, a token coming out or reaching home), a short caption for the big
 * moments, and confetti for a win.
 */

export type FxKind = 'capture' | 'rolledSix' | 'threeSixes' | 'pieceOut' | 'pieceHome' | 'safeSpot' | 'win';

interface Spark {
  dx: number;
  dy: number;
  /** Where it ends up after falling (confetti only). */
  fall: number;
  rot: number;
  delay: number;
  color: string;
  size: number;
  bar: boolean;
}

export interface FxBurst {
  id: string;
  kind: FxKind;
  text: string;
  color: string;
  /** Centre of the burst, in pixels from the middle of the board. */
  x: number;
  y: number;
  ring: boolean;
  life: number;
  sparks: Spark[];
}

const GOLD = ['#FFE08A', '#F5B81F', '#FFFFFF'];

export const FX_PRESETS: Record<
  FxKind,
  { texts: string[]; color: string; palette: string[]; count: number; radius: number; ring: boolean; life: number }
> = {
  capture: {
    texts: ['Captured!', 'Sent home!', 'Got one!'],
    color: THEME.danger,
    palette: ['#FFFFFF', '#FF8A8E', THEME.danger],
    count: 12,
    radius: 78,
    ring: true,
    life: 1250,
  },
  rolledSix: { texts: ['Six!', 'Six — roll again'], color: THEME.warn, palette: GOLD, count: 10, radius: 86, ring: true, life: 1150 },
  threeSixes: { texts: ['Three sixes — turn lost'], color: THEME.muted, palette: [], count: 0, radius: 0, ring: false, life: 1500 },
  pieceOut: { texts: [''], color: '#FFFFFF', palette: ['#FFFFFF'], count: 7, radius: 44, ring: true, life: 700 },
  pieceHome: {
    texts: ['Home!', 'Safe at home'],
    color: THEME.success,
    palette: ['#FFFFFF', '#8FF0C4', THEME.success],
    count: 14,
    radius: 84,
    ring: true,
    life: 1250,
  },
  safeSpot: { texts: [''], color: '#FFFFFF', palette: ['#FFFFFF'], count: 0, radius: 0, ring: true, life: 600 },
  win: {
    texts: ['Winner!', 'Champion!', 'Victory!'],
    color: '#FFD75E',
    palette: [...SEAT_THEME.map((seat) => seat.base), '#FFFFFF'],
    count: 36,
    radius: 190,
    ring: false,
    life: 2300,
  },
};

const pick = <T,>(list: T[]) => list[Math.floor(Math.random() * list.length)];

export const createBurst = (
  kind: string,
  scale = 1,
  at: { x?: number; y?: number; color?: string } = {},
): FxBurst | null => {
  const preset = FX_PRESETS[kind as FxKind];
  if (!preset) return null;
  const confetti = kind === 'win';
  const palette = at.color ? [at.color, '#FFFFFF', ...preset.palette] : preset.palette;
  return {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    kind: kind as FxKind,
    text: pick(preset.texts),
    color: preset.color,
    x: Math.round(at.x || 0),
    y: Math.round(at.y || 0),
    ring: preset.ring,
    life: preset.life,
    sparks: Array.from({ length: preset.count }, (_, i) => {
      const angle = (i / preset.count) * Math.PI * 2 + Math.random() * 0.6;
      const reach = preset.radius * scale * (0.55 + Math.random() * 0.6);
      return {
        dx: Math.round(Math.cos(angle) * reach),
        dy: Math.round(Math.sin(angle) * reach * (confetti ? 0.8 : 1)) - (confetti ? Math.round(60 * scale) : 0),
        fall: confetti ? Math.round((150 + Math.random() * 130) * scale) : 0,
        rot: Math.round((Math.random() - 0.5) * 720),
        delay: Math.round(Math.random() * (confetti ? 220 : 90)),
        color: pick(palette),
        size: Math.round((confetti ? 7 + Math.random() * 5 : 4 + Math.random() * 5) * Math.max(0.8, scale)),
        bar: confetti && Math.random() > 0.35,
      };
    }),
  };
};

const SparkView = ({ spark, life, still }: { spark: Spark; life: number; still: boolean }) => {
  const progress = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    Animated.timing(progress, {
      toValue: 1,
      duration: still ? 500 : Math.max(450, life - 250),
      delay: spark.delay,
      easing: spark.fall ? Easing.out(Easing.quad) : Easing.out(Easing.cubic),
      useNativeDriver: true,
    }).start();
  }, [progress, spark.delay, spark.fall, life, still]);
  const travel = still ? 0.3 : 1;
  return (
    <Animated.View
      style={{
        position: 'absolute',
        width: spark.bar ? spark.size * 0.55 : spark.size,
        height: spark.bar ? spark.size * 1.5 : spark.size,
        borderRadius: spark.bar ? 2 : spark.size / 2,
        backgroundColor: spark.color,
        opacity: progress.interpolate({ inputRange: [0, 0.08, 0.75, 1], outputRange: [0, 1, 1, 0] }),
        transform: [
          { translateX: progress.interpolate({ inputRange: [0, 1], outputRange: [0, spark.dx * travel] }) },
          {
            translateY: progress.interpolate({
              inputRange: [0, 0.4, 1],
              outputRange: [0, spark.dy * travel, (spark.dy + spark.fall) * travel],
            }),
          },
          { rotate: progress.interpolate({ inputRange: [0, 1], outputRange: ['0deg', `${still ? 0 : spark.rot}deg`] }) },
          { scale: progress.interpolate({ inputRange: [0, 0.2, 1], outputRange: [0.4, 1.15, spark.fall ? 1 : 0.5] }) },
        ],
      }}
    />
  );
};

const Burst = ({ burst, onDone, reduceMotion }: { burst: FxBurst; onDone: (id: string) => void; reduceMotion: boolean }) => {
  const caption = useRef(new Animated.Value(0)).current;
  const ring = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    Animated.timing(ring, { toValue: 1, duration: 520, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
    Animated.sequence([
      reduceMotion
        ? Animated.timing(caption, { toValue: 1, duration: 150, useNativeDriver: true })
        : Animated.spring(caption, { toValue: 1, friction: 6, tension: 170, useNativeDriver: true }),
      Animated.delay(Math.max(200, burst.life - 560)),
      Animated.timing(caption, { toValue: 2, duration: 260, easing: Easing.in(Easing.quad), useNativeDriver: true }),
    ]).start(() => onDone(burst.id));
  }, [caption, ring, burst.id, burst.life, onDone, reduceMotion]);

  return (
    <>
      <View style={[styles.burst, { transform: [{ translateX: burst.x }, { translateY: burst.y }] }]} pointerEvents="none">
        {burst.ring ? (
          <Animated.View
            style={[
              styles.ring,
              {
                borderColor: burst.color,
                opacity: ring.interpolate({ inputRange: [0, 0.15, 1], outputRange: [0, 0.9, 0] }),
                transform: [{ scale: ring.interpolate({ inputRange: [0, 1], outputRange: [0.35, burst.kind === 'safeSpot' ? 1.2 : 2.1] }) }],
              },
            ]}
          />
        ) : null}
        {burst.sparks.map((spark, i) => (
          <SparkView key={i} spark={spark} life={burst.life} still={reduceMotion} />
        ))}
      </View>
      {burst.text ? (
        <Animated.View
          pointerEvents="none"
          style={[
            styles.caption,
            burst.kind === 'win' && styles.captionBig,
            {
              borderColor: burst.color,
              opacity: caption.interpolate({ inputRange: [0, 0.3, 1, 2], outputRange: [0, 1, 1, 0] }),
              transform: [
                { translateY: caption.interpolate({ inputRange: [0, 1, 2], outputRange: [14, 0, -16] }) },
                { scale: caption.interpolate({ inputRange: [0, 1, 2], outputRange: [0.7, 1, 1.04] }) },
              ],
            },
          ]}
        >
          <Text style={[styles.captionText, burst.kind === 'win' && styles.captionTextBig, { color: burst.color }]} numberOfLines={1}>
            {burst.text}
          </Text>
        </Animated.View>
      ) : null}
    </>
  );
};

export const FunFxLayer = ({
  bursts,
  onDone,
  reduceMotion = false,
}: {
  bursts: FxBurst[];
  onDone: (id: string) => void;
  reduceMotion?: boolean;
}) => {
  if (!bursts.length) return null;
  return (
    <View style={styles.layer} pointerEvents="none" testID="ludo-fx-layer">
      {bursts.map((burst) => (
        <Burst key={burst.id} burst={burst} onDone={onDone} reduceMotion={reduceMotion} />
      ))}
    </View>
  );
};

const styles = StyleSheet.create({
  layer: {
    ...StyleSheet.absoluteFill,
    zIndex: 80,
    alignItems: 'center',
    justifyContent: 'center',
  },
  burst: { position: 'absolute', alignItems: 'center', justifyContent: 'center' },
  ring: { position: 'absolute', width: 54, height: 54, borderRadius: 27, borderWidth: 3 },
  caption: {
    position: 'absolute',
    top: '24%',
    paddingHorizontal: 16,
    paddingVertical: 7,
    borderRadius: 999,
    borderWidth: 1.5,
    backgroundColor: 'rgba(10, 17, 28, 0.92)',
    shadowColor: '#000',
    shadowOpacity: 0.4,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
    elevation: 6,
  },
  captionBig: { paddingHorizontal: 22, paddingVertical: 10 },
  captionText: { fontSize: 17, fontWeight: '900', letterSpacing: 0.3 },
  captionTextBig: { fontSize: 24 },
});
