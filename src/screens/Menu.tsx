import React, { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ScrollView,
  TextInput,
  Alert,
  StatusBar,
  Pressable,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { AuthContext } from '../contexts/AuthContext';
import { useTheme } from '../contexts/ThemeContext';
import { useChessGame } from '../contexts/ChessGameContext';
import { useFeatureFlag } from '../contexts/FeatureFlagContext';
import { useSelector } from 'react-redux';
import { RootState } from '../store';
import { useNavigation } from '@react-navigation/native';
import Icon from 'react-native-vector-icons/MaterialIcons';
import VoiceTextInput from '../components/VoiceTextInput';
import AppGrid from '../components/AppGrid';
import SortableGrid, { type SortableDragHandlers } from '../components/SortableGrid';
import ProfileImage from '../components/ProfileImage';
import VerifiedName from '../components/VerifiedName';
import AIAgentModal from '../components/AIAgentModal';
import { type AgentSpeechLanguage } from '../services/agentSpeechService';
import { sampleApps, AppItem } from '../data/appData';
import { WEB_MENU_STYLE } from '../data/menuAppStyle';
import AppTileIcon from '../components/AppTileIcon';
import QuickApps, { useQuickApps } from '../components/QuickApps';
import { FontAwesome5 } from '@expo/vector-icons';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { userAPI } from '../lib/api';
import { glassFill, glassHairline } from '../theme/glass';
import GlassBackground from '../components/glass/GlassBackground';

const WORKING_APP_IDS = new Set([
  'Ludu',
  'Chess',
  'cricbuzz',
  'mediaPlayer',
  'camera',
  'gallery',
  'downloads',
  'facebook',
  'youtube',
  'vpnBrowser',
  'maps',
  'contacts',
  'gmail',
  'calendar',
  'drive',
  'photos',
]);

const APP_SECTIONS: { title: string; ids: string[] }[] = [
  { title: 'Games', ids: ['Ludu', 'Chess', 'cricbuzz'] },
  { title: 'Media', ids: ['mediaPlayer', 'youtube', 'camera', 'gallery', 'downloads', 'facebook'] },
  { title: 'Tools', ids: ['vpnBrowser', 'maps', 'contacts', 'gmail', 'calendar', 'drive', 'photos'] },
];
const APP_HINTS: Record<string, string> = {
  Ludu: 'Play Ludo with friends',
  Chess: 'Classic strategy game',
  cricbuzz: 'Live cricket scores',
  mediaPlayer: 'Play videos & music',
  youtube: 'Watch videos',
  camera: 'Take photos & videos',
  gallery: 'Your photos & videos',
  downloads: 'Saved videos',
  facebook: 'Browse Facebook',
  vpnBrowser: 'Browse privately',
  maps: 'Find places & routes',
  contacts: 'Your Google contacts',
  gmail: 'Read your email',
  calendar: 'Events & schedule',
  drive: 'Files in the cloud',
  photos: 'Google Photos library',
};
const APP_MENU_ORDER_KEY = 'appMenuOrder';
const APP_ORDER_ALIASES: Record<string, string> = {
  Ludu: 'ludo',
  Chess: 'chess',
  mediaPlayer: 'video-player',
  downloads: 'saved-videos',
};
const getAppOrderKey = (id: string) => APP_ORDER_ALIASES[id] || id;

// App / shortcut id -> web /menu tile key, so both menus show the same
// title, icon and colours (see data/menuAppStyle.ts).
const WEB_STYLE_KEY: Record<string, string> = {
  Ludu: 'ludo',
  Chess: 'chess',
  mediaPlayer: 'media-player',
  camera: 'camera',
  downloads: 'saved-videos',
  youtube: 'youtube',
  notes: 'notes',
  settings: 'settings',
  connects: 'connects',
  messages: 'messages',
  'walkie-talkie': 'walkie-talkie',
  tasks: 'tasks',
  timer: 'timer',
  'calendar-events': 'calendar',
  habits: 'habits',
  flashcards: 'flashcards',
  fitness: 'health',
  'heart-rate': 'heart-rate',
  'blood-pressure': 'blood-pressure',
  recovery: 'recovery',
  wallet: 'wallet',
};
// "Calendar" now names the planner shortcut (as on the web), so the
// Google Calendar app gets its full name.
const APP_NAME_OVERRIDES: Record<string, string> = {
  calendar: 'Google Calendar',
};
const webStyleFor = (id: string) => {
  const style = WEB_MENU_STYLE[WEB_STYLE_KEY[id]];
  return style
    ? { title: style.title, faIcon: style.faIcon, brand: style.brand, colors: style.colors }
    : null;
};

interface ShortcutItem {
  id: string;
  label: string;
  hint: string;
  icon: string;
  color: string;
  faIcon?: string;
  brand?: boolean;
  colors?: [string, string];
  onPress: () => void;
}

const ShortcutCard = ({
  item,
  themeColors,
  dragHandlers,
}: {
  item: ShortcutItem;
  themeColors: any;
  dragHandlers?: SortableDragHandlers;
}) => (
  <Pressable
    onPress={item.onPress}
    {...dragHandlers}
    accessibilityRole="button"
    accessibilityLabel={item.label}
    accessibilityHint="Long press and drag to reorder"
    style={({ pressed }) => [
      styles.shortcutCard,
      styles.shortcutCardContent,
      {
        backgroundColor: glassFill(themeColors.surface.primary),
        borderColor: glassHairline(themeColors),
        opacity: pressed ? 0.88 : 1,
      },
    ]}
  >
    <AppTileIcon
      icon={item.icon}
      faIcon={item.faIcon}
      brand={item.brand}
      colors={item.colors}
      color={item.color}
      size={20}
      style={styles.shortcutIcon}
    />
    <Text style={[styles.shortcutLabel, { color: themeColors.text.primary }]}>
      {item.label}
    </Text>
    <Text style={[styles.shortcutHint, { color: themeColors.text.tertiary }]} numberOfLines={1}>
      {item.hint}
    </Text>
  </Pressable>
);

const Menu = () => {
  const { user, logout } = useContext(AuthContext);
  const navigation = useNavigation();
  const myProfile = useSelector((state: RootState) => state.profile);
  const { colors: themeColors, isDarkMode } = useTheme();
  const walletEnabled = useFeatureFlag('walletEnabled');
  const recoveryEnabled = useFeatureFlag('recoveryEnabled');
  const { isChessGameActive, setChessGameActive } = useChessGame();
  const [query, setQuery] = useState('');
  const [showComingSoon, setShowComingSoon] = useState(false);
  const [aiAgentVisible, setAiAgentVisible] = useState(false);
  const [aiAgentRestoreRequest, setAiAgentRestoreRequest] = useState(0);
  const [pendingAiVoiceLanguage, setPendingAiVoiceLanguage] = useState<AgentSpeechLanguage | null>(null);
  const [appOrder, setAppOrder] = useState<string[]>([]);
  const [isDragging, setIsDragging] = useState(false);
  const quickApps = useQuickApps();

  const profileConnects = myProfile?.connects ?? myProfile?.friends;
  const connectsCount = Array.isArray(profileConnects) ? profileConnects.length : 0;
  const normalizedQuery = query.trim().toLowerCase();
  const visibleQuickApps = useMemo(
    () =>
      normalizedQuery
        ? quickApps.filter((app) => app.name.toLowerCase().includes(normalizedQuery))
        : quickApps,
    [quickApps, normalizedQuery],
  );

  useEffect(() => {
    let active = true;
    AsyncStorage.getItem(APP_MENU_ORDER_KEY).then((stored) => {
      if (active && stored) {
        try {
          const parsed = JSON.parse(stored);
          if (Array.isArray(parsed)) setAppOrder(parsed.filter((id) => typeof id === 'string'));
        } catch (error) {
          console.warn('Unable to restore app menu order:', error);
        }
      }
    });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (Array.isArray(myProfile?.appMenuOrder) && myProfile.appMenuOrder.length > 0) {
      setAppOrder(myProfile.appMenuOrder);
    }
  }, [myProfile?.appMenuOrder]);

  const goToProfile = () => {
    (navigation as any).navigate('MyProfile');
  };

  const goToSettings = () => {
    (navigation as any).navigate('Settings');
  };

  const goToWallet = () => {
    (navigation as any).navigate('Wallet');
  };

  const handleAppPress = useCallback((app: AppItem) => {
    if (app.id === 'Ludu') {
      (navigation as any).navigate('LudoGame', { gameId: null });
      return;
    }
    if (app.id === 'Chess') {
      setChessGameActive(true);
      return;
    }
    if (app.id === 'camera') {
      (navigation as any).navigate('Home', { screen: 'Camera' });
      return;
    }
    if (app.id === 'gallery') {
      (navigation as any).navigate('Home', { screen: 'Gallery' });
      return;
    }
    if (app.id === 'mediaPlayer') {
      (navigation as any).navigate('Menu', { screen: 'MediaPlayer' });
      return;
    }
    if (app.id === 'facebook') {
      (navigation as any).navigate('Menu', { screen: 'Facebook' });
      return;
    }
    if (app.id === 'youtube') {
      (navigation as any).navigate('Menu', { screen: 'YouTube' });
      return;
    }
    if (app.id === 'vpnBrowser') {
      (navigation as any).navigate('VpnBrowser');
      return;
    }
    if (app.id === 'maps') {
      (navigation as any).navigate('Menu', { screen: 'GoogleMaps' });
      return;
    }
    if (app.id === 'contacts') {
      (navigation as any).navigate('Menu', { screen: 'GoogleContacts' });
      return;
    }
    if (app.id === 'gmail') {
      (navigation as any).navigate('Menu', { screen: 'GoogleMail' });
      return;
    }
    if (app.id === 'calendar') {
      (navigation as any).navigate('Menu', { screen: 'GoogleCalendar' });
      return;
    }
    if (app.id === 'drive') {
      (navigation as any).navigate('Menu', { screen: 'GoogleDrive' });
      return;
    }
    if (app.id === 'photos') {
      (navigation as any).navigate('Menu', { screen: 'GooglePhotos' });
      return;
    }
    if (app.id === 'cricbuzz') {
      (navigation as any).navigate('Menu', { screen: 'Cricbuzz' });
      return;
    }
    if (app.id === 'downloads') {
      (navigation as any).navigate('Menu', { screen: 'Downloads' });
      return;
    }
    if (app.id === 'settings') {
      (navigation as any).navigate('Settings');
      return;
    }
    Alert.alert('Coming soon', `${app.name} is not available in Connect yet.`);
  }, [navigation, setChessGameActive]);

  const appsWithActions = useMemo(
    () =>
      sampleApps.map((app) => {
        const web = webStyleFor(app.id);
        return {
          ...app,
          name: web?.title ?? APP_NAME_OVERRIDES[app.id] ?? app.name,
          ...(web ? { faIcon: web.faIcon, brand: web.brand, colors: web.colors } : null),
          hint: app.hint ?? (WORKING_APP_IDS.has(app.id) ? APP_HINTS[app.id] : 'Coming soon'),
          onPress: () => handleAppPress(app),
        };
      }),
    [handleAppPress]
  );

  const matchesQuery = (app: AppItem) =>
    !normalizedQuery || app.name.toLowerCase().includes(normalizedQuery);

  const orderedApps = useMemo(() => {
    const orderIndex = new Map(appOrder.map((id, index) => [id, index]));
    return [...appsWithActions].sort(
      (a, b) =>
        (orderIndex.get(getAppOrderKey(a.id)) ?? Number.MAX_SAFE_INTEGER) -
        (orderIndex.get(getAppOrderKey(b.id)) ?? Number.MAX_SAFE_INTEGER),
    );
  }, [appsWithActions, appOrder]);

  const persistMenuOrder = useCallback(async (nextOrder: string[]) => {
    await AsyncStorage.setItem(APP_MENU_ORDER_KEY, JSON.stringify(nextOrder));
    for (let attempt = 0; attempt < 3; attempt += 1) {
      try {
        await userAPI.updateProfile({ appMenuOrder: nextOrder });
        return;
      } catch (error) {
        const status =
          typeof error === 'object' &&
          error !== null &&
          'response' in error &&
          typeof error.response === 'object' &&
          error.response !== null &&
          'status' in error.response
            ? error.response.status
            : undefined;
        if (status !== 503 || attempt === 2) {
          console.error('Unable to save app menu order to the server:', error);
          return;
        }
        await new Promise((resolve) => setTimeout(resolve, 500 * (attempt + 1)));
      }
    }
  }, []);

  const reorderApps = useCallback((sectionIds: string[], fromIndex: number, toIndex: number) => {
    setAppOrder((currentOrder) => {
      const appIds = orderedApps.map((app) => getAppOrderKey(app.id));
      const current = [
        ...appOrder.filter((id) => !appIds.includes(id)),
        ...appIds,
      ];
      const normalizedSectionIds = sectionIds.map(getAppOrderKey);
      const sectionOrder = normalizedSectionIds.filter((id) => current.includes(id));
      const [moved] = sectionOrder.splice(fromIndex, 1);
      sectionOrder.splice(toIndex, 0, moved);
      const slots = current.reduce<number[]>((result, id, index) => {
        if (normalizedSectionIds.includes(id)) result.push(index);
        return result;
      }, []);
      const nextOrder = [...current];
      slots.forEach((slot, index) => {
        nextOrder[slot] = sectionOrder[index];
      });
      void persistMenuOrder(nextOrder);
      return nextOrder;
    });
  }, [appOrder, orderedApps, persistMenuOrder]);

  const sectionApps = useMemo(() => {
    return APP_SECTIONS.map((section) => ({
      ...section,
      apps: orderedApps.filter((app) => section.ids.includes(app.id) && matchesQuery(app)),
    })).filter((section) => section.apps.length > 0);
  }, [orderedApps, normalizedQuery]);

  const comingSoonApps = useMemo(
    () =>
      orderedApps.filter(
        (app) => !WORKING_APP_IDS.has(app.id) && app.id !== 'settings' && matchesQuery(app)
      ),
    [orderedApps, normalizedQuery]
  );

  const handleLogout = () => {
    Alert.alert('Log out', 'You will need to sign in again to use your account.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Log out', style: 'destructive', onPress: logout },
    ]);
  };

  const openAiAgentWithVoice = (voiceLanguage: AgentSpeechLanguage | null = null) => {
    setPendingAiVoiceLanguage(voiceLanguage);
    setAiAgentRestoreRequest(request => request + 1);
    setAiAgentVisible(true);
  };

  const chooseAiVoiceLanguage = () => {
    Alert.alert('Voice input language', 'Choose your voice language', [
      { text: 'Auto', onPress: () => openAiAgentWithVoice('auto') },
      { text: 'বাংলা', onPress: () => openAiAgentWithVoice('bn-BD') },
      { text: 'English', onPress: () => openAiAgentWithVoice('en-US') },
      { text: 'Cancel', style: 'cancel' },
    ]);
  };

  const rawShortcuts: ShortcutItem[] = [
    { id: 'settings', label: 'Settings', hint: 'Privacy & account', icon: 'settings', color: '#607D8B', onPress: goToSettings },
    { id: 'permissions', label: 'Permissions', hint: 'Microphone, camera, calls', icon: 'verified-user', color: '#0EA5E9', onPress: () => (navigation as any).navigate('Settings', { tab: 'permissions' }) },
    { id: 'expression-test', label: 'Expression test', hint: 'Check live expression detection', icon: 'tag-faces', color: '#F59E0B', onPress: () => (navigation as any).navigate('Menu', { screen: 'ExpressionTest' }) },
    { id: 'connects', label: 'Connects', hint: 'People you know', icon: 'people', color: '#1E88E5', onPress: () => (navigation as any).navigate('Connects') },
    { id: 'messages', label: 'Messages', hint: 'Chats & calls', icon: 'chat', color: '#8E24AA', onPress: () => (navigation as any).navigate('Message') },
    { id: 'walkie-talkie', label: 'Walkie-talkie', hint: 'Hold to talk with a connect', icon: 'settings-voice', color: '#F59E0B', onPress: () => (navigation as any).navigate('Menu', { screen: 'WalkieTalkie' }) },
    { id: 'downloads', label: 'Downloads', hint: 'Saved videos', icon: 'download', color: '#00897B', onPress: () => (navigation as any).navigate('Menu', { screen: 'Downloads' }) },
    { id: 'tasks', label: 'Tasks', hint: 'Keep track of work', icon: 'checklist', color: '#059669', onPress: () => (navigation as any).navigate('Menu', { screen: 'Tasks' }) },
    { id: 'notes', label: 'Notes', hint: 'Capture ideas and thoughts', icon: 'edit-note', color: '#6366F1', onPress: () => (navigation as any).navigate('Menu', { screen: 'Notes' }) },
    { id: 'timer', label: 'Focus Timer', hint: 'Stay in flow with timed sessions', icon: 'timer', color: '#A855F7', onPress: () => (navigation as any).navigate('Menu', { screen: 'FocusTimer' }) },
    { id: 'calendar-events', label: 'My Calendar', hint: "See what's ahead at a glance", icon: 'event', color: '#F43F5E', onPress: () => (navigation as any).navigate('Menu', { screen: 'MyCalendar' }) },
    { id: 'habits', label: 'Habits', hint: 'Build streaks every day', icon: 'trending-up', color: '#65A30D', onPress: () => (navigation as any).navigate('Menu', { screen: 'Habits' }) },
    { id: 'flashcards', label: 'Flashcards', hint: 'Memorize faster', icon: 'style', color: '#0891B2', onPress: () => (navigation as any).navigate('Menu', { screen: 'Flashcards' }) },
    { id: 'fitness', label: 'Fitness', hint: 'Workouts & nutrition', icon: 'fitness-center', color: '#16A34A', onPress: () => (navigation as any).navigate('Menu', { screen: 'FitnessDashboard' }) },
    { id: 'heart-rate', label: 'Heart rate', hint: 'Check your pulse with the camera', icon: 'favorite', color: '#F43F5E', onPress: () => (navigation as any).navigate('Menu', { screen: 'HeartRate' }) },
    { id: 'blood-pressure', label: 'Blood pressure', hint: 'Track readings from your cuff', icon: 'monitor-heart', color: '#8B5CF6', onPress: () => (navigation as any).navigate('Menu', { screen: 'BloodPressure' }) },
    ...(recoveryEnabled
      ? [{ id: 'recovery', label: 'Recovery', hint: 'Quit smoking & drugs', icon: 'spa', color: '#0D9488', onPress: () => (navigation as any).navigate('Menu', { screen: 'RecoveryHome' }) }]
      : []),
    ...(walletEnabled
      ? [{ id: 'wallet', label: 'Wallet', hint: 'View your coins', icon: 'monetization-on', color: '#D97706', onPress: goToWallet }]
      : []),
    { id: 'about', label: 'About', hint: 'Version & updates', icon: 'info', color: '#0284C7', onPress: () => (navigation as any).navigate('Menu', { screen: 'About' }) },
  ];
  const shortcuts: ShortcutItem[] = rawShortcuts.map((item) => {
    const web = webStyleFor(item.id);
    return web
      ? { ...item, label: web.title, faIcon: web.faIcon, brand: web.brand, colors: web.colors }
      : item;
  });
  const orderedShortcuts = useMemo(() => {
    const orderIndex = new Map(appOrder.map((id, index) => [id, index]));
    return [...shortcuts].sort(
      (a, b) =>
        (orderIndex.get(a.id) ?? Number.MAX_SAFE_INTEGER) -
        (orderIndex.get(b.id) ?? Number.MAX_SAFE_INTEGER),
    );
  }, [appOrder, walletEnabled, recoveryEnabled]);

  const reorderShortcuts = useCallback((fromIndex: number, toIndex: number) => {
    const nextShortcuts = [...orderedShortcuts];
    const [moved] = nextShortcuts.splice(fromIndex, 1);
    nextShortcuts.splice(toIndex, 0, moved);
    const shortcutIds = new Set(shortcuts.map((shortcut) => shortcut.id));
    const nextOrder = [...appOrder].filter((id) => !shortcutIds.has(id));
    nextOrder.push(...nextShortcuts.map((shortcut) => shortcut.id));
    setAppOrder(nextOrder);
    void persistMenuOrder(nextOrder);
  }, [appOrder, orderedShortcuts, persistMenuOrder, shortcuts]);

  const showComingSoonSection = comingSoonApps.length > 0 && (showComingSoon || Boolean(normalizedQuery));

  if (isChessGameActive) {
    const ChessGame = require('./ChessGame').default;
    return <ChessGame />;
  }

  return (
    <GlassBackground>
    <SafeAreaView style={[styles.safe, { backgroundColor: 'transparent' }]} edges={[]}>
      <StatusBar barStyle={isDarkMode ? 'light-content' : 'dark-content'} />
      <ScrollView
        style={styles.container}
        scrollEnabled={!isDragging}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={styles.scrollContent}
      >
        <View style={styles.header}>
          <View style={styles.headerCopy}>
            <Text style={[styles.title, { color: themeColors.text.primary }]}>Menu</Text>
            <Text style={[styles.subtitle, { color: themeColors.text.secondary }]}>
              Profile, shortcuts, and apps
            </Text>
          </View>
          <Pressable
            onPress={() => openAiAgentWithVoice()}
            onLongPress={chooseAiVoiceLanguage}
            accessibilityRole="button"
            accessibilityLabel="Open AI Agent"
            hitSlop={8}
            style={({ pressed }) => [
              styles.headerButton,
              {
                backgroundColor: glassFill(themeColors.surface.secondary),
                opacity: pressed ? 0.72 : 1,
              },
            ]}
          >
            <Icon name="psychology" size={22} color={themeColors.text.primary} />
          </Pressable>
        </View>

        <View
          style={[
            styles.searchBar,
            {
              backgroundColor: glassFill(themeColors.surface.primary),
              borderColor: glassHairline(themeColors),
            },
          ]}
        >
          <Icon name="search" size={20} color={themeColors.text.tertiary} />
          <VoiceTextInput
            value={query}
            onChangeText={setQuery}
            placeholder="Search apps"
            placeholderTextColor={themeColors.text.tertiary}
            style={[styles.searchInput, { color: themeColors.text.primary }]}
            autoCapitalize="none"
            autoCorrect={false}
            returnKeyType="search"
            accessibilityLabel="Search apps"
          />
          {query.length > 0 && (
            <TouchableOpacity onPress={() => setQuery('')} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
              <Icon name="close" size={18} color={themeColors.text.secondary} />
            </TouchableOpacity>
          )}
        </View>

        {!user && (
          <View
            style={[
              styles.welcomeCard,
              {
                backgroundColor: glassFill(themeColors.surface.primary),
                borderColor: glassHairline(themeColors),
              },
            ]}
          >
            <View style={[styles.welcomeIcon, { backgroundColor: themeColors.primary + '22' }]}>
              <Icon name="favorite" size={22} color={themeColors.primary} />
            </View>
            <Text style={[styles.welcomeTitle, { color: themeColors.text.primary }]}>
              Welcome to Connect
            </Text>
            <Text style={[styles.welcomeText, { color: themeColors.text.secondary }]}>
              Log in to see your profile, chat with connects, and sync your settings.
            </Text>
            <View style={styles.welcomeActions}>
              <TouchableOpacity
                style={[styles.primaryBtn, { backgroundColor: themeColors.primary }]}
                onPress={() => (navigation as any).navigate('Login')}
                accessibilityRole="button"
              >
                <Text style={styles.primaryBtnText}>Log in</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.secondaryBtn, { backgroundColor: glassFill(themeColors.surface.secondary) }]}
                onPress={() => (navigation as any).navigate('Register')}
                accessibilityRole="button"
              >
                <Text style={[styles.secondaryBtnText, { color: themeColors.text.primary }]}>
                  Create account
                </Text>
              </TouchableOpacity>
            </View>
          </View>
        )}

        {user && !normalizedQuery && (
          <>
            <Pressable
              onPress={goToProfile}
              accessibilityRole="button"
              accessibilityLabel="View your profile"
              style={({ pressed }) => [
                styles.profileCard,
                {
                  backgroundColor: glassFill(themeColors.surface.primary),
                  borderColor: glassHairline(themeColors),
                  opacity: pressed ? 0.88 : 1,
                },
              ]}
            >
              <View style={styles.profileAvatarWrap}>
                {myProfile?.profilePic ? (
                  <ProfileImage uri={myProfile.profilePic} pixelSize={112} style={styles.avatar} />
                ) : (
                  <View style={[styles.avatarPlaceholder, { backgroundColor: glassFill(themeColors.surface.secondary) }]}>
                    <Icon name="person" size={28} color={themeColors.text.secondary} />
                  </View>
                )}
              </View>
              <View style={styles.profileBody}>
                <VerifiedName
                  name={myProfile?.fullName || 'My Profile'}
                  verified={myProfile?.isVerified}
                  verifiedColor={themeColors.primary}
                  textStyle={[styles.profileName, { color: themeColors.text.primary }]}
                  numberOfLines={1}
                />
                <Text style={[styles.profileHint, { color: themeColors.text.secondary }]}>
                  {connectsCount > 0 ? `See your profile · ${connectsCount} connects` : 'See your profile'}
                </Text>
              </View>
              <Icon name="chevron-right" size={22} color={themeColors.text.tertiary} />
            </Pressable>

            <SortableGrid
              items={orderedShortcuts}
              keyExtractor={(item) => item.id}
              onReorder={reorderShortcuts}
              onDragActiveChange={setIsDragging}
              style={styles.shortcutGrid}
              itemStyle={styles.shortcutCardWrapper}
              renderItem={(item, { dragHandlers }) => (
                <ShortcutCard item={item} themeColors={themeColors} dragHandlers={dragHandlers} />
              )}
            />
          </>
        )}

        <QuickApps apps={visibleQuickApps} navigation={navigation} themeColors={themeColors} />

        {sectionApps.length === 0 && comingSoonApps.length === 0 && visibleQuickApps.length === 0 && normalizedQuery ? (
          <View
            style={[
              styles.emptySearch,
              {
                backgroundColor: glassFill(themeColors.surface.primary),
                borderColor: glassHairline(themeColors),
              },
            ]}
          >
            <Icon name="search" size={28} color={themeColors.text.tertiary} />
            <Text style={[styles.emptySearchTitle, { color: themeColors.text.primary }]}>No matching apps</Text>
            <Text style={[styles.emptySearchText, { color: themeColors.text.secondary }]}>
              Try a different name, like Camera or Chess.
            </Text>
          </View>
        ) : (
          <View style={styles.appsPanel}>
            {sectionApps.map((section) => (
              <AppGrid
                key={section.title}
                title={section.title}
                apps={section.apps}
                variant="card"
                onDragActiveChange={setIsDragging}
                onReorder={(fromIndex, toIndex) =>
                  reorderApps(section.apps.map((app) => app.id), fromIndex, toIndex)
                }
              />
            ))}

            {comingSoonApps.length > 0 && !normalizedQuery && (
              <TouchableOpacity
                style={styles.moreToggle}
                onPress={() => setShowComingSoon((open) => !open)}
                accessibilityRole="button"
              >
                <Text style={[styles.moreToggleText, { color: themeColors.primary }]}>
                  {showComingSoon ? 'Hide more apps' : `More apps (${comingSoonApps.length})`}
                </Text>
                <Icon
                  name={showComingSoon ? 'expand-less' : 'expand-more'}
                  size={22}
                  color={themeColors.primary}
                />
              </TouchableOpacity>
            )}

            {showComingSoonSection && (
              <View style={styles.comingSoonWrap}>
                <AppGrid
                  title={normalizedQuery ? 'Other apps' : 'Coming soon'}
                  apps={comingSoonApps}
                  variant="card"
                  onDragActiveChange={setIsDragging}
                onReorder={(fromIndex, toIndex) =>
                    reorderApps(comingSoonApps.map((app) => app.id), fromIndex, toIndex)
                  }
                />
              </View>
            )}
          </View>
        )}

        {user && (
          <Pressable
            onPress={handleLogout}
            accessibilityRole="button"
            accessibilityLabel="Log out"
            style={({ pressed }) => [
              styles.logoutRow,
              {
                backgroundColor: glassFill(themeColors.surface.primary),
                borderColor: glassHairline(themeColors),
                opacity: pressed ? 0.88 : 1,
              },
            ]}
          >
            <View style={[styles.logoutIcon, { backgroundColor: themeColors.status.error + '22' }]}>
              <FontAwesome5 name="sign-out-alt" size={18} color={themeColors.status.error} solid />
            </View>
            <Text style={[styles.logoutText, { color: themeColors.status.error }]}>Log out</Text>
          </Pressable>
        )}
      </ScrollView>
      <AIAgentModal
        visible={aiAgentVisible}
        autoStartVoiceLanguage={pendingAiVoiceLanguage}
        restoreRequest={aiAgentRestoreRequest}
        onClose={() => {
          setAiAgentVisible(false);
          setPendingAiVoiceLanguage(null);
        }}
      />
    </SafeAreaView>
    </GlassBackground>
  );
};

