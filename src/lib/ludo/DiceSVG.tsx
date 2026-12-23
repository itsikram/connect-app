import React, { useEffect, useRef, useState } from 'react';
import { Animated, Easing, StyleSheet, View } from 'react-native';
import Svg, { Circle, Defs, LinearGradient, Rect, Stop } from 'react-native-svg';
import { THEME } from './constants';

export const DICE_PIP_POSITIONS: Record<number, number[][]> = {
  1: [[50, 50]],
  2: [[30, 30], [70, 70]],
  3: [[28, 28], [50, 50], [72, 72]],
  4: [[30, 30], [70, 30], [30, 70], [70, 70]],
  5: [[29, 29], [71, 29], [50, 50], [29, 71], [71, 71]],
  6: [[30, 26], [70, 26], [30, 50], [70, 50], [30, 74], [70, 74]],
};

interface DiceSVGProps {
  value: number;
  size?: number;
  /** Colour of the rim (the player whose roll it is). */
  strokeColor?: string;
}

/** One face of the die: a bevelled ivory cube seen from the top. */
export const DiceSVG: React.FC<DiceSVGProps> = ({ value, size = 80, strokeColor = THEME.accent }) => {
  const pips = DICE_PIP_POSITIONS[value] || [];
  return (
    <Svg width={size} height={size} viewBox="0 0 100 100">
      <Defs>
        <LinearGradient id="ludoDieTop" x1="0" y1="0" x2="1" y2="1">
          <Stop offset="0" stopColor="#FFFFFF" />
          <Stop offset="1" stopColor="#E6EBF2" />
        </LinearGradient>
        <LinearGradient id="ludoDieSide" x1="0" y1="0" x2="0" y2="1">
          <Stop offset="0" stopColor="#C3CCDA" />
          <Stop offset="1" stopColor="#97A3B6" />
        </LinearGradient>
      </Defs>
      {/* The side of the cube shows as a thicker lower edge. */}
      <Rect x={6} y={11} width={88} height={85} rx={20} fill="url(#ludoDieSide)" />
      <Rect x={6} y={5} width={88} height={84} rx={20} fill="url(#ludoDieTop)" stroke={strokeColor} strokeWidth={3} />
      <Rect x={13} y={11} width={74} height={30} rx={14} fill="rgba(255,255,255,0.65)" />
      {pips.map(([x, y], index) => (
        <React.Fragment key={index}>
          <Circle cx={x} cy={y - 3} r={value === 1 ? 11 : 8} fill={value === 1 ? '#E5484D' : '#18243A'} />
          <Circle cx={x - 2.4} cy={y - 5.6} r={value === 1 ? 3.2 : 2.3} fill="rgba(255,255,255,0.5)" />
        </React.Fragment>
      ))}
    </Svg>
  );
};

export const DiceFace: React.FC<Required<DiceSVGProps>> = ({ value, size, strokeColor }) => (
  <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
    <DiceSVG value={value} size={size} strokeColor={strokeColor} />
  </View>
);

interface Dice3DProps {
  value: number;
  size?: number;
  strokeColor?: string;
  /** Tumbling: runs for as long as this stays true, then lands on `value`. */
  rolling?: boolean;
  durationMs?: number;
  /** It is this player's turn to roll: the die bounces to invite a tap. */
  ready?: boolean;
  /** Nobody has rolled yet this turn. */
  dim?: boolean;
  reduceMotion?: boolean;
}

/**
 * The die. While rolling it tumbles and flickers through faces; when the
 * result arrives it drops onto that face with a bounce and a ripple.
 */
