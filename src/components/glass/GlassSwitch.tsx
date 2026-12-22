import React from 'react';
import {
  Animated,
  Pressable,
  StyleSheet,
  View,
  type ColorValue,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { useTheme } from '../../contexts/ThemeContext';
import { CAN_BOX_SHADOW, GLASS_SPRING, glassPalette } from '../../theme/glass';
import { useReduceMotion } from './motion';

export type GlassSwitchProps = {
  value: boolean;
  onValueChange?: (value: boolean) => void | Promise<void>;
  disabled?: boolean;
  /**
   * Same shape as React Native's Switch: `true` overrides the accent. The off
   * track is always the iOS 26 grey, so every switch reads the same.
   */
  trackColor?: { false?: ColorValue | null; true?: ColorValue | null };
  /** Accepted for drop-in use; the iOS 26 thumb is always white. */
  thumbColor?: ColorValue;
  /** Accepted for drop-in use (Android Switch prop). */
  ios_backgroundColor?: ColorValue;
  accessibilityLabel?: string;
  accessibilityHint?: string;
  testID?: string;
  style?: StyleProp<ViewStyle>;
};

const TRACK_W = 52;
const TRACK_H = 32;
const PAD = 2;
const THUMB = TRACK_H - PAD * 2; // 28
const THUMB_PRESSED = 36;

/**
 * iOS 26 switch (DESIGN.md §4): capsule track, accent when on; a white
 * capsule thumb that widens while pressed and slides with the glass spring.
 * A drop-in for React Native's Switch (value / onValueChange / disabled).
 */
export default function GlassSwitch({
  value,
  onValueChange,
  disabled = false,
  trackColor,
  accessibilityLabel,
  accessibilityHint,
  testID,
  style,
}: GlassSwitchProps) {
  const { colors, isDarkMode } = useTheme();
  const palette = glassPalette(isDarkMode);
  const reduce = useReduceMotion();
  const on = React.useRef(new Animated.Value(value ? 1 : 0)).current;
  const width = React.useRef(new Animated.Value(THUMB)).current;

  React.useEffect(() => {
    if (reduce) {
      on.setValue(value ? 1 : 0);
      return;
    }
    Animated.spring(on, { toValue: value ? 1 : 0, useNativeDriver: false, ...GLASS_SPRING }).start();
  }, [value, reduce, on]);

  const grow = (pressed: boolean) => {
    const toValue = pressed && !reduce ? THUMB_PRESSED : THUMB;
    Animated.spring(width, { toValue, useNativeDriver: false, speed: 40, bounciness: 6 }).start();
  };

  const offColor = palette.switchOff;
  const onColor = (trackColor?.true as string) || colors.primary;
  const travel = Animated.subtract(TRACK_W - PAD * 2, width);
  const left = Animated.add(PAD, Animated.multiply(on, travel));
  const background = on.interpolate({ inputRange: [0, 1], outputRange: [offColor, onColor] });

  return (
    <Pressable
      testID={testID}
      disabled={disabled}
      onPress={() => {
        if (!disabled) onValueChange?.(!value);
      }}
      onPressIn={() => grow(true)}
      onPressOut={() => grow(false)}
      hitSlop={6}
      accessibilityRole="switch"
      accessibilityLabel={accessibilityLabel}
      accessibilityHint={accessibilityHint}
      accessibilityState={{ checked: value, disabled }}
      style={[disabled && styles.disabled, style]}
    >
      <Animated.View style={[styles.track, { backgroundColor: background }]}>
        <Animated.View style={[styles.thumb, { left, width }]}>
          <View style={styles.thumbSheen} />
        </Animated.View>
      </Animated.View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  track: {
    width: TRACK_W,
    height: TRACK_H,
    borderRadius: TRACK_H / 2,
  },
  thumb: {
    position: 'absolute',
    top: PAD,
    height: THUMB,
    borderRadius: THUMB / 2,
    backgroundColor: '#FFFFFF',
    ...(CAN_BOX_SHADOW
      ? ({ boxShadow: '0px 3px 8px 0px rgba(0, 0, 0, 0.15), 0px 1px 1px 0px rgba(0, 0, 0, 0.16), 0px 3px 1px 0px rgba(0, 0, 0, 0.1)' } as ViewStyle)
      : { elevation: 2 }),
  },
  thumbSheen: {
    ...StyleSheet.absoluteFillObject,
    borderRadius: THUMB / 2,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(0, 0, 0, 0.04)',
  },
  disabled: { opacity: 0.4 },
});
