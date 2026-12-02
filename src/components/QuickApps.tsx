import React, { useCallback, useState } from 'react';
import { Image, Linking, Pressable, StyleSheet, Text, View } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import api from '../lib/api';
import AppTileIcon from './AppTileIcon';

/**
 * Quick apps: links to other apps and sites that the admin adds in the admin
 * panel (Quick Apps page), served at /api/connect/quick-apps. Same list as the
 * "Quick apps" section on the web /menu page.
 */
export interface QuickApp {
  id: string;
  name: string;
  url: string;
  /** Font Awesome 5 icon name. */
  icon?: string;
  brand?: boolean;
  imageUrl?: string;
  color?: string;
  colors?: [string, string];
  /** "app": in-app browser; "browser": the phone's browser. */
  openIn?: 'app' | 'browser';
}

const CACHE_KEY = '@connect/quick-apps';

const isWebUrl = (value: unknown) => /^https?:\/\/\S+$/i.test(String(value || ''));

const cleanApps = (list: unknown): QuickApp[] =>
  (Array.isArray(list) ? list : []).filter(
    (app): app is QuickApp => Boolean(app && app.id && app.name && isWebUrl(app.url)),
  );

/** The admin's quick apps; cached so the section shows instantly offline. */
export const useQuickApps = (): QuickApp[] => {
  const [apps, setApps] = useState<QuickApp[]>([]);

  useFocusEffect(
    useCallback(() => {
      let active = true;
      AsyncStorage.getItem(CACHE_KEY)
        .then((stored) => {
          if (active && stored) setApps((current) => (current.length ? current : cleanApps(JSON.parse(stored))));
        })
        .catch(() => {});
      api
        .get('/connect/quick-apps')
        .then((res) => {
          const next = cleanApps(res?.data?.apps);
          if (active) setApps(next);
          AsyncStorage.setItem(CACHE_KEY, JSON.stringify(next)).catch(() => {});
        })
        .catch(() => {
          // Keep the cached list; the menu works without quick apps
        });
      return () => {
        active = false;
      };
    }, []),
  );

  return apps;
};

export const openQuickApp = (app: QuickApp, navigation: any) => {
  if (app.openIn === 'browser') {
    Linking.openURL(app.url).catch(() => {});
    return;
  }
  navigation.navigate('Menu', { screen: 'QuickAppWeb', params: { url: app.url, title: app.name } });
};

const QuickAppTile = ({
  app,
  textColor,
  onPress,
}: {
  app: QuickApp;
  textColor: string;
  onPress: () => void;
}) => {
  const [imageFailed, setImageFailed] = useState(false);
  const colors: [string, string] =
    Array.isArray(app.colors) && app.colors.length === 2
      ? app.colors
      : [app.color || '#6366F1', '#334155'];
  const showImage = Boolean(app.imageUrl) && !imageFailed;

  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={app.name}
      accessibilityHint={app.openIn === 'browser' ? 'Opens in your browser' : 'Opens inside Connect'}
      style={({ pressed }) => [styles.tile, { opacity: pressed ? 0.75 : 1 }]}
    >
      <AppTileIcon
        faIcon={app.icon || 'globe'}
        brand={app.brand}
        colors={colors}
        size={24}
        style={styles.icon}
      >
        {showImage ? (
          <Image
            source={{ uri: app.imageUrl }}
            style={styles.image}
            resizeMode="cover"
            onError={() => setImageFailed(true)}
          />
        ) : undefined}
      </AppTileIcon>
      <Text style={[styles.label, { color: textColor }]} numberOfLines={2}>
        {app.name}
      </Text>
    </Pressable>
  );
};

const QuickApps = ({
  apps,
  navigation,
  themeColors,
}: {
  apps: QuickApp[];
  navigation: any;
  themeColors: any;
}) => {
  if (apps.length === 0) return null;
  return (
    <View
      style={[
        styles.card,
        { backgroundColor: themeColors.surface.primary, borderColor: themeColors.border.primary },
      ]}
    >
      <Text style={[styles.title, { color: themeColors.text.primary }]}>Quick apps</Text>
      <View style={styles.grid}>
        {apps.map((app) => (
          <QuickAppTile
            key={app.id}
            app={app}
            textColor={themeColors.text.primary}
            onPress={() => openQuickApp(app, navigation)}
          />
        ))}
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  card: {
    borderWidth: 1,
    borderRadius: 16,
    paddingTop: 12,
    paddingBottom: 6,
    paddingHorizontal: 8,
    marginBottom: 14,
  },
  title: {
    fontSize: 16,
    fontWeight: '700',
    marginBottom: 10,
    paddingHorizontal: 4,
  },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
  },
  tile: {
    width: '25%',
    alignItems: 'center',
    paddingHorizontal: 2,
    marginBottom: 12,
  },
  icon: {
    width: 52,
    height: 52,
    borderRadius: 15,
    overflow: 'hidden',
    marginBottom: 6,
  },
  image: {
    width: '100%',
    height: '100%',
  },
  label: {
    fontSize: 12,
    fontWeight: '600',
    textAlign: 'center',
    lineHeight: 15,
  },
});

export default QuickApps;
