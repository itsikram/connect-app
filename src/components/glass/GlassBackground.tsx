import React from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { useTheme } from '../../contexts/ThemeContext';
import { glassBackdrop } from '../../theme/glass';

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
  /** Override the gradient wash (e.g. for a chat theme). */
  colors?: readonly string[];
  /** Override the base colour under the wash. */
  baseColor?: string;
};

/**
 * A screen background with depth for glass to sit on: the theme's
 * background colour with a faint accent gradient wash over it. Without the
 * gradient module it is just the flat background colour, as before.
 */
export default function GlassBackground({
  style,
  children,
  colors,
  baseColor,
}: Props) {
  const { isDarkMode, colors: theme } = useTheme();
  const stops =
    colors ?? glassBackdrop(theme.primary, theme.secondary, isDarkMode);
  const Gradient = getLinearGradient();

  return (
    <View
      style={[
        styles.root,
        { backgroundColor: baseColor ?? theme.background.primary },
        style,
      ]}
    >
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
