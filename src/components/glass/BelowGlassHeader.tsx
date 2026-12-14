import React from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import useGlassHeaderInset from './useGlassHeaderInset';

/**
 * Keeps a whole screen below the floating glass app header (no padding when
 * the screen has no such header). For screens whose own layout must not
 * scroll under the bar: full-screen media, cameras, pagers.
 */
export default function BelowGlassHeader({
  style,
  children,
}: {
  style?: StyleProp<ViewStyle>;
  children?: React.ReactNode;
}) {
  const inset = useGlassHeaderInset();
  return <View style={[styles.fill, { paddingTop: inset }, style]}>{children}</View>;
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
});
