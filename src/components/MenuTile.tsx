import React, { useState } from 'react';
import { Image, Pressable, StyleSheet, Text, View } from 'react-native';
import AppTileIcon from './AppTileIcon';
import type { SortableDragHandlers } from './SortableGrid';
import { useTheme } from '../contexts/ThemeContext';
import { glassFill, glassHairline } from '../theme/glass';

/**
 * One tile of the Menu screen, matching the web /menu tile
 * (web/src/pages/Menu.css `.menu-tile`): a rounded gradient icon with a short
 * bold label under it. `compact` drops the card and is used for the Recent row.
 */
export interface MenuTileItem {
  id: string;
  label: string;
  faIcon: string;
  brand?: boolean;
  colors: [string, string];
  /** Picture shown instead of the glyph (admin Quick apps). */
  imageUrl?: string;
  badge?: number;
  searchWords?: string;
  accessibilityHint?: string;
  onPress: () => void;
}

export const formatBadgeCount = (count: number) => (count > 99 ? '99+' : String(count));

interface MenuTileProps {
  item: MenuTileItem;
  compact?: boolean;
  dragHandlers?: SortableDragHandlers;
}

const MenuTile: React.FC<MenuTileProps> = ({ item, compact = false, dragHandlers }) => {
  const { colors: themeColors } = useTheme();
  const [imageFailed, setImageFailed] = useState(false);
  const badge = item.badge ?? 0;

  return (
    <Pressable
      onPress={item.onPress}
      {...dragHandlers}
      accessibilityRole="button"
      accessibilityLabel={badge > 0 ? `${item.label}, ${badge} new` : item.label}
      accessibilityHint={
        item.accessibilityHint ?? (dragHandlers ? 'Long press and drag to reorder' : undefined)
      }
      style={({ pressed }) => [
        compact
          ? styles.compactTile
          : [
              styles.tile,
              {
                backgroundColor: glassFill(themeColors.surface.primary),
                borderColor: glassHairline(themeColors),
              },
            ],
        { transform: [{ scale: pressed ? 0.95 : 1 }], opacity: pressed ? 0.85 : 1 },
      ]}
    >
      <View>
        <AppTileIcon
          faIcon={item.faIcon}
          brand={item.brand}
          colors={item.colors}
          size={compact ? 24 : 27}
          style={compact ? styles.compactIcon : styles.icon}
        >
          {item.imageUrl && !imageFailed ? (
            <Image
              source={{ uri: item.imageUrl }}
              style={styles.image}
              resizeMode="cover"
              onError={() => setImageFailed(true)}
            />
          ) : undefined}
        </AppTileIcon>
        {badge > 0 && (
          <View style={[styles.badge, { borderColor: themeColors.surface.primary }]}>
            <Text style={styles.badgeText} maxFontSizeMultiplier={1.1}>
              {formatBadgeCount(badge)}
            </Text>
          </View>
        )}
      </View>
      <Text
        style={[
          compact ? styles.compactLabel : styles.label,
          { color: compact ? themeColors.text.secondary : themeColors.text.primary },
        ]}
        numberOfLines={compact ? 1 : 2}
        maxFontSizeMultiplier={1.3}
      >
        {item.label}
      </Text>
    </Pressable>
  );
};

const styles = StyleSheet.create({
  // flexGrow: cells in a row stretch to the tallest one, so a two-line label
  // doesn't leave its neighbours shorter.
  tile: {
    flexGrow: 1,
    minHeight: 112,
    alignItems: 'center',
    gap: 8,
    paddingTop: 14,
    paddingHorizontal: 4,
    paddingBottom: 10,
    borderRadius: 20,
    borderWidth: 1,
  },
  icon: {
    width: 56,
    height: 56,
    borderRadius: 17,
    overflow: 'hidden',
  },
  label: {
    fontSize: 13.5,
    fontWeight: '700',
    lineHeight: 17,
    textAlign: 'center',
  },
  compactTile: {
    alignItems: 'center',
    gap: 6,
    paddingVertical: 2,
  },
  compactIcon: {
    width: 50,
    height: 50,
    borderRadius: 15,
    overflow: 'hidden',
  },
  compactLabel: {
    fontSize: 12,
    fontWeight: '600',
    lineHeight: 16,
    textAlign: 'center',
  },
  image: {
    width: '100%',
    height: '100%',
  },
  badge: {
    position: 'absolute',
    top: -7,
    right: -9,
    minWidth: 24,
    height: 24,
    paddingHorizontal: 5,
    borderRadius: 12,
    borderWidth: 2,
    backgroundColor: '#FF3B30',
    alignItems: 'center',
    justifyContent: 'center',
  },
  badgeText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '800',
  },
});

export default MenuTile;
