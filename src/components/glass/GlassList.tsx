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
import {
  GLASS_RADIUS,
  GLASS_SIZE,
  GLASS_TILE_GRADIENT,
  glassGradient,
  glassLite,
  glassLiteRaised,
  glassPalette,
} from '../../theme/glass';
import { ConnectGlyphView } from '../icons/ConnectIcon';
import {
  APP_NAMES,
  COMMUNITY_NAMES,
  CONNECT_ICONS,
  FA_NAMES,
  type ConnectGlyph,
} from '../icons/connectIcons';

/** A Connect glyph by its own name or by a Material / Font Awesome / community name. */
export function glassGlyph(name?: string): ConnectGlyph | undefined {
  if (!name) return undefined;
  return (
    CONNECT_ICONS[name] ??
    CONNECT_ICONS[APP_NAMES[name]] ??
    CONNECT_ICONS[FA_NAMES[name]] ??
    CONNECT_ICONS[COMMUNITY_NAMES[name]]
  );
}

/** Left edge of a row's text when it has an icon tile: separators start here. */
export const GLASS_ROW_TEXT_INSET = 58;

/**
 * Settings icon tile (DESIGN.md §3): 30 × 30, radius 8, the brand cyan
 * gradient with a white glyph. Pass a Connect icon name or your own node.
 */
export function GlassIconTile({
  name,
  glyph,
  colors,
  size = GLASS_SIZE.tile,
  children,
  style,
}: {
  /** A Connect icon name (see icons/connectIcons.ts). */
  name?: string;
  glyph?: ConnectGlyph;
  /** Gradient stops; brand cyan by default (red for destructive rows, …). */
  colors?: readonly string[];
  size?: number;
  children?: React.ReactNode;
  style?: StyleProp<ViewStyle>;
}) {
  const stops = colors ?? GLASS_TILE_GRADIENT;
  const icon = glyph ?? glassGlyph(name);
  return (
    <View
      style={[
        styles.tile,
        {
          width: size,
          height: size,
          borderRadius: Math.round(size * 0.27),
          backgroundColor: stops[stops.length - 1],
        },
        { backgroundImage: glassGradient(stops, '160deg') } as ViewStyle,
        style,
      ]}
    >
      {children ??
        (icon ? (
          <ConnectGlyphView icon={icon} size={Math.round(size * 0.62)} color="#FFFFFF" tint={0.28} />
        ) : null)}
    </View>
  );
}

type GroupProps = {
  /** Small heading above the group. */
  title?: string;
  /** Footnote under the group. */
  footer?: string;
  /** Where separators start; 58 lines them up after an icon tile, 16 without. */
  separatorInset?: number;
  /** Draw the soft shadow (on by default). */
  elevated?: boolean;
  style?: StyleProp<ViewStyle>;
  children?: React.ReactNode;
};

/**
 * Inset grouped list (iOS settings style): a lite-glass card, radius 26,
 * rows separated by hairlines that start after the icon tile.
 */
export function GlassListGroup({
  title,
  footer,
  separatorInset = GLASS_ROW_TEXT_INSET,
  elevated = true,
  style,
  children,
}: GroupProps) {
  const { isDarkMode } = useTheme();
  const palette = glassPalette(isDarkMode);
  const rows = React.Children.toArray(children).filter(Boolean);
  return (
    <View style={style}>
      {title ? (
        <Text accessibilityRole="header" style={[styles.groupTitle, { color: palette.muted }]}>
          {title}
        </Text>
      ) : null}
      <View
        style={[
          elevated
            ? glassLiteRaised(isDarkMode, GLASS_RADIUS.card)
            : glassLite(isDarkMode, GLASS_RADIUS.card),
          styles.group,
        ]}
      >
        {rows.map((row, i) => (
          <React.Fragment key={(row as any)?.key ?? i}>
            {i > 0 ? (
              <View
                style={[
                  styles.separator,
                  { marginLeft: separatorInset, backgroundColor: palette.hairline },
                ]}
              />
            ) : null}
            {row}
          </React.Fragment>
        ))}
      </View>
      {footer ? (
        <Text style={[styles.groupFooter, { color: palette.muted }]}>{footer}</Text>
      ) : null}
    </View>
  );
}

