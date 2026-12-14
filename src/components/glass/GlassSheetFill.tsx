import React from 'react';
import { StyleSheet } from 'react-native';
import { GLASS_RADIUS } from '../../theme/glass';
import GlassSurface, { useGlassMode } from './GlassSurface';

/**
 * Drop-in glass for an existing sheet or modal card: render it as the
 * card's first child and give the card `useGlassFillColor(itsColour)` as
 * its background. Where blur is available the card turns into glass; on
 * Android, web and with Reduce Transparency nothing changes (solid fill).
 */
export default function GlassSheetFill({
  placement = 'bottom',
  radius = GLASS_RADIUS.sheet,
}: {
  placement?: 'bottom' | 'center';
  radius?: number;
}) {
  const mode = useGlassMode();
  if (mode === 'solid') return null;
  const corners =
    placement === 'bottom'
      ? { borderTopLeftRadius: radius, borderTopRightRadius: radius }
      : { borderRadius: radius };
  return (
    <GlassSurface
      variant="sheet"
      bordered
      highlight
      pointerEvents="none"
      style={[StyleSheet.absoluteFill, corners]}
    />
  );
}

/** The card's own colour where it stays solid, transparent over glass. */
export function useGlassFillColor<T>(color: T): T | 'transparent' {
  return useGlassMode() === 'solid' ? color : 'transparent';
}
