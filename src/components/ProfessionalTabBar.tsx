import React, { useRef } from 'react';
import {
  View,
  Text,
  Pressable,
  StyleSheet,
  Animated,
  Platform,
  type LayoutChangeEvent,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import MaterialIcon from 'react-native-vector-icons/MaterialIcons';
import { MovingGlyph } from './icons/ConnectIcon';
import { FA_NAMES } from './icons/connectIcons';
import { useHeaderVisibility } from '../contexts/HeaderVisibilityContext';
import { useTheme } from '../contexts/ThemeContext';
import GlassSurface from './glass/GlassSurface';
import { useGlassSpring } from './glass/motion';
import { useRealSafeAreaInsets } from './SystemBarsModal';
import { GLASS_SIZE, glassPalette, glassRimShadow } from '../theme/glass';
import { tabBarBottomOffset } from './tabBarLayout';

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

// iOS 26 floating tab bar (DESIGN.md §4): a glass capsule 64 tall, 12 from
// the sides, with a "lens" under the selected tab that slides with the
// glass spring. The same on every platform; iOS 26 draws real glass,
// Android and older iOS the solid glass fallback with its rim and sheen.
const CAPSULE_HEIGHT = GLASS_SIZE.tabBar;
const CAPSULE_PAD = 5;
// Room above the capsule that its shadow reaches.
const SHADOW_REACH = 24;
const ICON_SIZE = 24;
const PALETTE = {
  dark: {
    inactive: '#c3ccd0',
    active: '#12c8ea',
    labelShadow: 'rgba(0, 0, 0, 0.6)',
  },
  light: {
    inactive: '#3b4a50',
    active: '#057a97',
    labelShadow: 'rgba(255, 255, 255, 0.8)',
  },
};
const BADGE_BG = '#ff3b30';
const IS_IOS = Platform.OS === 'ios';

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
      size={ICON_SIZE + 2}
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
  const palette = isDarkMode ? PALETTE.dark : PALETTE.light;
  const glass = glassPalette(isDarkMode);
  const insets = useSafeAreaInsets();
  const { tabBarHidden } = useHeaderVisibility();
  // Off the screen, shadow included. On Android the shell ends above the
  // system navigation bar, so the bar has to clear that strip as well.
  const systemBar = Math.max(0, useRealSafeAreaInsets().bottom - insets.bottom);
  const hideBy = tabBarBottomOffset(insets.bottom) + CAPSULE_HEIGHT + SHADOW_REACH + systemBar;
  const slide = React.useMemo(
    () => tabBarHidden.interpolate({ inputRange: [0, 1], outputRange: [0, hideBy] }),
    [tabBarHidden, hideBy],
  );
  const [width, setWidth] = React.useState(0);
  const count = Math.max(tabs.length, 1);
  const tabWidth = width > 0 ? (width - CAPSULE_PAD * 2) / count : 0;
  // Routes past the visible tabs (e.g. the add-account screens) hide the lens.
  const selected = state.index < tabs.length ? state.index : -1;
  const lensX = useGlassSpring(Math.max(selected, 0) * tabWidth, {
    native: true,
    jump: width,
  });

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
        style={({ pressed }) => [styles.tabItem, pressed && styles.tabPressed]}
        onPress={() => handleTabPress(tab, index)}
        accessibilityRole="tab"
        accessibilityState={{ selected: isActive }}
        accessibilityLabel={
          badgeCount > 0 ? `${label}, ${badgeCount} new` : String(label)
        }
      >
        <View style={styles.iconWrap}>
          {tab.iconSet === 'material' ? (
            <MaterialIcon name={tab.icon} size={ICON_SIZE} color={color} />
          ) : (
            <ProTabIcon
              name={tab.icon}
              active={isActive}
              color={color}
            />
          )}
          {badgeCount > 0 && (
            <View style={[styles.badge, { borderColor: glass.barSolid }]}>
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
            isActive && styles.tabLabelActive,
            IS_IOS && {
              textShadowColor: palette.labelShadow,
              textShadowOffset: { width: 0, height: 0.5 },
              textShadowRadius: 2,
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

  const onLayout = (e: LayoutChangeEvent) => setWidth(e.nativeEvent.layout.width);
  const lensRim = glassRimShadow(isDarkMode);

  return (
    <Animated.View
      pointerEvents="box-none"
      style={[
        styles.wrap,
        { bottom: tabBarBottomOffset(insets.bottom), transform: [{ translateY: slide }] },
      ]}
    >
      <GlassSurface
        variant="bar"
        interactive
        rim
        shadow="high"
        tintColor={IS_IOS ? glass.barTint : undefined}
        fallbackColor={glass.barSolid}
        style={styles.capsule}
        onLayout={onLayout}
      >
        {tabWidth > 0 && selected >= 0 ? (
          <Animated.View
            pointerEvents="none"
            style={[
              styles.lens,
              {
                width: tabWidth,
                backgroundColor: glass.activeLens,
                borderColor: glass.hairline,
                transform: [{ translateX: lensX }],
              },
              lensRim ? ({ boxShadow: lensRim } as any) : null,
            ]}
          />
        ) : null}
        <View style={styles.tabsContainer}>
          {tabs.map((tab, index) => renderTab(tab, index))}
        </View>
      </GlassSurface>
    </Animated.View>
  );
};

const styles = StyleSheet.create({
  wrap: {
    position: 'absolute',
    left: GLASS_SIZE.tabBarSide,
    right: GLASS_SIZE.tabBarSide,
  },
  capsule: {
    height: CAPSULE_HEIGHT,
    borderRadius: CAPSULE_HEIGHT / 2,
  },
  lens: {
    position: 'absolute',
    left: CAPSULE_PAD,
    top: CAPSULE_PAD,
    height: CAPSULE_HEIGHT - CAPSULE_PAD * 2,
    borderRadius: (CAPSULE_HEIGHT - CAPSULE_PAD * 2) / 2,
    borderWidth: StyleSheet.hairlineWidth,
  },
  tabsContainer: {
    flexDirection: 'row',
    height: CAPSULE_HEIGHT,
    paddingHorizontal: CAPSULE_PAD,
  },
  tabItem: {
    flex: 1,
    minWidth: 0,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
  },
  tabPressed: { opacity: 0.7 },
  iconWrap: {
    width: 44,
    height: 28,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badge: {
    position: 'absolute',
    top: -5,
    right: 0,
    minWidth: 20,
    height: 20,
    borderRadius: 10,
    borderWidth: 2,
    paddingHorizontal: 4,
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
    fontSize: 10.5,
    fontWeight: '600',
    letterSpacing: 0.1,
    lineHeight: 13,
  },
  tabLabelActive: { fontWeight: '700' },
});

export default ProfessionalTabBar;
