import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { FontAwesome5 } from '@expo/vector-icons';
import { useTheme } from '../contexts/ThemeContext';
import {
  GLASS_RADIUS,
  GLASS_TILE_GRADIENT,
  glassGradient,
  glassLiteRaised,
  glassPalette,
} from '../theme/glass';
import CountBadge from './accounts/CountBadge';

/**
 * Full-width rows at the end of the Menu, for things you open now and then
 * (permissions, about, log out). Rows in one MenuRowGroup share a card.
 */
export interface MenuRowItem {
  id: string;
  label: string;
  hint?: string;
  faIcon: string;
  danger?: boolean;
  /** Something new behind this row. */
  badge?: number;
  onPress: () => void;
}

const MenuRow: React.FC<{ item: MenuRowItem; divider: boolean }> = ({ item, divider }) => {
  const { colors: themeColors, isDarkMode } = useTheme();
  const glass = glassPalette(isDarkMode);
  const tint = item.danger ? glass.destructive : themeColors.primary;
  // iOS settings icon tile: brand gradient (red for danger) with a white glyph.
  const tile = item.danger ? ['#ff6b60', glass.destructive] : GLASS_TILE_GRADIENT;
  return (
    <Pressable
      onPress={item.onPress}
      accessibilityRole="button"
      accessibilityLabel={item.badge ? `${item.label}, ${item.badge} new` : item.label}
      accessibilityHint={item.hint}
      style={({ pressed }) => [
        styles.row,
        pressed && { backgroundColor: glass.pressedWash },
      ]}
    >
      <View
        style={[
          styles.icon,
          { backgroundColor: tile[1] },
          { backgroundImage: glassGradient(tile, '160deg') } as any,
        ]}
      >
        <FontAwesome5 name={item.faIcon} size={15} color="#FFFFFF" solid />
      </View>
      <View
        style={[
          styles.body,
          divider && {
            borderBottomWidth: StyleSheet.hairlineWidth,
            borderBottomColor: glass.hairline,
          },
        ]}
      >
        <View style={styles.copy}>
          <Text style={[styles.label, { color: item.danger ? tint : themeColors.text.primary }]}>
            {item.label}
          </Text>
          {item.hint ? (
            <Text style={[styles.hint, { color: glass.muted }]} numberOfLines={1}>
              {item.hint}
            </Text>
          ) : null}
        </View>
        {item.badge ? <CountBadge count={item.badge} /> : null}
        {!item.danger && (
          <FontAwesome5 name="chevron-right" size={13} color={themeColors.text.tertiary} solid />
        )}
      </View>
    </Pressable>
  );
};

export const MenuRowGroup: React.FC<{ items: MenuRowItem[] }> = ({ items }) => {
  const { isDarkMode } = useTheme();
  return (
    <View style={[glassLiteRaised(isDarkMode, GLASS_RADIUS.card), styles.group]}>
      {items.map((item, index) => (
        <MenuRow key={item.id} item={item} divider={index < items.length - 1} />
      ))}
    </View>
  );
};

const styles = StyleSheet.create({
  group: {
    overflow: 'hidden',
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingLeft: 16,
  },
  icon: {
    width: 30,
    height: 30,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  body: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    minHeight: 54,
    paddingVertical: 8,
    paddingRight: 16,
  },
  copy: {
    flex: 1,
    minWidth: 0,
  },
  label: {
    fontSize: 17,
    fontWeight: '600',
    letterSpacing: -0.3,
  },
  hint: {
    marginTop: 1,
    fontSize: 13,
  },
});

export default MenuRowGroup;
