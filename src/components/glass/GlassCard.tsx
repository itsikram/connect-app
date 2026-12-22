import React from 'react';
import { StyleSheet, View, type ViewProps } from 'react-native';
import { useTheme } from '../../contexts/ThemeContext';
import { GLASS_RADIUS, glassLite, glassLiteRaised } from '../../theme/glass';
import GlassSurface from './GlassSurface';

type Props = ViewProps & {
  /**
   * 'lite' (default) is the content-layer card: a translucent tint with the
   * glass rim and a soft shadow, no blur (posts, list groups, settings).
   * 'glass' draws real glass / blur, for one-off floating cards.
   */
  look?: 'glass' | 'lite';
  radius?: number;
  elevated?: boolean;
  children?: React.ReactNode;
};

/** A content card, radius 26 (DESIGN.md §3). */
export default function GlassCard({
  look = 'lite',
  radius = GLASS_RADIUS.card,
  elevated = true,
  style,
  children,
  ...rest
}: Props) {
  const { isDarkMode } = useTheme();

  if (look === 'lite') {
    return (
      <View
        style={[
          elevated ? glassLiteRaised(isDarkMode, radius) : glassLite(isDarkMode, radius),
          style,
        ]}
        {...rest}
      >
        {children}
      </View>
    );
  }

  return (
    <GlassSurface
      variant="card"
      rim
      shadow={elevated ? 'low' : undefined}
      style={[{ borderRadius: radius }, styles.clip, style]}
      {...rest}
    >
      {children}
    </GlassSurface>
  );
}

const styles = StyleSheet.create({
  clip: { overflow: 'hidden' },
});
