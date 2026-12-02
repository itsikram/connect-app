import React from 'react';
import {
  Animated,
  Pressable,
  StyleSheet,
  type PressableProps,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { useTheme } from '../../contexts/ThemeContext';
import { glassElevation, glassShadow } from '../../theme/glass';
import GlassSurface from './GlassSurface';
import { usePressScale } from './motion';

type Props = Omit<PressableProps, 'style' | 'children'> & {
  children: React.ReactNode;
  size?: number;
  /** 'tinted' fills the glass with the accent colour. */
  tone?: 'glass' | 'tinted';
  style?: StyleProp<ViewStyle>;
};

/** Floating action button on glass. Position it with `style`. */
export default function GlassFAB({
  children,
  size = 56,
  tone = 'tinted',
  style,
  onPressIn,
  onPressOut,
  ...rest
}: Props) {
  const { colors, isDarkMode } = useTheme();
  const press = usePressScale(0.92);
  const round = { width: size, height: size, borderRadius: size / 2 };
  const tinted = tone === 'tinted';

  return (
    <Animated.View style={[round, glassShadow(isDarkMode, 'high'), press.style, style]}>
      <Pressable
        accessibilityRole="button"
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
        <GlassSurface
          variant="fab"
          interactive
          bordered={!tinted}
          highlight
          tintColor={tinted ? colors.primary : undefined}
          fallbackColor={tinted ? colors.primary : undefined}
          style={[styles.center, round, glassElevation('high')]}
        >
          {children}
        </GlassSurface>
      </Pressable>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  center: { alignItems: 'center', justifyContent: 'center' },
});
