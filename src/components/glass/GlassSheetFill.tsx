import React from 'react';
import { StyleSheet } from 'react-native';
import { GLASS_RADIUS } from '../../theme/glass';
import GlassSurface, { useGlassMode } from './GlassSurface';

/**
 * Drop-in glass for an existing sheet or modal card: render it as the
 * card's first child and give the card `useGlassFillColor(itsColour)` as
 * its background. Where blur is available the card turns into glass; where
 * it stays solid (Android, web, Reduce Transparency) it keeps its own fill
 * and gets the glass rim and sheen on top.
 */
export default function GlassSheetFill({
  placement = 'bottom',
  radius = GLASS_RADIUS.sheet,
}: {
  placement?: 'bottom' | 'center';
  radius?: number;
}) {
  const mode = useGlassMode();
  const corners =
    placement === 'bottom'
      ? { borderTopLeftRadius: radius, borderTopRightRadius: radius }
      : { borderRadius: radius };
  return (
    <GlassSurface
      variant="sheet"
      rim
      pointerEvents="none"
      // Solid: only the rim and sheen, over the card's own colour.
      fallbackColor={mode === 'solid' ? 'transparent' : undefined}
      style={[StyleSheet.absoluteFill, corners]}
    />
  );
}

/** The card's own colour where it stays solid, transparent over glass. */
export function useGlassFillColor<T>(color: T): T | 'transparent' {
  return useGlassMode() === 'solid' ? color : 'transparent';
}
