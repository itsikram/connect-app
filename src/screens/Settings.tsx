import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Platform,
  SafeAreaView,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
  type ScrollViewInstance,
} from 'react-native';
import { useNavigation, useRoute } from '@react-navigation/native';
import Icon from 'react-native-vector-icons/MaterialIcons';
import { useTabBarScroll } from '../contexts/HeaderVisibilityContext';
import { useTheme } from '../contexts/ThemeContext';
import KeyboardSafeView from '../components/KeyboardSafeView';
import ScreenHeader from '../components/ScreenHeader';
import { BelowGlassHeader, useGlassHeaderInset } from '../components/glass';
import {
  SettingsButton,
  SettingsCard,
  SettingsSaveBarContext,
  SettingsScrollContext,
  type SettingsSaveBar,
} from '../components/settings/settingsUi';
import { SettingsFocusProvider, useSettingsFocusPage } from '../components/settings/settingsFocus';
import {
  findSettingsSection,
  SETTINGS_SECTIONS,
  type SettingsSectionId,
} from '../components/settings/sections';
import { GlassIconTile, glassGlyph } from '../components/glass/GlassList';
import { glassFill, glassHairline } from '../theme/glass';
import { useAssistant } from '../assistant/assistantState';

// Loaded when first opened, and then at once: no loading state in between.
const PAGES: Record<SettingsSectionId, () => React.ComponentType> = {
  profile: () => require('../components/settings/ProfileSettings').default,
  account: () => require('../components/settings/AccountSettings').default,
  privacy: () => require('../components/settings/PrivacySettings').default,
  feed: () => require('../components/settings/FeedSettings').default,
  notification: () => require('../components/settings/NotificationSettings').default,
  message: () => require('../components/settings/MessageSettings').default,
  preference: () => require('../components/settings/PreferenceSettings').default,
  permissions: () => require('../components/settings/PermissionsSettings').default,
  assistant: () => require('../components/settings/AssistantSettings').default,
  storage: () => require('../components/settings/StorageSettings').default,
};

/**
 * The list of sections, or one section: navigate('Settings', { tab: 'privacy' }).
 * A section opens as its own page, so back always returns to the list.
 * The header search also asks for one setting in it: see settingsFocus.tsx.
 */
