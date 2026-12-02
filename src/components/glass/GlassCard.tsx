import React from 'react';
import { StyleSheet, View, type ViewProps } from 'react-native';
import { useTheme } from '../../contexts/ThemeContext';
import { GLASS_RADIUS, glassLite, glassShadow } from '../../theme/glass';
import GlassSurface from './GlassSurface';

type Props = ViewProps & {
  /**
   * 'glass' draws a real glass/blur card (use for one-off cards and
   * chrome). 'lite' is a tinted card with a hairline and no blur, for rows
   * repeated in lists.
   */
  look?: 'glass' | 'lite';
  radius?: number;
  elevated?: boolean;
  children?: React.ReactNode;
};

export default function GlassCard({
  look = 'glass',
  radius = GLASS_RADIUS.card,
  elevated = true,
  style,
  children,
  ...rest
}: Props) {
  const { isDarkMode } = useTheme();
  const shadow = elevated ? glassShadow(isDarkMode) : null;

  if (look === 'lite') {
    return (
      <View style={[glassLite(isDarkMode, radius), shadow, style]} {...rest}>
        {children}
      </View>
    );
  }

  // The shadow sits on an outer view: the glass clips its own content.
  return (
    <View style={[{ borderRadius: radius }, shadow, styles.outer, style]} {...rest}>
      <GlassSurface
        variant="card"
        bordered
        highlight
        style={[StyleSheet.absoluteFill, { borderRadius: radius }]}
      />
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  outer: { backgroundColor: 'transparent' },
});