export const Dice3D: React.FC<Dice3DProps> = ({
  value = 1,
  size = 80,
  strokeColor = THEME.accent,
  rolling = false,
  durationMs = 450,
  ready = false,
  dim = false,
  reduceMotion = false,
}) => {
  const tumble = useRef(new Animated.Value(0)).current; // 0..1 looped while rolling
  const lift = useRef(new Animated.Value(0)).current; // 0 on the table, 1 in the air
  const land = useRef(new Animated.Value(0)).current; // landing pop
  const ripple = useRef(new Animated.Value(1)).current; // 0 -> 1 ring spreading out
  const idle = useRef(new Animated.Value(0)).current; // "tap me" bounce
  const wasRolling = useRef(false);
  const [flicker, setFlicker] = useState(0);

  useEffect(() => {
    if (!rolling) {
      setFlicker(0);
      if (!wasRolling.current) return undefined;
      wasRolling.current = false;
      tumble.stopAnimation();
      tumble.setValue(0);
      if (reduceMotion) {
        lift.setValue(0);
        return undefined;
      }
      land.setValue(1);
      ripple.setValue(0);
      Animated.parallel([
        Animated.timing(lift, { toValue: 0, duration: 120, easing: Easing.in(Easing.quad), useNativeDriver: true }),
        Animated.spring(land, { toValue: 0, friction: 3.6, tension: 210, useNativeDriver: true }),
        Animated.timing(ripple, { toValue: 1, duration: 520, easing: Easing.out(Easing.cubic), useNativeDriver: true }),
      ]).start();
      return undefined;
    }
    wasRolling.current = true;
    setFlicker(1 + Math.floor(Math.random() * 6));
    const faces = setInterval(() => {
      setFlicker((previous) => {
        const next = 1 + Math.floor(Math.random() * 5);
        return next >= previous ? next + 1 : next;
      });
    }, 85);
    if (reduceMotion) return () => clearInterval(faces);
    tumble.setValue(0);
    const spin = Animated.loop(
      Animated.timing(tumble, { toValue: 1, duration: Math.max(260, durationMs * 0.8), easing: Easing.linear, useNativeDriver: true }),
    );
    spin.start();
    Animated.timing(lift, { toValue: 1, duration: 160, easing: Easing.out(Easing.quad), useNativeDriver: true }).start();
    return () => {
      clearInterval(faces);
      spin.stop();
    };
  }, [rolling, durationMs, reduceMotion, tumble, lift, land, ripple]);

  useEffect(() => {
    if (!ready || rolling || reduceMotion) {
      idle.stopAnimation();
      idle.setValue(0);
      return undefined;
    }
    const bounce = Animated.loop(
      Animated.sequence([
        Animated.timing(idle, { toValue: 1, duration: 420, easing: Easing.out(Easing.quad), useNativeDriver: true }),
        Animated.timing(idle, { toValue: 0, duration: 420, easing: Easing.in(Easing.quad), useNativeDriver: true }),
        Animated.delay(520),
      ]),
    );
    bounce.start();
    return () => bounce.stop();
  }, [ready, rolling, reduceMotion, idle]);

  const face = rolling && flicker ? flicker : value || 1;

  return (
    <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
      <Animated.View
        pointerEvents="none"
        style={[
          styles.ripple,
          {
            width: size * 1.1,
            height: size * 1.1,
            borderRadius: size * 0.55,
            borderColor: strokeColor,
            opacity: ripple.interpolate({ inputRange: [0, 0.15, 1], outputRange: [0, 0.8, 0] }),
            transform: [{ scale: ripple.interpolate({ inputRange: [0, 1], outputRange: [0.7, 1.75] }) }],
          },
        ]}
      />
      <Animated.View
        pointerEvents="none"
        style={[
          styles.shadow,
          {
            width: size * 0.74,
            height: size * 0.2,
            top: size * 0.86,
            opacity: lift.interpolate({ inputRange: [0, 1], outputRange: [0.34, 0.16] }),
            transform: [{ scale: lift.interpolate({ inputRange: [0, 1], outputRange: [1, 0.66] }) }],
          },
        ]}
      />
      <Animated.View
        style={{
          opacity: dim ? 0.5 : 1,
          transform: [
            { perspective: 700 },
            { translateY: lift.interpolate({ inputRange: [0, 1], outputRange: [0, -size * 0.2] }) },
            { translateY: idle.interpolate({ inputRange: [0, 1], outputRange: [0, -size * 0.12] }) },
            { scale: lift.interpolate({ inputRange: [0, 1], outputRange: [1, 1.1] }) },
            { scale: land.interpolate({ inputRange: [0, 1], outputRange: [1, 1.28] }) },
            { rotate: tumble.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '360deg'] }) },
            { rotateX: tumble.interpolate({ inputRange: [0, 0.25, 0.5, 0.75, 1], outputRange: ['0deg', '38deg', '0deg', '-38deg', '0deg'] }) },
            { rotateY: tumble.interpolate({ inputRange: [0, 0.3, 0.55, 0.8, 1], outputRange: ['0deg', '-26deg', '26deg', '-26deg', '0deg'] }) },
          ],
        }}
      >
        <DiceSVG value={face} size={size} strokeColor={strokeColor} />
      </Animated.View>
    </View>
  );
};

const styles = StyleSheet.create({
  ripple: { position: 'absolute', borderWidth: 3 },
  shadow: { position: 'absolute', borderRadius: 999, backgroundColor: '#0A101C' },
});