type RowProps = {
  title: string;
  subtitle?: string;
  /** A Connect icon name for the leading tile, or your own leading node. */
  icon?: string | React.ReactNode;
  /** Gradient for the icon tile. */
  tileColors?: readonly string[];
  /** Short trailing text (a current value). */
  value?: string;
  /** Any trailing control (a GlassSwitch, a badge…). */
  trailing?: React.ReactNode;
  /** Trailing chevron; on by default for rows that open something. */
  chevron?: boolean;
  destructive?: boolean;
  disabled?: boolean;
  onPress?: () => void;
  onLongPress?: () => void;
  accessibilityLabel?: string;
  accessibilityHint?: string;
  style?: StyleProp<ViewStyle>;
};

/** A row for GlassListGroup: min 52 tall, tile, title 17/600, subtitle 13. */
export function GlassListRow({
  title,
  subtitle,
  icon,
  tileColors,
  value,
  trailing,
  chevron,
  destructive = false,
  disabled = false,
  onPress,
  onLongPress,
  accessibilityLabel,
  accessibilityHint,
  style,
}: RowProps) {
  const { colors, isDarkMode } = useTheme();
  const palette = glassPalette(isDarkMode);
  const showChevron = chevron ?? (Boolean(onPress) && !trailing);
  const leading =
    typeof icon === 'string' ? (
      <GlassIconTile
        name={icon}
        colors={tileColors ?? (destructive ? ['#ff6b60', palette.destructive] : undefined)}
      />
    ) : (
      icon ?? null
    );

  const body = (pressed: boolean) => (
    <View
      style={[
        styles.row,
        pressed && { backgroundColor: palette.pressedWash },
        disabled && styles.disabled,
        style,
      ]}
    >
      {leading ? <View style={styles.leading}>{leading}</View> : null}
      <View style={styles.text}>
        <Text
          numberOfLines={2}
          style={[
            styles.title,
            { color: destructive ? palette.destructive : colors.text.primary },
          ]}
        >
          {title}
        </Text>
        {subtitle ? (
          <Text numberOfLines={2} style={[styles.subtitle, { color: palette.muted }]}>
            {subtitle}
          </Text>
        ) : null}
      </View>
      {value ? (
        <Text numberOfLines={1} style={[styles.value, { color: palette.muted }]}>
          {value}
        </Text>
      ) : null}
      {trailing}
      {showChevron ? (
        <ConnectGlyphView
          icon={CONNECT_ICONS['chevron-right']}
          size={17}
          color={palette.muted}
          style={styles.chevron}
        />
      ) : null}
    </View>
  );

  if (!onPress && !onLongPress) {
    return (
      <View accessible={!trailing} accessibilityLabel={accessibilityLabel}>
        {body(false)}
      </View>
    );
  }
  return (
    <Pressable
      onPress={onPress}
      onLongPress={onLongPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? (subtitle ? `${title}, ${subtitle}` : title)}
      accessibilityHint={accessibilityHint}
      accessibilityState={{ disabled }}
    >
      {({ pressed }) => body(pressed)}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  tile: { alignItems: 'center', justifyContent: 'center' },
  groupTitle: {
    fontSize: 13,
    fontWeight: '600',
    marginLeft: 18,
    marginBottom: 7,
    letterSpacing: 0.1,
  },
  groupFooter: { fontSize: 13, lineHeight: 18, marginHorizontal: 18, marginTop: 7 },
  group: { overflow: 'hidden' },
  separator: { height: StyleSheet.hairlineWidth, marginRight: 0 },
  row: {
    minHeight: GLASS_SIZE.row,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 9,
    gap: 10,
  },
  leading: { width: 30, alignItems: 'center', marginRight: 2 },
  text: { flex: 1, minWidth: 0 },
  title: { fontSize: 17, fontWeight: '600', letterSpacing: -0.3 },
  subtitle: { fontSize: 13, lineHeight: 17, marginTop: 1 },
  value: { fontSize: 15, maxWidth: '40%' },
  chevron: { marginLeft: 2, marginRight: -4 },
  disabled: { opacity: 0.45 },
});
