import React, { useEffect, useRef } from 'react';
import { ActivityIndicator, Animated, Easing, Pressable, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import Icon from 'react-native-vector-icons/MaterialIcons';
import { useTheme } from '../../contexts/ThemeContext';
import ProfileImage from '../ProfileImage';
import { useReduceMotion } from '../glass/motion';
import { fileKind, type FileKind } from '../../lib/connectShare/model';

export function useShareColors() {
  const { colors, isDarkMode } = useTheme();
  const c = colors as any;
  return {
    isDarkMode,
    primary: c.primary as string,
    onPrimary: (c.onPrimary as string) || '#FFFFFF',
    text: c.text.primary as string,
    muted: c.text.secondary as string,
    background: c.background.primary as string,
    card: c.surface.secondary as string,
    elevated: (c.surface.elevated as string) || (c.surface.secondary as string),
    border: c.border.primary as string,
    success: (c.status?.success as string) || '#22C55E',
    warning: (c.status?.warning as string) || '#F59E0B',
    error: (c.status?.error as string) || '#EF4444',
    tint: isDarkMode ? 'rgba(18,200,234,0.14)' : 'rgba(5,122,151,0.10)',
    warnTint: isDarkMode ? 'rgba(245,158,11,0.16)' : 'rgba(180,83,9,0.10)',
  };
}

const KIND_ICON: Record<FileKind, string> = {
  image: 'image',
  video: 'movie',
  audio: 'audiotrack',
  pdf: 'picture-as-pdf',
  apk: 'phone-android',
  archive: 'archive',
  doc: 'description',
  other: 'insert-drive-file',
};

export const iconForFile = (mime: string, name: string) => KIND_ICON[fileKind(mime, name)];

export function Chip({ label, icon, tone = 'neutral' }: { label: string; icon?: string; tone?: 'neutral' | 'primary' | 'success' | 'warning' }) {
  const c = useShareColors();
  const color = tone === 'primary' ? c.primary : tone === 'success' ? c.success : tone === 'warning' ? c.warning : c.muted;
  const background = tone === 'warning' ? c.warnTint : tone === 'neutral' ? c.card : c.tint;
  return (
    <View style={[styles.chip, { backgroundColor: background }]}>
      {icon ? <Icon name={icon} size={12} color={color} /> : null}
      <Text style={[styles.chipText, { color }]} numberOfLines={1}>
        {label}
      </Text>
    </View>
  );
}

export function ProgressBar({ value, color, style }: { value: number; color?: string; style?: StyleProp<ViewStyle> }) {
  const c = useShareColors();
  const width = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    Animated.timing(width, {
      toValue: Math.max(0, Math.min(1, value || 0)),
      duration: 250,
      easing: Easing.out(Easing.quad),
      useNativeDriver: false,
    }).start();
  }, [value, width]);
  return (
    <View style={[styles.track, { backgroundColor: c.border }, style]}>
      <Animated.View
        style={[
          styles.fill,
          {
            backgroundColor: color || c.primary,
            width: width.interpolate({ inputRange: [0, 1], outputRange: ['0%', '100%'] }),
          },
        ]}
      />
    </View>
  );
}

const initialsOf = (name: string) =>
  String(name || '?')
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() || '')
    .join('') || '?';

/** Profile photo, or the person's initials when there is none (offline Wi-Fi finds). */
export function Avatar({ uri, name, size, ring }: { uri?: string; name: string; size: number; ring?: string }) {
  const c = useShareColors();
  const frame = { width: size, height: size, borderRadius: size / 2 };
  return (
    <View style={[frame, ring ? { borderWidth: 2.5, borderColor: ring, padding: 2 } : null]}>
      {uri ? (
        <ProfileImage uri={uri} pixelSize={size * 2} style={[styles.fillAll, { borderRadius: size / 2 }]} />
      ) : (
        <View style={[styles.fillAll, styles.initials, { borderRadius: size / 2, backgroundColor: c.tint }]}>
          <Text style={{ color: c.primary, fontWeight: '700', fontSize: Math.max(12, size * 0.36) }}>{initialsOf(name)}</Text>
        </View>
      )}
    </View>
  );
}

/** A soft breathing pulse, for "waiting" states. Off with Reduce Motion. */
export function Pulse({ children, active = true }: { children: React.ReactNode; active?: boolean }) {
  const reduce = useReduceMotion();
  const scale = useRef(new Animated.Value(1)).current;
  useEffect(() => {
    if (!active || reduce) {
      scale.setValue(1);
      return;
    }
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(scale, { toValue: 1.08, duration: 700, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
        Animated.timing(scale, { toValue: 1, duration: 700, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [active, reduce, scale]);
  return <Animated.View style={{ transform: [{ scale }] }}>{children}</Animated.View>;
}

/** The sheet and card buttons: filled, outlined or text only. */
export function Button({
  label,
  icon,
  onPress,
  variant = 'primary',
  disabled,
  busy,
  style,
  accessibilityLabel,
}: {
  label: string;
  icon?: string;
  onPress: () => void;
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger';
  disabled?: boolean;
  busy?: boolean;
  style?: StyleProp<ViewStyle>;
  accessibilityLabel?: string;
}) {
  const c = useShareColors();
  const filled = variant === 'primary';
  const color = filled ? c.onPrimary : variant === 'danger' ? c.error : variant === 'ghost' ? c.primary : c.text;
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled || busy}
      style={({ pressed }) => [
        styles.button,
        filled && { backgroundColor: c.primary },
        variant === 'secondary' || variant === 'danger' ? { borderWidth: 1, borderColor: c.border, backgroundColor: c.background } : null,
        (disabled || busy) && { opacity: 0.55 },
        pressed && { opacity: 0.8 },
        style,
      ]}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel || label}
      accessibilityState={{ disabled: Boolean(disabled || busy), busy: Boolean(busy) }}
    >
      {busy ? <ActivityIndicator size="small" color={color} /> : icon ? <Icon name={icon} size={18} color={color} /> : null}
      <Text style={[styles.buttonText, { color }]} numberOfLines={1}>
        {label}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    borderRadius: 999,
    paddingHorizontal: 18,
    minHeight: 48,
  },
  buttonText: { fontSize: 15, fontWeight: '700' },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 3,
    maxWidth: 160,
  },
  chipText: { fontSize: 11.5, fontWeight: '600' },
  track: { height: 6, borderRadius: 3, overflow: 'hidden' },
  fill: { height: 6, borderRadius: 3 },
  fillAll: { width: '100%', height: '100%' },
  initials: { alignItems: 'center', justifyContent: 'center' },
});