const styles = StyleSheet.create({
  safe: {
    flex: 1,
  },
  container: {
    flex: 1,
  },
  scrollContent: {
    paddingHorizontal: 10,
    paddingTop: 6,
    paddingBottom: 120,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 10,
    paddingHorizontal: 0,
    gap: 12,
  },
  headerCopy: {
    flex: 1,
  },
  headerButton: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: {
    fontSize: 28,
    fontWeight: '800',
    letterSpacing: -0.6,
  },
  subtitle: {
    marginTop: 2,
    fontSize: 13,
    lineHeight: 18,
  },
  searchBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderWidth: 1,
    borderRadius: 14,
    paddingHorizontal: 12,
    minHeight: 44,
    marginBottom: 8,
  },
  searchInput: {
    flex: 1,
    fontSize: 15,
    paddingVertical: 8,
  },
  welcomeCard: {
    borderWidth: 1,
    borderRadius: 16,
    padding: 16,
    marginBottom: 14,
  },
  welcomeIcon: {
    width: 40,
    height: 40,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 10,
  },
  welcomeTitle: {
    fontSize: 18,
    fontWeight: '700',
    marginBottom: 6,
  },
  welcomeText: {
    fontSize: 14,
    lineHeight: 20,
    marginBottom: 14,
  },
  welcomeActions: {
    flexDirection: 'row',
    gap: 8,
  },
  primaryBtn: {
    flex: 1,
    minHeight: 44,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primaryBtnText: {
    color: '#041018',
    fontWeight: '700',
    fontSize: 15,
  },
  secondaryBtn: {
    flex: 1,
    minHeight: 44,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  secondaryBtnText: {
    fontWeight: '700',
    fontSize: 15,
  },
  profileCard: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderRadius: 16,
    padding: 12,
    marginTop: 10,
    marginBottom: 12,
  },
  profileAvatarWrap: {
    width: 56,
    height: 56,
    borderRadius: 28,
    overflow: 'hidden',
    marginRight: 12,
  },
  avatar: {
    width: '100%',
    height: '100%',
  },
  avatarPlaceholder: {
    width: '100%',
    height: '100%',
    borderRadius: 28,
    alignItems: 'center',
    justifyContent: 'center',
  },
  profileBody: {
    flex: 1,
  },
  profileName: {
    fontSize: 18,
    fontWeight: '700',
    marginBottom: 2,
    textTransform: 'capitalize',
  },
  profileHint: {
    fontSize: 13,
  },
  shortcutGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
    marginBottom: 14,
  },
  shortcutCard: {
    width: '48%',
    flexGrow: 1,
    flexBasis: '47%',
    borderWidth: 1,
    borderRadius: 14,
    padding: 12,
  },
  shortcutCardWrapper: {
    width: '48%',
    flexGrow: 1,
    flexBasis: '47%',
  },
  shortcutCardContent: {
    width: '100%',
    flexGrow: 0,
    flexBasis: 'auto',
  },
  shortcutIcon: {
    width: 36,
    height: 36,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 8,
  },
  shortcutLabel: {
    fontSize: 15,
    fontWeight: '700',
  },
  shortcutHint: {
    marginTop: 2,
    fontSize: 12,
  },
  appsPanel: {
    marginBottom: 14,
  },
  moreToggle: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    paddingVertical: 8,
    marginBottom: 4,
  },
  moreToggleText: {
    fontSize: 14,
    fontWeight: '700',
  },
  comingSoonWrap: {
    opacity: 0.72,
  },
  emptySearch: {
    borderWidth: 1,
    borderRadius: 16,
    padding: 24,
    alignItems: 'center',
    marginBottom: 14,
    gap: 6,
  },
  emptySearchTitle: {
    fontSize: 16,
    fontWeight: '700',
    marginTop: 4,
  },
  emptySearchText: {
    fontSize: 13,
    textAlign: 'center',
  },
  logoutRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    borderWidth: 1,
    borderRadius: 16,
    padding: 12,
    minHeight: 56,
  },
  logoutIcon: {
    width: 36,
    height: 36,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  logoutText: {
    fontSize: 16,
    fontWeight: '700',
  },
});

export default Menu;
