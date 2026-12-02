import React from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { useTheme } from '../../contexts/ThemeContext';
import { glassPalette } from '../../theme/glass';

let LinearGradient: React.ComponentType<any> | null | undefined;
function getLinearGradient() {
  if (LinearGradient !== undefined) return LinearGradient;
  try {
    LinearGradient = require('expo-linear-gradient').LinearGradient;
  } catch (_) {
    LinearGradient = null;
  }
  return LinearGradient;
}

type Props = {
  style?: StyleProp<ViewStyle>;
  children?: React.ReactNode;
  /** Override the themed gradient (e.g. a chat theme). */
  colors?: readonly string[];
};

/**
 * A subtle themed gradient for glass to sit on, instead of a flat opaque
 * fill. Falls back to the gradient's middle colour if the native module is
 * missing.
 */
export default function GlassBackground({ style, children, colors }: Props) {
  const { isDarkMode } = useTheme();
  const stops = colors ?? glassPalette(isDarkMode).backdrop;
  const Gradient = getLinearGradient();

  return (
    <View style={[styles.root, { backgroundColor: stops[1] ?? stops[0] }, style]}>
      {Gradient ? (
        <Gradient
          pointerEvents="none"
          colors={stops as string[]}
          start={{ x: 0, y: 0 }}
          end={{ x: 0.6, y: 1 }}
          style={StyleSheet.absoluteFill}
        />
      ) : null}
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
});
