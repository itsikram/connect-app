import React from 'react';
import {
  Animated,
  Pressable,
  StyleSheet,
  Text,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { useTheme } from '../../contexts/ThemeContext';
import { GLASS_RADIUS, glassPalette } from '../../theme/glass';
import GlassSurface from './GlassSurface';
import { useReduceMotion } from './motion';

type MenuProps = {
  /** Drives the open animation (scale 0.92 → 1 + fade from the anchor). */
  visible?: boolean;
  /** CSS-like origin of the scale, e.g. 'top right' for a menu under a button. */
  origin?: string;
  style?: StyleProp<ViewStyle>;
  children?: React.ReactNode;
};

/**
 * Menu / popover / dropdown container (DESIGN.md §4): strong glass,
 * radius 22, padding 6. Put GlassMenuItem rows inside.
 */
export function GlassMenu({ visible = true, origin = 'top right', style, children }: MenuProps) {
  const reduce = useReduceMotion();
  const progress = React.useRef(new Animated.Value(visible ? 0 : 0)).current;

  React.useEffect(() => {
    if (!visible) {
      progress.setValue(0);
      return;
    }
    if (reduce) {
      progress.setValue(1);
      return;
    }
    progress.setValue(0);
    Animated.spring(progress, {
      toValue: 1,
      useNativeDriver: true,
      speed: 22,
      bounciness: 7,
    }).start();
  }, [visible, reduce, progress]);

  return (
    <Animated.View
      style={[
        {
          transformOrigin: origin,
          opacity: progress.interpolate({ inputRange: [0, 0.4, 1], outputRange: [0, 1, 1] }),
          transform: [
            { scale: progress.interpolate({ inputRange: [0, 1], outputRange: [0.92, 1] }) },
          ],
        } as any,
        style,
      ]}
    >
      <GlassSurface variant="sheet" rim shadow="high" style={styles.menu}>
        {children}
      </GlassSurface>
    </Animated.View>
  );
}

type ItemProps = {
  label: string;
  /** Leading icon node (already sized and coloured, or use `iconColor`). */
  icon?: React.ReactNode;
  destructive?: boolean;
  disabled?: boolean;
  /** Trailing node (a check mark, a shortcut…). */
  trailing?: React.ReactNode;
  onPress?: () => void;
  accessibilityLabel?: string;
  accessibilityHint?: string;
};

/** A 44-tall menu row with a 14-radius press highlight. */
export function GlassMenuItem({
  label,
  icon,
  destructive = false,
  disabled = false,
  trailing,
  onPress,
  accessibilityLabel,
  accessibilityHint,
}: ItemProps) {
  const { colors, isDarkMode } = useTheme();
  const palette = glassPalette(isDarkMode);
  const color = destructive ? palette.destructive : colors.text.primary;
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="menuitem"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityHint={accessibilityHint}
      accessibilityState={{ disabled }}
      style={({ pressed }) => [
        styles.item,
        pressed && { backgroundColor: palette.activeLens },
        disabled && styles.disabled,
      ]}
    >
      {icon ? <View style={styles.icon}>{icon}</View> : null}
      <Text numberOfLines={1} style={[styles.label, { color }]}>
        {label}
      </Text>
      {trailing}
    </Pressable>
  );
}

/** A hairline between groups of menu items. */
export function GlassMenuDivider() {
  const { isDarkMode } = useTheme();
  return <View style={[styles.divider, { backgroundColor: glassPalette(isDarkMode).hairline }]} />;
}

const styles = StyleSheet.create({
  menu: { borderRadius: GLASS_RADIUS.menu, padding: 6, minWidth: 200 },
  item: {
    minHeight: 44,
    borderRadius: GLASS_RADIUS.menuItem,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    gap: 12,
  },
  icon: { width: 22, alignItems: 'center' },
  label: { flex: 1, fontSize: 16, fontWeight: '500' },
  divider: { height: StyleSheet.hairlineWidth, marginVertical: 4, marginHorizontal: 10 },
  disabled: { opacity: 0.45 },
});
