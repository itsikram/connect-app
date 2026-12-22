import React from 'react';
import {
  Pressable,
  StyleSheet,
  Text,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { useTheme } from '../../contexts/ThemeContext';
import { glassPalette } from '../../theme/glass';
import GlassSurface from './GlassSurface';

type Props = {
  title: string;
  message?: string;
  /** Leading node: an icon in a small tinted circle, an avatar… */
  icon?: React.ReactNode;
  /** Trailing node, e.g. a close button. */
  trailing?: React.ReactNode;
  onPress?: () => void;
  accessibilityLabel?: string;
  style?: StyleProp<ViewStyle>;
};

/**
 * Toast capsule (DESIGN.md §4): strong glass, centred at the top on
 * phones, an icon and 15/600 text. Only the look: callers animate it.
 */
export default function GlassToast({
  title,
  message,
  icon,
  trailing,
  onPress,
  accessibilityLabel,
  style,
}: Props) {
  const { colors, isDarkMode } = useTheme();
  const palette = glassPalette(isDarkMode);
  const body = (
    <GlassSurface variant="toast" rim shadow="high" style={[styles.capsule, style]}>
      {icon ? <View style={styles.icon}>{icon}</View> : null}
      <View style={styles.text}>
        <Text numberOfLines={2} style={[styles.title, { color: colors.text.primary }]}>
          {title}
        </Text>
        {message ? (
          <Text numberOfLines={2} style={[styles.message, { color: palette.muted }]}>
            {message}
          </Text>
        ) : null}
      </View>
      {trailing}
    </GlassSurface>
  );
  if (!onPress) {
    return (
      <View accessibilityRole="alert" accessibilityLabel={accessibilityLabel} accessibilityLiveRegion="polite">
        {body}
      </View>
    );
  }
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? (message ? `${title}, ${message}` : title)}
      accessibilityLiveRegion="polite"
    >
      {body}
    </Pressable>
  );
}

/** A small round, tinted backing for a toast's icon. */
export function GlassToastIcon({ color, children }: { color: string; children: React.ReactNode }) {
  return (
    <View style={[styles.iconDot, { backgroundColor: color }]}>{children}</View>
  );
}

const styles = StyleSheet.create({
  capsule: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'center',
    minHeight: 52,
    maxWidth: 440,
    borderRadius: 999,
    paddingLeft: 10,
    paddingRight: 18,
    paddingVertical: 8,
    gap: 10,
  },
  icon: { alignItems: 'center', justifyContent: 'center' },
  iconDot: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  text: { flexShrink: 1, minWidth: 0 },
  title: { fontSize: 15, fontWeight: '600', letterSpacing: -0.2 },
  message: { fontSize: 13, lineHeight: 17, marginTop: 1 },
});
