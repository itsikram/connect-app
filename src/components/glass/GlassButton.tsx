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
import {
  GLASS_RADIUS,
  GLASS_SIZE,
  glassPalette,
} from '../../theme/glass';
import GlassSurface from './GlassSurface';
import { usePressScale } from './motion';

export type GlassButtonVariant = 'glass' | 'prominent' | 'plain' | 'destructive';
export type GlassButtonSize = 'small' | 'regular' | 'large';

export type GlassButtonProps = Omit<PressableProps, 'style' | 'children'> & {
  title: string;
  /**
   * glass: regular glass + rim. prominent: brand tint (the primary action).
   * plain: text only in the accent colour. destructive: red text on glass,
   * or a red fill with `filled`.
   */
  variant?: GlassButtonVariant;
  /** Older name: 'tinted' is the same as variant="prominent". */
  tone?: 'glass' | 'tinted';
  /** 36, 44 (default) or 52 tall. */
  size?: GlassButtonSize;
  /** destructive only: a red capsule with white text, for the final confirm. */
  filled?: boolean;
  icon?: React.ReactNode;
  loading?: boolean;
  style?: StyleProp<ViewStyle>;
  textStyle?: StyleProp<TextStyle>;
};

const HEIGHT: Record<GlassButtonSize, number> = GLASS_SIZE.button;
const FONT: Record<GlassButtonSize, number> = { small: 15, regular: 16, large: 17 };
const PAD: Record<GlassButtonSize, number> = { small: 14, regular: 16, large: 22 };

/** iOS 26 capsule button (DESIGN.md §4). */
export default function GlassButton({
  title,
  variant,
  tone,
  size = 'regular',
  filled = false,
  icon,
  loading = false,
  disabled,
  style,
  textStyle,
  onPressIn,
  onPressOut,
  ...rest
}: GlassButtonProps) {
  const { colors, isDarkMode } = useTheme();
  const palette = glassPalette(isDarkMode);
  const press = usePressScale();
  const kind: GlassButtonVariant = variant ?? (tone === 'tinted' ? 'prominent' : 'glass');
  const redFill = kind === 'destructive' && filled;
  const brandFill = kind === 'prominent';

  const textColor = brandFill
    ? colors.onPrimary
    : redFill
    ? '#FFFFFF'
    : kind === 'destructive'
    ? palette.destructive
    : kind === 'plain'
    ? colors.primary
    : colors.text.primary;

  const shape = {
    minHeight: HEIGHT[size],
    borderRadius: GLASS_RADIUS.button,
    paddingHorizontal: PAD[size],
  };

  const content = loading ? (
    <ActivityIndicator color={textColor} />
  ) : (
    <View style={styles.row}>
      {icon}
      <Text
        numberOfLines={1}
        style={[styles.text, { color: textColor, fontSize: FONT[size] }, textStyle]}
      >
        {title}
      </Text>
    </View>
  );

  return (
    <Animated.View style={[press.style, disabled && styles.disabled, style]}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={title}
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
        {({ pressed }) =>
          kind === 'plain' ? (
            <View
              style={[
                styles.center,
                shape,
                pressed && { backgroundColor: palette.pressedWash },
              ]}
            >
              {content}
            </View>
          ) : (
            <GlassSurface
              variant="button"
              interactive
              rim
              shadow="low"
              prominent={brandFill || redFill}
              tintColor={brandFill ? colors.primary : redFill ? palette.destructive : undefined}
              fallbackColor={
                brandFill ? colors.primary : redFill ? palette.destructive : undefined
              }
              style={[styles.center, shape]}
            >
              {pressed ? (
                <View
                  pointerEvents="none"
                  style={[
                    StyleSheet.absoluteFill,
                    { backgroundColor: palette.pressedWash, borderRadius: GLASS_RADIUS.button },
                  ]}
                />
              ) : null}
              {content}
            </GlassSurface>
          )
        }
      </Pressable>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  center: { alignItems: 'center', justifyContent: 'center' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  text: { fontWeight: '600', letterSpacing: -0.2 },
  disabled: { opacity: 0.45 },
});
