import React from 'react';
import {
  Animated,
  Pressable,
  StyleSheet,
  View,
  type PressableProps,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { useTheme } from '../../contexts/ThemeContext';
import { GLASS_SIZE, glassPalette } from '../../theme/glass';
import GlassSurface from './GlassSurface';
import { usePressScale } from './motion';

type Props = Omit<PressableProps, 'style' | 'children'> & {
  children: React.ReactNode;
  /** Diameter; 44 by default (the iOS touch target). */
  size?: number;
  /** glass (default), prominent (brand tint) or plain (no glass, wash on press). */
  variant?: 'glass' | 'prominent' | 'plain';
  /** Optional tint, e.g. a dark tint for media overlays. */
  tintColor?: string;
  glassStyle?: 'regular' | 'clear';
  /** Drop shadow; on by default for glass that floats over content. */
  shadow?: 'low' | 'high' | false;
  /** Draws the selected / open state (e.g. a menu that this button opened). */
  selected?: boolean;
  style?: StyleProp<ViewStyle>;
};

/** A round glass button for a single icon (DESIGN.md §3: 44 × 44 circle). */
export default function GlassIconButton({
  children,
  size = GLASS_SIZE.iconButton,
  variant = 'glass',
  tintColor,
  glassStyle,
  shadow = 'low',
  selected = false,
  style,
  onPressIn,
  onPressOut,
  ...rest
}: Props) {
  const { colors, isDarkMode } = useTheme();
  const palette = glassPalette(isDarkMode);
  const press = usePressScale(0.92);
  const round = { width: size, height: size, borderRadius: size / 2 };
  const prominent = variant === 'prominent';

  return (
    <Animated.View style={[press.style, style]}>
      <Pressable
        accessibilityRole="button"
        hitSlop={size < 44 ? (44 - size) / 2 : undefined}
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
        {({ pressed }) => {
          const wash =
            pressed || selected ? (
              <View
                pointerEvents="none"
                style={[
                  StyleSheet.absoluteFill,
                  round,
                  { backgroundColor: selected && !pressed ? palette.activeLens : palette.pressedWash },
                ]}
              />
            ) : null;
          if (variant === 'plain') {
            return (
              <View style={[styles.center, round]}>
                {wash}
                {children}
              </View>
            );
          }
          return (
            <GlassSurface
              variant="chip"
              interactive
              rim
              shadow={shadow || undefined}
              glassStyle={glassStyle}
              prominent={prominent}
              tintColor={prominent ? colors.primary : tintColor}
              fallbackColor={prominent ? colors.primary : undefined}
              style={[styles.center, round]}
            >
              {wash}
              {children}
            </GlassSurface>
          );
        }}
      </Pressable>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  center: { alignItems: 'center', justifyContent: 'center' },
});
