import { useCallback, useState } from 'react';
import { Linking } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import api from '../lib/api';
import type { MenuTileItem } from '../components/MenuTile';
import { PLAY_STORE } from '../config/store';
import { BRAND_TILES } from '../data/menuAppStyle';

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

// Google Play does not allow other people's sites inside our own window.
const opensInBrowser = (app: QuickApp) => PLAY_STORE || app.openIn === 'browser';

export const openQuickApp = (app: QuickApp, navigation: any) => {
  if (opensInBrowser(app)) {
    Linking.openURL(app.url).catch(() => {});
    return;
  }
  navigation.navigate('Menu', { screen: 'QuickAppWeb', params: { url: app.url, title: app.name } });
};

/** A quick app as a Menu tile. */
export const quickAppTile = (app: QuickApp, navigation: any): MenuTileItem => ({
  id: `quick:${app.id}`,
  label: app.name,
  faIcon: app.icon || 'globe',
  brand: app.brand,
  colors:
    Array.isArray(app.colors) && app.colors.length === 2
      ? app.colors
      : app.color ? [app.color, '#334155'] : BRAND_TILES.deep,
  imageUrl: app.imageUrl,
  accessibilityHint: opensInBrowser(app) ? 'Opens in your browser' : 'Opens inside Connect',
  onPress: () => openQuickApp(app, navigation),
});
