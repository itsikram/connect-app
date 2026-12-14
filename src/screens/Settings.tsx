import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  Suspense,
  useTransition,
} from 'react';
import {
  View,
  Text,
  StyleSheet,
  SafeAreaView,
  StatusBar,
  ScrollView,
  TouchableOpacity,
  ActivityIndicator,
  Platform,
  type ScrollViewInstance,
} from 'react-native';
import { useRoute } from '@react-navigation/native';
import { useTheme } from '../contexts/ThemeContext';
import Icon from 'react-native-vector-icons/MaterialIcons';
import KeyboardSafeView from '../components/KeyboardSafeView';
import ScreenHeader from '../components/ScreenHeader';
import { SettingsScrollContext } from '../components/settings/settingsUi';
import { BelowGlassHeader, useGlassHeaderInset } from '../components/glass';
import { glassFill, glassHairline } from '../theme/glass';

const ProfileSettings = React.lazy(
  () => import('../components/settings/ProfileSettings'),
);
const PrivacySettings = React.lazy(
  () => import('../components/settings/PrivacySettings'),
);
const NotificationSettings = React.lazy(
  () => import('../components/settings/NotificationSettings'),
);
const AccountSettings = React.lazy(
  () => import('../components/settings/AccountSettings'),
);
const PreferenceSettings = React.lazy(
  () => import('../components/settings/PreferenceSettings'),
);
const MessageSettings = React.lazy(
  () => import('../components/settings/MessageSettings'),
);
const SoundSettings = React.lazy(
  () => import('../components/settings/SoundSettings'),
);
const StorageSettings = React.lazy(
  () => import('../components/settings/StorageSettings'),
);
const CacheSettings = React.lazy(
  () => import('../components/settings/CacheSettings'),
);
const PermissionsSettings = React.lazy(
  () => import('../components/settings/PermissionsSettings'),
);

const TAB_COMPONENTS: Record<
  string,
  React.LazyExoticComponent<React.ComponentType<any>>
> = {
  profile: ProfileSettings,
  privacy: PrivacySettings,
  notification: NotificationSettings,
  account: AccountSettings,
  preference: PreferenceSettings,
  message: MessageSettings,
  sound: SoundSettings,
  storage: StorageSettings,
  cache: CacheSettings,
  permissions: PermissionsSettings,
};

const SETTINGS_NAV = [
  { id: 'profile', title: 'Profile', icon: 'person' },
  { id: 'privacy', title: 'Privacy', icon: 'security' },
  { id: 'notification', title: 'Notifications', icon: 'notifications' },
  { id: 'permissions', title: 'Permissions', icon: 'verified-user' },
  { id: 'account', title: 'Account', icon: 'account-box' },
  { id: 'preference', title: 'Preferences', icon: 'tune' },
  { id: 'message', title: 'Messaging', icon: 'chat' },
  { id: 'sound', title: 'Sounds', icon: 'volume-up' },
  { id: 'storage', title: 'Storage', icon: 'cloud' },
  { id: 'cache', title: 'Cache', icon: 'storage' },
];

