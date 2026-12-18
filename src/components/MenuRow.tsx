import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { FontAwesome5 } from '@expo/vector-icons';
import { useTheme } from '../contexts/ThemeContext';
import { glassFill, glassHairline, withAlpha } from '../theme/glass';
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
  const { colors: themeColors } = useTheme();
  const tint = item.danger ? themeColors.status.error : themeColors.primary;
  return (
    <Pressable
      onPress={item.onPress}
      accessibilityRole="button"
      accessibilityLabel={item.badge ? `${item.label}, ${item.badge} new` : item.label}
      accessibilityHint={item.hint}
      style={({ pressed }) => [
        styles.row,
        pressed && { backgroundColor: withAlpha(themeColors.text.primary, 0.06) },
      ]}
    >
      <View style={[styles.icon, { backgroundColor: withAlpha(tint, 0.14) }]}>
        <FontAwesome5 name={item.faIcon} size={17} color={tint} solid />
      </View>
      <View
        style={[
          styles.body,
          divider && {
            borderBottomWidth: StyleSheet.hairlineWidth,
            borderBottomColor: glassHairline(themeColors),
          },
        ]}
      >
        <View style={styles.copy}>
          <Text style={[styles.label, { color: item.danger ? tint : themeColors.text.primary }]}>
            {item.label}
          </Text>
          {item.hint ? (
            <Text style={[styles.hint, { color: themeColors.text.secondary }]} numberOfLines={1}>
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
  const { colors: themeColors } = useTheme();
  return (
    <View
      style={[
        styles.group,
        {
          backgroundColor: glassFill(themeColors.surface.primary),
          borderColor: glassHairline(themeColors),
        },
      ]}
    >
      {items.map((item, index) => (
        <MenuRow key={item.id} item={item} divider={index < items.length - 1} />
      ))}
    </View>
  );
};

const styles = StyleSheet.create({
  group: {
    borderWidth: 1,
    borderRadius: 20,
    overflow: 'hidden',
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingLeft: 12,
  },
  icon: {
    width: 40,
    height: 40,
    borderRadius: 13,
    alignItems: 'center',
    justifyContent: 'center',
  },
  body: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    minHeight: 62,
    paddingVertical: 8,
    paddingRight: 16,
  },
  copy: {
    flex: 1,
    minWidth: 0,
  },
  label: {
    fontSize: 16,
    fontWeight: '700',
  },
  hint: {
    marginTop: 1,
    fontSize: 13,
  },
});

export default MenuRowGroup;
