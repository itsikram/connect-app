import React, { useEffect, useRef } from 'react';
import { ActivityIndicator, Animated, Easing, Pressable, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import ProfileImage from '../../components/ProfileImage';
import { ChessIcon, ComputerFace, type ChessIconName } from './icons';
import { C } from './theme';

type Tone = 'plain' | 'main' | 'danger' | 'quiet';

export const Btn: React.FC<{
  label: string;
  onPress: () => void;
  tone?: Tone;
  small?: boolean;
  disabled?: boolean;
  busy?: boolean;
  testID?: string;
  style?: StyleProp<ViewStyle>;
}> = ({ label, onPress, tone = 'plain', small, disabled, busy, testID, style }) => (
  <Pressable
    onPress={onPress}
    disabled={disabled || busy}
    testID={testID}
    accessibilityRole="button"
    accessibilityLabel={label}
    accessibilityState={{ disabled: Boolean(disabled || busy) }}
    style={({ pressed }) => [
      styles.btn,
      small && styles.btnSmall,
      styles[tone],
      pressed && styles.pressed,
      (disabled || busy) && styles.disabled,
      style,
    ]}
  >
    {busy ? (
      <ActivityIndicator size="small" color={tone === 'main' ? C.onAccent : C.text} />
    ) : (
      <Text
        numberOfLines={1}
        style={[styles.btnText, small && styles.btnTextSmall, tone === 'main' && { color: C.onAccent }, tone === 'danger' && { color: '#FFFFFF' }, tone === 'quiet' && { color: C.muted }]}
      >
        {label}
      </Text>
    )}
  </Pressable>
);

export const IconBtn: React.FC<{
  icon: ChessIconName;
  label: string;
  onPress: () => void;
  on?: boolean;
  disabled?: boolean;
  testID?: string;
}> = ({ icon, label, onPress, on, disabled, testID }) => (
  <Pressable
    onPress={onPress}
    disabled={disabled}
    testID={testID}
    accessibilityRole="button"
    accessibilityLabel={label}
    accessibilityState={{ disabled: Boolean(disabled), selected: Boolean(on) }}
    hitSlop={5}
    style={({ pressed }) => [styles.icon, on && styles.iconOn, pressed && styles.pressed, disabled && { opacity: 0.4 }]}
  >
    <ChessIcon name={icon} size={19} color={on ? C.accent : C.text} />
  </Pressable>
);

/** One of the buttons under the board. */
export const Tool: React.FC<{ icon: ChessIconName; label: string; onPress: () => void; disabled?: boolean; danger?: boolean; slim?: boolean; testID?: string }> = ({
  icon,
  label,
  onPress,
  disabled,
  danger,
  slim,
  testID,
}) => (
  <Pressable
    onPress={onPress}
    disabled={disabled}
    testID={testID}
    accessibilityRole="button"
    accessibilityLabel={label}
    accessibilityState={{ disabled: Boolean(disabled) }}
    style={({ pressed }) => [styles.tool, slim && styles.slimTool, pressed && styles.pressed, disabled && { opacity: 0.38 }]}
  >
    <ChessIcon name={icon} size={slim ? 18 : 20} color={danger ? C.danger : C.accent} />
    <Text style={styles.toolText} numberOfLines={1}>
      {label}
    </Text>
  </Pressable>
);

export const Avatar: React.FC<{ player?: { name?: string | null; avatar?: string | null; kind?: string } | null; size?: number }> = ({ player, size = 42 }) => {
  const shape = { width: size, height: size, borderRadius: size * 0.3 };
  if (player?.avatar) return <ProfileImage uri={player.avatar} pixelSize={Math.round(size * 3)} style={shape} />;
  return (
    <View style={[styles.avatar, shape]}>
      {player?.kind === 'bot' ? (
        <ComputerFace size={size * 0.6} color={C.accent2} />
      ) : player?.kind === 'open' ? (
        <ChessIcon name="add-person" size={size * 0.5} color={C.accent2} />
      ) : (
        <Text style={[styles.letter, { fontSize: size * 0.44 }]}>{(player?.name || '?').trim().charAt(0).toUpperCase() || '?'}</Text>
      )}
    </View>
  );
};

/** Three dots that take turns while somebody thinks. */
export const Dots: React.FC<{ color?: string; still?: boolean }> = ({ color = C.accent, still }) => {
  const beat = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (still) return undefined;
    const loop = Animated.loop(Animated.timing(beat, { toValue: 1, duration: 1100, easing: Easing.linear, useNativeDriver: true }));
    loop.start();
    return () => loop.stop();
  }, [beat, still]);
  return (
    <View style={styles.dots}>
      {[0, 0.18, 0.36].map((shift) => (
        <Animated.View
          key={shift}
          style={[
            styles.dot,
            { backgroundColor: color },
            {
              opacity: still
                ? 0.8
                : beat.interpolate({ inputRange: [0, 0.05 + shift, 0.22 + shift, 0.45 + shift, 1], outputRange: [0.3, 0.3, 1, 0.3, 0.3] }),
              transform: [
                { translateY: still ? 0 : beat.interpolate({ inputRange: [0, 0.05 + shift, 0.22 + shift, 0.45 + shift, 1], outputRange: [0, 0, -3, 0, 0] }) },
              ],
            },
          ]}
        />
      ))}
    </View>
  );
};

