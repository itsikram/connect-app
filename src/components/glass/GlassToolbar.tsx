import React from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '../../contexts/ThemeContext';
import { GLASS_SIZE, glassPalette } from '../../theme/glass';
import GlassSurface from './GlassSurface';

type Props = {
  /** Which edge the bar is pinned to; adds that safe-area inset. */
  edge?: 'top' | 'bottom' | 'none';
  /**
   * 'floating' (iOS 26) draws a glass capsule inset from the screen edges
   * instead of a full-width bar.
   */
  look?: 'bar' | 'floating';
  style?: StyleProp<ViewStyle>;
  contentStyle?: StyleProp<ViewStyle>;
  children?: React.ReactNode;
};

/** A glass bar for screen headers, composers and bottom action rows. */
export default function GlassToolbar({
  edge = 'top',
  look = 'bar',
  style,
  contentStyle,
  children,
}: Props) {
  const insets = useSafeAreaInsets();
  const { isDarkMode } = useTheme();
  const hairline = glassPalette(isDarkMode).hairline;

  if (look === 'floating') {
    const pad =
      edge === 'top'
        ? { paddingTop: insets.top + 6 }
        : edge === 'bottom'
        ? { paddingBottom: insets.bottom + GLASS_SIZE.tabBarBottom }
        : null;
    return (
      <View pointerEvents="box-none" style={[styles.floatingWrap, pad, style]}>
        <GlassSurface variant="bar" rim shadow="high" style={styles.capsule}>
          <View style={[styles.row, contentStyle]}>{children}</View>
        </GlassSurface>
      </View>
    );
  }

  const pad =
    edge === 'top'
      ? { paddingTop: insets.top, borderBottomColor: hairline, borderBottomWidth: StyleSheet.hairlineWidth }
      : edge === 'bottom'
      ? { paddingBottom: insets.bottom, borderTopColor: hairline, borderTopWidth: StyleSheet.hairlineWidth }
      : null;

  return (
    <GlassSurface variant="bar" sheen={glassPalette(isDarkMode).sheen} style={[pad, style]}>
      <View style={[styles.row, contentStyle]}>{children}</View>
    </GlassSurface>
  );
}

const styles = StyleSheet.create({
  floatingWrap: { paddingHorizontal: GLASS_SIZE.tabBarSide },
  capsule: { borderRadius: 999, minHeight: 52 },
  row: {
    minHeight: 52,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
  },
});
