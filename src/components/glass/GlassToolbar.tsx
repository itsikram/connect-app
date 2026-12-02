import React from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '../../contexts/ThemeContext';
import { glassPalette } from '../../theme/glass';
import GlassSurface from './GlassSurface';

type Props = {
  /** Which edge the bar is pinned to; adds that safe-area inset. */
  edge?: 'top' | 'bottom' | 'none';
  style?: StyleProp<ViewStyle>;
  contentStyle?: StyleProp<ViewStyle>;
  children?: React.ReactNode;
};

/** A glass bar for screen headers, composers and bottom action rows. */
export default function GlassToolbar({
  edge = 'top',
  style,
  contentStyle,
  children,
}: Props) {
  const insets = useSafeAreaInsets();
  const { isDarkMode } = useTheme();
  const hairline = glassPalette(isDarkMode).hairline;
  const pad =
    edge === 'top'
      ? { paddingTop: insets.top, borderBottomColor: hairline, borderBottomWidth: StyleSheet.hairlineWidth }
      : edge === 'bottom'
      ? { paddingBottom: insets.bottom, borderTopColor: hairline, borderTopWidth: StyleSheet.hairlineWidth }
      : null;

  return (
    <GlassSurface variant="bar" style={[pad, style]}>
      <View style={[styles.row, contentStyle]}>{children}</View>
    </GlassSurface>
  );
}

const styles = StyleSheet.create({
  row: {
    minHeight: 52,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
  },
});