const Settings = () => {
  const tabBarScroll = useTabBarScroll();
  const { colors, isDarkMode } = useTheme();
  const headerInset = useGlassHeaderInset();
  const navigation = useNavigation<any>();
  const route = useRoute<any>();
  const section = findSettingsSection(route?.params?.tab);
  const { allowed: hasPersonalAi } = useAssistant();
  const Page = section ? PAGES[section.id]() : null;
  const scrollRef = useRef<ScrollViewInstance>(null);
  const [saveBar, setSaveBar] = useState<SettingsSaveBar | null>(null);
  const { focus, contentRef, scrollProps } = useSettingsFocusPage(
    scrollRef,
    route?.params?.focus,
    route?.params?.focusAt,
  );

  // Another section opened in the same page starts at its top.
  useEffect(() => {
    setSaveBar(null);
    scrollRef.current?.scrollTo?.({ y: 0, animated: false });
  }, [section?.id]);

  const open = useCallback(
    (tab: SettingsSectionId) => navigation.push('Settings', { tab }),
    [navigation],
  );

  const title = section?.title || 'Settings';

  return (
    <BelowGlassHeader style={{ backgroundColor: colors.background.primary }}>
      <SafeAreaView style={[styles.container, { backgroundColor: colors.background.primary }]}>
        <KeyboardSafeView nested extraOffset={Platform.OS === 'ios' ? 57 : 45}>
          <StatusBar barStyle={isDarkMode ? 'light-content' : 'dark-content'} />
          {/* The app header has its own back button and says "Settings". */}
          {headerInset === 0 ? <ScreenHeader title={title} style={styles.header} /> : null}

          <ScrollView
            ref={scrollRef}
            style={styles.scroll}
            contentContainerStyle={styles.content}
            showsVerticalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="on-drag"
            {...tabBarScroll}
            {...scrollProps}
          >
            <View ref={contentRef} collapsable={false}>
              {section && headerInset > 0 ? (
                <Text style={[styles.title, { color: colors.text.primary }]} accessibilityRole="header">
                  {title}
                </Text>
              ) : null}

              {Page ? (
                <SettingsScrollContext.Provider value={scrollRef}>
                  <SettingsSaveBarContext.Provider value={setSaveBar}>
                    <SettingsFocusProvider value={focus}>
                      <Page />
                    </SettingsFocusProvider>
                  </SettingsSaveBarContext.Provider>
                </SettingsScrollContext.Provider>
              ) : (
                <SettingsCard>
                  {SETTINGS_SECTIONS.filter(({ id }) => id !== 'assistant' || hasPersonalAi).map(item => (
                    <TouchableOpacity
                      key={item.id}
                      style={styles.item}
                      onPress={() => open(item.id)}
                      activeOpacity={0.7}
                      accessibilityRole="button"
                      accessibilityLabel={`${item.title}. ${item.hint}`}
                    >
                      {/* iOS settings tile: brand gradient, white glyph. */}
                      <GlassIconTile glyph={glassGlyph(item.icon)}>
                        {glassGlyph(item.icon) ? undefined : (
                          <Icon name={item.icon} size={18} color="#FFFFFF" />
                        )}
                      </GlassIconTile>
                      <View style={styles.itemText}>
                        <Text style={[styles.itemTitle, { color: colors.text.primary }]}>
                          {item.title}
                        </Text>
                        <Text style={[styles.itemHint, { color: colors.text.secondary }]}>
                          {item.hint}
                        </Text>
                      </View>
                      <Icon name="chevron-right" size={20} color={colors.text.tertiary} />
                    </TouchableOpacity>
                  ))}
                </SettingsCard>
              )}
            </View>
          </ScrollView>

          {saveBar ? (
            <View
              style={[
                styles.saveBar,
                {
                  backgroundColor: glassFill(colors.surface.elevated),
                  borderColor: glassHairline(colors),
                },
              ]}
            >
              <Text style={[styles.saveBarText, { color: colors.text.secondary }]}>
                Changes not saved
              </Text>
              <SettingsButton title="Undo" onPress={saveBar.onUndo} disabled={saveBar.saving} />
              <SettingsButton
                title={saveBar.saving ? 'Saving…' : 'Save'}
                tone="primary"
                onPress={saveBar.onSave}
                disabled={saveBar.saving}
              />
            </View>
          ) : null}
        </KeyboardSafeView>
      </SafeAreaView>
    </BelowGlassHeader>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  header: {
    paddingHorizontal: 12,
    marginVertical: 8,
  },
  scroll: {
    flex: 1,
  },
  content: {
    paddingHorizontal: 12,
    paddingTop: 12,
    // Clear of the tab bar and the floating buttons.
    paddingBottom: 140,
  },
  title: {
    fontSize: 24,
    fontWeight: '700',
    marginBottom: 12,
    marginLeft: 2,
  },
  item: {
    minHeight: 58,
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 8,
    paddingRight: 12,
  },
  itemText: {
    flex: 1,
    marginHorizontal: 12,
  },
  itemTitle: {
    fontSize: 17,
    fontWeight: '600',
    letterSpacing: -0.3,
  },
  itemHint: {
    fontSize: 13,
    marginTop: 2,
  },
  saveBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginHorizontal: 12,
    marginBottom: 8,
    paddingVertical: 10,
    paddingHorizontal: 14,
    borderRadius: 18,
    borderWidth: 1,
  },
  saveBarText: {
    flex: 1,
    fontSize: 14,
  },
});

export default Settings;
