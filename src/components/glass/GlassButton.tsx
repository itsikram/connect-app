import React from 'react';
import {
  ActivityIndicator,
  Animated,
  Pressable,
  StyleSheet,
  Text,
  View,
  type PressableProps,
  type StyleProp,
  type TextStyle,
  type ViewStyle,
} from 'react-native';
import { useTheme } from '../../contexts/ThemeContext';
import { GLASS_RADIUS, glassPalette } from '../../theme/glass';
import GlassSurface from './GlassSurface';
import { usePressScale } from './motion';

type Props = Omit<PressableProps, 'style' | 'children'> & {
  title: string;
  /** 'glass' is a neutral glass pill; 'tinted' fills with the accent. */
  tone?: 'glass' | 'tinted';
  icon?: React.ReactNode;
  loading?: boolean;
  style?: StyleProp<ViewStyle>;
  textStyle?: StyleProp<TextStyle>;
};

export default function GlassButton({
  title,
  tone = 'glass',
  icon,
  loading = false,
  disabled,
  style,
  textStyle,
  onPressIn,
  onPressOut,
  ...rest
}: Props) {
  const { colors, isDarkMode } = useTheme();
  const press = usePressScale();
  const tinted = tone === 'tinted';
  const textColor = tinted ? colors.onPrimary : colors.text.primary;

  return (
    <Animated.View style={[press.style, disabled && styles.disabled, style]}>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ disabled: !!disabled, busy: loading }}
        disabled={disabled || loading}
        onPressIn={e => {
          press.handlers.onPressIn();
          onPressIn?.(e);
        }}
        onPressOut={e => {
          press.handlers.onPressOut();
          onPressOut?.(e);
        }}
        {...rest}
      >
        {({ pressed }) => (
          <GlassSurface
            variant="button"
            interactive
            bordered={!tinted}
            highlight
            tintColor={tinted ? colors.primary : undefined}
            fallbackColor={tinted ? colors.primary : undefined}
            style={styles.surface}
          >
            {pressed ? (
              <View
                pointerEvents="none"
                style={[
                  StyleSheet.absoluteFill,
                  { backgroundColor: glassPalette(isDarkMode).pressedWash },
                ]}
              />
            ) : null}
            {loading ? (
              <ActivityIndicator color={textColor} />
            ) : (
              <View style={styles.row}>
                {icon}
                <Text style={[styles.text, { color: textColor }, textStyle]}>
                  {title}
                </Text>
              </View>
            )}
          </GlassSurface>
        )}
      </Pressable>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  surface: {
    minHeight: 48,
    borderRadius: GLASS_RADIUS.button,
    paddingHorizontal: 18,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  text: { fontSize: 16, fontWeight: '600' },
  disabled: { opacity: 0.5 },
});
