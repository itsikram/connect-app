import React from 'react';
import { View, Text, StyleSheet, Pressable, Image } from 'react-native';
import AppTileIcon from './AppTileIcon';
import { useTheme } from '../contexts/ThemeContext';
import { AppItem } from '../data/appData';
import SortableGrid from './SortableGrid';
import { glassFill, glassHairline } from '../theme/glass';

interface AppGridProps {
  apps?: AppItem[];
  title?: string;
  columns?: number;
  emptyLabel?: string;
  onReorder?: (fromIndex: number, toIndex: number) => void;
  /** Fires true while an item is being dragged, e.g. to lock a parent ScrollView. */
  onDragActiveChange?: (active: boolean) => void;
  /** 'icon' renders a launcher-style icon grid; 'card' renders two-column shortcut cards. */
  variant?: 'icon' | 'card';
}

const AppGrid: React.FC<AppGridProps> = ({
  apps = [],
  title,
  columns = 4,
  emptyLabel = 'No apps found',
  onReorder,
  onDragActiveChange,
  variant = 'icon',
}) => {
  const { colors: themeColors } = useTheme();
  const isCard = variant === 'card';
  const gridColumns = isCard ? 2 : columns;
  const columnWidth = `${100 / gridColumns}%` as `${number}%`;

  if (apps.length === 0) {
    if (!title && !emptyLabel) return null;
    return (
      <View style={styles.container}>
        {title ? (
          <Text style={[styles.title, { color: themeColors.text.primary }]}>
            {title}
          </Text>
        ) : null}
        <Text style={[styles.empty, { color: themeColors.text.tertiary }]}>
          {emptyLabel}
        </Text>
      </View>
    );
  }

  return (
    <View style={styles.container}>
      {title ? (
        <Text style={[styles.title, { color: themeColors.text.primary }]}>
          {title}
        </Text>
      ) : null}
      <SortableGrid
        items={apps}
        keyExtractor={app => app.id}
        onReorder={onReorder}
        onDragActiveChange={onDragActiveChange}
        style={[styles.grid, isCard && styles.cardGrid]}
        itemStyle={
          isCard ? styles.cardWrapper : [styles.appItem, { width: columnWidth }]
        }
        renderItem={(app, { dragHandlers }) =>
          isCard ? (
            <Pressable
              onPress={app.onPress}
              {...dragHandlers}
              accessibilityRole="button"
              accessibilityLabel={app.name}
              accessibilityHint={
                onReorder ? 'Long press and drag to reorder' : undefined
              }
              disabled={!app.onPress}
              style={({ pressed }) => [
                styles.card,
                {
                  backgroundColor: glassFill(themeColors.surface.primary),
                  borderColor: glassHairline(themeColors),
                  opacity: pressed ? 0.88 : 1,
                },
              ]}
            >
              <AppTileIcon
                icon={app.icon}
                faIcon={app.faIcon}
                brand={app.brand}
                colors={app.colors}
                color={app.color || themeColors.primary}
                size={20}
                style={styles.cardIcon}
              >
                {app.logo ? (
                  <Image
                    source={{ uri: app.logo }}
                    style={styles.cardLogo}
                    resizeMode="contain"
                  />
                ) : undefined}
              </AppTileIcon>
              <Text
                style={[styles.cardLabel, { color: themeColors.text.primary }]}
                numberOfLines={1}
              >
                {app.name}
              </Text>
              {app.hint ? (
                <Text
                  style={[
                    styles.cardHint,
                    { color: themeColors.text.tertiary },
                  ]}
                  numberOfLines={1}
                >
                  {app.hint}
                </Text>
              ) : null}
            </Pressable>
          ) : (
            <Pressable
              style={({ pressed }) => [
                styles.appTouchable,
                { opacity: pressed ? 0.7 : 1 },
              ]}
              onPress={app.onPress}
              {...dragHandlers}
              accessibilityRole="button"
              accessibilityLabel={app.name}
              accessibilityHint={
                onReorder ? 'Long press and drag to reorder' : undefined
              }
              disabled={!app.onPress}
            >
              <AppTileIcon
                icon={app.icon}
                faIcon={app.faIcon}
                brand={app.brand}
                colors={app.colors}
                color={app.color || themeColors.primary}
                size={24}
                style={[
                  styles.iconContainer,
                  { shadowColor: app.colors?.[0] || app.color || themeColors.primary },
                ]}
              >
                {app.logo ? (
                  <Image
                    source={{ uri: app.logo }}
                    style={styles.appLogo}
                    resizeMode="contain"
                  />
                ) : undefined}
              </AppTileIcon>
              <Text
                style={[styles.appName, { color: themeColors.text.primary }]}
                numberOfLines={2}
              >
                {app.name}
              </Text>
            </Pressable>
          )
        }
      />
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    marginBottom: 8,
  },
  title: {
    fontSize: 16,
    fontWeight: '700',
    marginBottom: 12,
    letterSpacing: -0.2,
  },
  empty: {
    fontSize: 13,
    paddingVertical: 8,
  },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
  },
  appItem: {
    alignItems: 'center',
    paddingVertical: 6,
    paddingHorizontal: 4,
    marginBottom: 10,
    justifyContent: 'flex-start',
  },
  appTouchable: {
    width: '100%',
    alignItems: 'center',
  },
  iconContainer: {
    width: 52,
    height: 52,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 6,
    elevation: 3,
    shadowOpacity: 0.22,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 3 },
  },
  appLogo: {
    width: 30,
    height: 30,
    borderRadius: 8,
  },
  appName: {
    fontSize: 11,
    fontWeight: '600',
    textAlign: 'center',
    lineHeight: 14,
    letterSpacing: 0.1,
    maxWidth: '100%',
  },
  cardGrid: {
    gap: 10,
  },
  cardWrapper: {
    width: '48%',
    flexGrow: 1,
    flexBasis: '47%',
  },
  card: {
    width: '100%',
    borderWidth: 1,
    borderRadius: 14,
    padding: 12,
  },
  cardIcon: {
    width: 36,
    height: 36,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 8,
  },
  cardLogo: {
    width: 22,
    height: 22,
    borderRadius: 6,
  },
  cardLabel: {
    fontSize: 15,
    fontWeight: '700',
  },
  cardHint: {
    marginTop: 2,
    fontSize: 12,
  },
});

export default AppGrid;