const Settings = () => {
  const { colors: themeColors, isDarkMode } = useTheme();
  const headerInset = useGlassHeaderInset();
  // navigate('Settings', { tab: 'permissions' }) opens a section directly.
  const route = useRoute<any>();
  const requestedTab = route?.params?.tab;
  const [activeTab, setActiveTab] = useState(
    requestedTab && TAB_COMPONENTS[requestedTab] ? requestedTab : 'profile',
  );
  useEffect(() => {
    if (requestedTab && TAB_COMPONENTS[requestedTab])
      setActiveTab(requestedTab);
  }, [requestedTab]);
  const [isPending, startTransition] = useTransition();
  const pageScrollRef = useRef<ScrollViewInstance>(null);
  const navScrollRef = useRef<ScrollViewInstance>(null);
  const navViewportWidth = useRef(0);
  const tabLayouts = useRef<Record<string, { x: number; width: number }>>({});

  // Keep the selected tab visible in the one-line strip (also covers
  // navigate('Settings', { tab }) deep links to tabs past the screen edge).
  const scrollTabIntoView = useCallback((tabId: string, animated = true) => {
    const layout = tabLayouts.current[tabId];
    if (!layout || !navScrollRef.current) return;
    const viewport = navViewportWidth.current;
    const x = Math.max(0, layout.x - (viewport - layout.width) / 2);
    navScrollRef.current.scrollTo({ x, animated });
  }, []);

  useEffect(() => {
    scrollTabIntoView(activeTab);
  }, [activeTab, scrollTabIntoView]);

  const activeLabel = useMemo(
    () => SETTINGS_NAV.find(tab => tab.id === activeTab)?.title || 'Settings',
    [activeTab],
  );

  const handleTabPress = useCallback(
    (tabId: string) => {
      if (tabId === activeTab) return;
      startTransition(() => setActiveTab(tabId));
    },
    [activeTab, startTransition],
  );

  const ActiveComponent = TAB_COMPONENTS[activeTab] || ProfileSettings;

  return (
    <BelowGlassHeader style={{ backgroundColor: themeColors.background.primary }}>
    <SafeAreaView
      style={[
        styles.container,
        { backgroundColor: themeColors.background.primary },
      ]}
    >
      <KeyboardSafeView nested extraOffset={Platform.OS === 'ios' ? 57 : 45}>
        <StatusBar barStyle={isDarkMode ? 'light-content' : 'dark-content'} />

        <View style={styles.shell}>
          {/* The app header has its own back button and title. */}
          {headerInset === 0 ? (
            <ScreenHeader title="Settings" style={styles.header} />
          ) : null}
          <View
            style={[
              styles.navPanel,
              {
                backgroundColor: glassFill(themeColors.surface.primary),
                borderColor: glassHairline(themeColors),
              },
            ]}
          >
            <ScrollView
              ref={navScrollRef}
              horizontal
              onLayout={e => {
                navViewportWidth.current = e.nativeEvent.layout.width;
              }}
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.navScrollContent}
              accessibilityRole="tablist"
            >
              {SETTINGS_NAV.map(tab => {
                const isActive = activeTab === tab.id;
                return (
                  <TouchableOpacity
                    key={tab.id}
                    onLayout={e => {
                      const { x, width } = e.nativeEvent.layout;
                      tabLayouts.current[tab.id] = { x, width };
                      if (tab.id === activeTab)
                        scrollTabIntoView(tab.id, false);
                    }}
                    style={[
                      styles.navItem,
                      isActive && {
                        backgroundColor: themeColors.primary + '1F',
                      },
                      isPending && isActive && { opacity: 0.6 },
                    ]}
                    onPress={() => handleTabPress(tab.id)}
                    activeOpacity={0.75}
                    accessibilityRole="tab"
                    accessibilityState={{ selected: isActive }}
                    accessibilityLabel={tab.title}
                  >
                    <Icon
                      name={tab.icon}
                      size={22}
                      color={
                        isActive
                          ? themeColors.primary
                          : themeColors.text.secondary
                      }
                    />
                    <Text
                      style={[
                        styles.navLabel,
                        {
                          color: isActive
                            ? themeColors.primary
                            : themeColors.text.secondary,
                          fontWeight: isActive ? '700' : '500',
                        },
                      ]}
                      numberOfLines={1}
                    >
                      {tab.title}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
          </View>

          <ScrollView
            ref={pageScrollRef}
            style={styles.pageScroll}
            contentContainerStyle={styles.pageScrollContent}
            showsVerticalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="on-drag"
          >
            <View
              style={[
                styles.contentPanel,
                {
                  backgroundColor: glassFill(themeColors.surface.primary),
                  borderColor: glassHairline(themeColors),
                  opacity: isPending ? 0.85 : 1,
                },
              ]}
              accessibilityLabel={activeLabel}
            >
              <SettingsScrollContext.Provider value={pageScrollRef}>
                <Suspense
                  fallback={
                    <View style={styles.suspenseFallback}>
                      <ActivityIndicator
                        size="small"
                        color={themeColors.primary}
                      />
                      <Text
                        style={{
                          marginTop: 8,
                          color: themeColors.text.secondary,
                        }}
                      >
                        Loading {activeLabel} settings...
                      </Text>
                    </View>
                  }
                >
                  <ActiveComponent />
                </Suspense>
              </SettingsScrollContext.Provider>
            </View>
          </ScrollView>
        </View>
      </KeyboardSafeView>
    </SafeAreaView>
    </BelowGlassHeader>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  shell: {
    flex: 1,
    paddingHorizontal: 10,
    paddingTop: 10,
    paddingBottom: 8,
  },
  header: {
    marginBottom: 8,
    paddingHorizontal: 2,
  },
  navPanel: {
    borderRadius: 16,
    borderWidth: 1,
    marginBottom: 12,
    overflow: 'hidden',
  },
  navScrollContent: {
    flexDirection: 'row',
    padding: 6,
    gap: 4,
  },
  navItem: {
    // One scrollable line; each tab sized to its label.
    minWidth: 76,
    minHeight: 60,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderRadius: 12,
  },
  navLabel: {
    fontSize: 12,
  },
  pageScroll: {
    flex: 1,
  },
  pageScrollContent: {
    flexGrow: 0,
    paddingBottom: 320,
  },
  contentPanel: {
    borderRadius: 16,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingTop: 14,
    paddingBottom: 16,
  },
  suspenseFallback: {
    paddingVertical: 24,
    alignItems: 'center',
    justifyContent: 'center',
  },
});

export default Settings;
