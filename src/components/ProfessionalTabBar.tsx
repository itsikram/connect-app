import React, { useEffect, useRef } from 'react';
import {
  View,
  Text,
  Pressable,
  StyleSheet,
  Animated,
  Platform,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import MaterialIcon from 'react-native-vector-icons/MaterialIcons';
import { MovingGlyph } from './icons/ConnectIcon';
import { FA_NAMES } from './icons/connectIcons';
import { useTheme } from '../contexts/ThemeContext';
import GlassSurface from './glass/GlassSurface';
import { GLASS, glassShadow } from '../theme/glass';

interface TabItem {
  name: string;
  icon: string;
  label: string;
  component: any;
  badge?: number;
  haptic?: boolean;
  color?: string;
  iconSet?: 'material' | 'fapro';
}

interface ProfessionalTabBarProps {
  state: any;
  descriptors: any;
  navigation: any;
  tabs: TabItem[];
}

// Mirrors web/src/partials/MobileBottomNav/MobileBottomNav.css so the app
// and the mobile web bar look identical.
const BAR_HEIGHT = 60;
const ICON_SIZE = 19; // font-size: 19px -> glyph em box height
const PALETTE = {
  dark: {
    background: 'rgba(16, 21, 23, 0.92)',
    border: 'rgba(255, 255, 255, 0.08)',
    inactive: '#9aa0a6',
    active: '#12c8ea',
    ring: '#101517',
  },
  light: {
    background: 'rgba(255, 255, 255, 0.94)',
    border: 'rgba(0, 0, 0, 0.08)',
    inactive: '#5c6d74',
    active: '#0790b0',
    ring: '#FFFFFF',
  },
};
const ACTIVE_PILL = 'rgba(18, 200, 234, 0.14)';
const BADGE_BG = '#ff4444';
// iOS gets a floating Liquid Glass capsule (iOS 26 tab bar style); Android
// gets the same capsule shape on an opaque themed fill (no blur).
const IS_IOS = Platform.OS === 'ios';
const IOS_CAPSULE_HEIGHT = 64;
// Android capsule: 6 + 56 = 62, under the 64pt TAB_BAR_HEIGHT screens pad for.
const ANDROID_CAPSULE_HEIGHT = 56;
const ANDROID_CAPSULE_BOTTOM = 6;
// The glass capsule floats over feed photos, so it gets a stronger tint and
// higher-contrast items than the opaque Android bar to stay legible.
const IOS_GLASS = {
  dark: {
    tint: 'rgba(12, 17, 19, 0.62)',
    inactive: '#e1eaee',
    active: '#58d8f0',
    labelShadow: 'rgba(0, 0, 0, 0.75)',
  },
  light: {
    tint: 'rgba(255, 255, 255, 0.66)',
    inactive: '#253338',
    active: '#057a97',
    labelShadow: 'rgba(255, 255, 255, 0.85)',
  },
};

// The chosen tab's icon moves once, in its own way (the house hops, the menu wiggles).
const ProTabIcon = ({ name, active, color }: { name: string; active: boolean; color: string }) => {
  const turns = useRef(0);
  const wasActive = useRef(active);
  if (active && !wasActive.current) turns.current += 1;
  wasActive.current = active;
  return (
    <MovingGlyph
      drawing={FA_NAMES[name]}
      trigger={turns.current}
      size={ICON_SIZE + 5}
      color={color}
      tint={active ? 0.45 : undefined}
    />
  );
};

const ProfessionalTabBar: React.FC<ProfessionalTabBarProps> = ({
  state,
  descriptors,
  navigation,
  tabs,
}) => {
  const { isDarkMode } = useTheme();
  const basePalette = isDarkMode ? PALETTE.dark : PALETTE.light;
  const iosGlass = isDarkMode ? IOS_GLASS.dark : IOS_GLASS.light;
  const palette = IS_IOS
    ? {
        ...basePalette,
        inactive: iosGlass.inactive,
        active: iosGlass.active,
      }
    : basePalette;
  const activeLens = IS_IOS
    ? (isDarkMode ? GLASS.dark : GLASS.light).activeLens
    : ACTIVE_PILL;
  const insets = useSafeAreaInsets();
  const activeAnims = useRef(tabs.map(() => new Animated.Value(0))).current;

  useEffect(() => {
    tabs.forEach((_, index) => {
      Animated.timing(activeAnims[index], {
        toValue: state.index === index ? 1 : 0,
        duration: 150,
        useNativeDriver: true,
      }).start();
    });
  }, [state.index, tabs, activeAnims]);

  const handleTabPress = (tab: TabItem, index: number) => {
    const event = navigation.emit({
      type: 'tabPress',
      target: state.routes[index].key,
      canPreventDefault: true,
    });

    if (event.defaultPrevented) return;

    const mainScreens: { [key: string]: string } = {
      Home: 'HomeMain',
      Connects: 'ConnectsMain',
      Videos: 'VideosMain',
      Message: 'MessageList',
      Menu: 'MenuHome',
    };

    const mainScreen = mainScreens[tab.name];
    if (mainScreen) {
      navigation.navigate(tab.name, { screen: mainScreen });
    } else if (state.index !== index) {
      navigation.navigate(state.routes[index].name);
    }
  };

  const renderTab = (tab: TabItem, index: number) => {
    const isActive = state.index === index;
    const { options } = descriptors[state.routes[index].key] || {};
    const label =
      options?.tabBarLabel !== undefined
        ? options.tabBarLabel
        : options?.title !== undefined
        ? options.title
        : tab.label;

    const color = isActive ? palette.active : palette.inactive;
    const badgeCount = Number(tab.badge) || 0;

    return (
      <Pressable
        key={tab.name}
        style={styles.tabItem}
        onPress={() => handleTabPress(tab, index)}
        accessibilityRole="tab"
        accessibilityState={{ selected: isActive }}
        accessibilityLabel={
          badgeCount > 0 ? `${label}, ${badgeCount} new` : String(label)
        }
      >
        <View style={styles.iconWrap}>
          <Animated.View
            pointerEvents="none"
            style={[
              styles.activePill,
              { backgroundColor: activeLens, opacity: activeAnims[index] },
            ]}
          />
          {tab.iconSet === 'material' ? (
            <MaterialIcon name={tab.icon} size={ICON_SIZE + 5} color={color} />
          ) : (
            <ProTabIcon
              name={tab.icon}
              active={isActive}
              color={color}
            />
          )}
          {badgeCount > 0 && (
            <View style={[styles.badge, { borderColor: palette.ring }]}>
              <Text style={styles.badgeText}>
                {badgeCount > 99 ? '99+' : badgeCount}
              </Text>
            </View>
          )}
        </View>
        <Text
          numberOfLines={1}
          style={[
            styles.tabLabel,
            { color },
            IS_IOS && {
              fontWeight: '700',
              textShadowColor: iosGlass.labelShadow,
              textShadowOffset: { width: 0, height: 0.5 },
              textShadowRadius: 3,
            },
          ]}
        >
          {label}
        </Text>
      </Pressable>
    );
  };

  if (
    descriptors[state.routes[state.index].key]?.options?.tabBarStyle
      ?.display === 'none'
  ) {
    return null;
  }

  if (IS_IOS) {
    return (
      <View
        pointerEvents="box-none"
        style={[
          styles.iosWrap,
          // Sit just above the home indicator; devices without one get a
          // small gap. The capsule's top stays below TAB_BAR_HEIGHT, so
          // screens padded for the old bar keep their content clear of it.
          { bottom: Math.max(insets.bottom - 8, 10) },
        ]}
      >
        <GlassSurface
          variant="bar"
          interactive
          bordered
          tintColor={iosGlass.tint}
          fallbackColor={(isDarkMode ? GLASS.dark : GLASS.light).fallback.bar}
          style={styles.iosCapsule}
        >
          <View style={[styles.tabsContainer, styles.iosTabs]}>
            {tabs.map((tab, index) => renderTab(tab, index))}
          </View>
        </GlassSurface>
      </View>
    );
  }

  // Android: the same floating capsule shape as iOS, drawn with the solid
  // themed fallback (no blur). The app shell already reserves the
  // navigation bar (insets.bottom is 0 here). The capsule's top stays below
  // TAB_BAR_HEIGHT, so screens padded for the old bar stay clear of it.
  return (
    <View
      pointerEvents="box-none"
      style={[styles.androidWrap, { bottom: ANDROID_CAPSULE_BOTTOM + insets.bottom }]}
    >
      <GlassSurface
        variant="bar"
        bordered
        highlight
        // Opaque: elevation shadows show through translucent fills.
        fallbackColor={isDarkMode ? '#131a1c' : '#FFFFFF'}
        style={[styles.androidCapsule, glassShadow(isDarkMode, 'high')]}
      >
        <View style={[styles.tabsContainer, styles.androidTabs]}>
          {tabs.map((tab, index) => renderTab(tab, index))}
        </View>
      </GlassSurface>
    </View>
  );
};

const styles = StyleSheet.create({
  iosWrap: {
    position: 'absolute',
    left: 14,
    right: 14,
  },
  iosCapsule: {
    height: IOS_CAPSULE_HEIGHT,
    borderRadius: IOS_CAPSULE_HEIGHT / 2,
  },
  iosTabs: {
    height: IOS_CAPSULE_HEIGHT,
    paddingHorizontal: 6,
  },
  androidWrap: {
    position: 'absolute',
    left: 12,
    right: 12,
  },
  androidCapsule: {
    height: ANDROID_CAPSULE_HEIGHT,
    borderRadius: ANDROID_CAPSULE_HEIGHT / 2,
  },
  androidTabs: {
    height: ANDROID_CAPSULE_HEIGHT,
    paddingHorizontal: 6,
  },
  tabsContainer: {
    flexDirection: 'row',
    height: BAR_HEIGHT,
    paddingHorizontal: 4,
  },
  tabItem: {
    flex: 1,
    minWidth: 0,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 3,
  },
  iconWrap: {
    width: 44,
    height: 28,
    alignItems: 'center',
    justifyContent: 'center',
  },
  activePill: {
    ...StyleSheet.absoluteFill,
    borderRadius: 14,
  },
  badge: {
    // 18px badge + 2px ring (web draws the ring with box-shadow).
    position: 'absolute',
    top: -6,
    right: 0,
    minWidth: 22,
    height: 22,
    borderRadius: 11,
    borderWidth: 2,
    paddingHorizontal: 5,
    backgroundColor: BADGE_BG,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badgeText: {
    color: '#FFFFFF',
    fontSize: 10,
    fontWeight: '700',
    lineHeight: 12,
    textAlign: 'center',
  },
  tabLabel: {
    maxWidth: '100%',
    fontSize: 11,
    fontWeight: '600',
    letterSpacing: 0.11,
    lineHeight: 12,
  },
});

export default ProfessionalTabBar;
