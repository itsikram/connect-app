import React from 'react';
import { StyleSheet, View, type ViewProps } from 'react-native';
import { useTheme } from '../../contexts/ThemeContext';
import {
  GLASS_RADIUS,
  glassElevation,
  glassLite,
  glassPalette,
  glassShadow,
} from '../../theme/glass';
import GlassSurface, { useGlassMode } from './GlassSurface';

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
  const mode = useGlassMode();

  // Lite cards, and every card where no blur is available (Android, web,
  // Reduce Transparency), are one plain view: the fill, hairline and
  // elevation sit on the same view as the content.
  if (look === 'lite' || mode === 'solid') {
    const fill =
      look === 'lite'
        ? glassLite(isDarkMode, radius)
        : {
            ...glassLite(isDarkMode, radius),
            backgroundColor: glassPalette(isDarkMode).fallback.card,
          };
    return (
      <View
        style={[
          fill,
          elevated && glassShadow(isDarkMode),
          elevated && glassElevation(),
          style,
        ]}
        {...rest}
      >
        {children}
      </View>
    );
  }

  // iOS glass/blur clips its own content, so the shadow sits on an outer
  // view and the glass is drawn behind the children.
  return (
    <View
      style={[{ borderRadius: radius }, elevated && glassShadow(isDarkMode), style]}
      {...rest}
    >
      <GlassSurface
        variant="card"
        bordered
        highlight
        pointerEvents="none"
        style={[StyleSheet.absoluteFill, { borderRadius: radius }]}
      />
      {children}
    </View>
  );
}