/** Slides and fades its content in. */
export const Rise: React.FC<{ children: React.ReactNode; delay?: number; still?: boolean; style?: StyleProp<ViewStyle> }> = ({ children, delay = 0, still, style }) => {
  const time = useRef(new Animated.Value(still ? 1 : 0)).current;
  useEffect(() => {
    if (still) return;
    Animated.timing(time, { toValue: 1, duration: 340, delay, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <Animated.View style={[style, { opacity: time, transform: [{ translateY: time.interpolate({ inputRange: [0, 1], outputRange: [14, 0] }) }] }]}>
      {children}
    </Animated.View>
  );
};

const styles = StyleSheet.create({
  btn: {
    minHeight: 48,
    paddingHorizontal: 16,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: C.line2,
    backgroundColor: 'rgba(255, 255, 255, 0.06)',
  },
  btnSmall: { minHeight: 36, paddingHorizontal: 13, borderRadius: 11 },
  btnText: { color: C.text, fontSize: 15, fontWeight: '700' },
  btnTextSmall: { fontSize: 13.5 },
  plain: {},
  main: { backgroundColor: C.accent, borderColor: C.accent2 },
  danger: { backgroundColor: '#D8414F', borderColor: C.danger },
  quiet: { backgroundColor: 'transparent', borderColor: 'transparent' },
  pressed: { opacity: 0.8, transform: [{ scale: 0.97 }] },
  disabled: { opacity: 0.5 },
  icon: {
    width: 40,
    height: 40,
    borderRadius: 13,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: C.line,
    backgroundColor: 'rgba(255, 255, 255, 0.05)',
  },
  iconOn: { borderColor: 'rgba(18, 200, 234, 0.4)', backgroundColor: 'rgba(18, 200, 234, 0.1)' },
  tool: {
    flex: 1,
    minHeight: 58,
    borderRadius: 16,
    gap: 4,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: C.line,
    backgroundColor: 'rgba(255, 255, 255, 0.045)',
  },
  slimTool: { minHeight: 44, paddingVertical: 4, flexDirection: 'row', gap: 7, borderRadius: 14 },
  toolText: { color: C.text, fontSize: 12, fontWeight: '700' },
  avatar: { alignItems: 'center', justifyContent: 'center', backgroundColor: '#20364C' },
  letter: { color: C.accent2, fontWeight: '800' },
  dots: { flexDirection: 'row', gap: 3, marginLeft: 6, alignItems: 'center' },
  dot: { width: 4.5, height: 4.5, borderRadius: 2.25 },
});
