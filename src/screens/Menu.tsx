import React, { useCallback, useContext, useEffect, useMemo, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  Alert,
  Platform,
  StatusBar,
  Pressable,
  Vibration,
  useWindowDimensions,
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
import SortableGrid from '../components/SortableGrid';
import ProfileImage from '../components/ProfileImage';
import VerifiedName from '../components/VerifiedName';
import AIAgentModal from '../components/AIAgentModal';
import MenuTile, { type MenuTileItem } from '../components/MenuTile';
import MenuRowGroup, { type MenuRowItem } from '../components/MenuRow';
import { type AgentSpeechLanguage } from '../services/agentSpeechService';
import {
  APP_ONLY_MENU_STYLE,
  MENU_SEARCH_WORDS,
  WEB_MENU_STYLE,
  type MenuAppStyle,
} from '../data/menuAppStyle';
import { PLAY_STORE } from '../config/store';
import { isTileLeftOut } from '../config/playLeftOut';
import { quickAppTile, useQuickApps } from '../hooks/useQuickApps';
import useRecentMenuTiles from '../hooks/useRecentMenuTiles';
import { searchMenu } from '../utils/menuSearch';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { userAPI } from '../lib/api';
import { useAccounts } from '../lib/accountVault';
import { openAccountSwitcher } from '../lib/accountOpen';
import { glassFill, glassHairline, withAlpha } from '../theme/glass';
import GlassBackground from '../components/glass/GlassBackground';

// The tile grid follows the web /menu page (web/src/pages/Menu.js): the same
// sections, icons, colours and short labels, on the same 3-column grid
// (4/5/6 on wider screens). Tiles only the phone app has sit with the ones
// they belong to, and the last section (Web & Google) is the app's own.

const APP_MENU_ORDER_KEY = 'appMenuOrder';

// Tile id -> key in the saved app-menu order (shared with the web).
const ORDER_KEY_ALIASES: Record<string, string> = {
  Ludu: 'ludo',
  Chess: 'chess',
  mediaPlayer: 'video-player',
  downloads: 'saved-videos',
};
const orderKeyOf = (id: string) => ORDER_KEY_ALIASES[id] || id;

// Tile id -> web /menu tile style key, where the two differ (data/menuAppStyle.ts).
const WEB_STYLE_KEY: Record<string, string> = {
  mediaPlayer: 'media-player',
  downloads: 'saved-videos',
  Ludu: 'ludo',
  Chess: 'chess',
  'calendar-events': 'calendar',
  fitness: 'health',
};

// App-only first: 'calendar' there is Google Calendar, while the web's
// 'calendar' is the planner ('calendar-events' here).
const styleFor = (id: string): MenuAppStyle | undefined =>
  APP_ONLY_MENU_STYLE[id] ?? WEB_MENU_STYLE[WEB_STYLE_KEY[id] ?? id];

type SectionDef = { id: string; title: string; ids: string[] };

const SECTIONS: SectionDef[] = [
  { id: 'people', title: 'Chat & friends', ids: ['messages', 'connects', 'walkie-talkie'] },
  {
    id: 'watch',
    title: 'Watch & play',
    ids: [
      'videos', 'mediaPlayer', 'downloads',
      'camera', 'gallery', 'youtube',
      'Ludu', 'Chess', 'cricbuzz',
    ],
  },
  {
    id: 'tools',
    title: 'Daily tools',
    ids: ['notes', 'tasks', 'timer', 'calendar-events', 'habits', 'flashcards'],
  },
  {
    id: 'more',
    title: 'More',
    ids: ['fitness', 'emotion-detector', 'heart-rate', 'blood-pressure', 'recovery', 'wallet', 'settings'],
  },
  {
    id: 'internet',
    title: 'Web & Google',
    ids: ['facebook', 'vpnBrowser', 'adBlocker', 'maps', 'contacts', 'gmail', 'calendar', 'drive', 'photos'],
  },
];

// Google Play does not allow tiles with other brands' names that do nothing.
const COMING_SOON_IDS = PLAY_STORE ? [] : [
  'whatsapp',
  'instagram',
  'twitter',
  'music',
  'calculator',
  'weather',
  'phone',
  'files',
  'clock',
];

// Tiles that work without an account. The rest need one, or live in a tab
// that only exists once you are logged in.
const GUEST_IDS = new Set([
  'mediaPlayer',
  'downloads',
  'Ludu',
  'Chess',
  'youtube',
  'cricbuzz',
  'facebook',
  'vpnBrowser',
  'adBlocker',
  'maps',
  'contacts',
  'gmail',
  'calendar',
  'drive',
  'photos',
  'about',
]);

// Never listed under Recent, where anyone glancing at the phone would see it.
const PRIVATE_IDS = new Set(['recovery']);
const RECENT_SHOWN = 4;
const RECENT_MIN = 3; // fewer looks like an empty card

// Same breakpoints as the web grid (Menu.css).
const columnsFor = (width: number) => {
  if (width >= 992) return 6;
  if (width >= 768) return 5;
  if (width >= 560) return 4;
  return 3;
};
const TILE_GAP = 10;

const Menu = () => {
  const { user, logout } = useContext(AuthContext);
  const { others, unreadElsewhere } = useAccounts();
  const navigation = useNavigation();
  const myProfile = useSelector((state: RootState) => state.profile);
  const unreadMessages = useSelector((state: RootState) => state.chat.unreadMessageCount);
  const { colors: themeColors, isDarkMode } = useTheme();
  const walletEnabled = useFeatureFlag('walletEnabled');
  const recoveryEnabled = useFeatureFlag('recoveryEnabled');
  const { isChessGameActive, setChessGameActive } = useChessGame();
  const { width: windowWidth } = useWindowDimensions();
  const columns = columnsFor(windowWidth);
  const [query, setQuery] = useState('');
  const [showComingSoon, setShowComingSoon] = useState(false);
  const [aiAgentVisible, setAiAgentVisible] = useState(false);
  const [aiAgentRestoreRequest, setAiAgentRestoreRequest] = useState(0);
  const [pendingAiVoiceLanguage, setPendingAiVoiceLanguage] = useState<AgentSpeechLanguage | null>(null);
  const [appOrder, setAppOrder] = useState<string[]>([]);
  const [isDragging, setIsDragging] = useState(false);
  const quickApps = useQuickApps();
  const { recent, remember } = useRecentMenuTiles(user ? myProfile?._id : undefined);

  const profileConnects = myProfile?.connects ?? myProfile?.friends;
  const connectsCount = Array.isArray(profileConnects) ? profileConnects.length : 0;
  const searching = query.trim().length > 0;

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

  const go = useCallback(
    (name: string, params?: object) => (navigation as any).navigate(name, params),
    [navigation],
  );

  // What each tile opens.
  const actions = useMemo<Record<string, () => void>>(() => {
    const menu = (screen: string) => () => go('Menu', { screen });
    return {
      messages: () => go('Message'),
      connects: () => go('Connects'),
      'walkie-talkie': menu('WalkieTalkie'),
      videos: () => go('Videos'),
      mediaPlayer: menu('MediaPlayer'),
      downloads: menu('Downloads'),
      camera: () => go('Home', { screen: 'Camera' }),
      Ludu: () => go('LudoGame', { gameId: null }),
      Chess: () => setChessGameActive(true),
      youtube: menu('YouTube'),
      notes: menu('Notes'),
      tasks: menu('Tasks'),
      timer: menu('FocusTimer'),
      'calendar-events': menu('MyCalendar'),
      habits: menu('Habits'),
      flashcards: menu('Flashcards'),
      fitness: menu('FitnessDashboard'),
      'emotion-detector': menu('EmotionDetector'),
      'heart-rate': menu('HeartRate'),
      'blood-pressure': menu('BloodPressure'),
      recovery: menu('RecoveryHome'),
      wallet: () => go('Wallet'),
      settings: () => go('Settings'),
      gallery: () => go('Home', { screen: 'Gallery' }),
      cricbuzz: menu('Cricbuzz'),
      facebook: menu('Facebook'),
      vpnBrowser: () => go('VpnBrowser'),
      adBlocker: menu('AdBlocker'),
      maps: menu('GoogleMaps'),
      contacts: menu('GoogleContacts'),
      gmail: menu('GoogleMail'),
      calendar: menu('GoogleCalendar'),
      drive: menu('GoogleDrive'),
      photos: menu('GooglePhotos'),
      permissions: () => go('Settings', { tab: 'permissions' }),
      about: menu('About'),
    };
  }, [go, setChessGameActive]);

  const isAvailable = useCallback(
    (id: string) => {
      if (isTileLeftOut(id)) return false;
      if (id === 'wallet' && !walletEnabled) return false;
      if (id === 'recovery' && !recoveryEnabled) return false;
      if (id === 'adBlocker' && Platform.OS !== 'android') return false;
      return Boolean(user) || GUEST_IDS.has(id);
    },
    [user, walletEnabled, recoveryEnabled],
  );

  const tilesFor = useCallback(
    (ids: string[]): MenuTileItem[] =>
      ids.flatMap((id) => {
        const style = styleFor(id);
        const action = actions[id];
        if (!style || (action && !isAvailable(id))) return [];
        return [
          {
            id,
            label: style.title,
            faIcon: style.faIcon,
            brand: style.brand,
            colors: style.colors,
            badge: id === 'messages' ? unreadMessages : 0,
            searchWords: MENU_SEARCH_WORDS[id],
            onPress: action
              ? () => {
                  if (!PRIVATE_IDS.has(id)) void remember(id);
                  action();
                }
              : () =>
                  Alert.alert('Coming soon', `${style.title} is not available in Connect yet.`),
          },
        ];
      }),
    [actions, isAvailable, remember, unreadMessages],
  );

  const sortByOrder = useCallback(
    (tiles: MenuTileItem[]) => {
      const orderIndex = new Map(appOrder.map((key, index) => [key, index]));
      const slot = (tile: MenuTileItem) =>
        orderIndex.get(orderKeyOf(tile.id)) ?? Number.MAX_SAFE_INTEGER;
      return [...tiles].sort((a, b) => slot(a) - slot(b));
    },
    [appOrder],
  );

  const sections = useMemo(
    () =>
      SECTIONS.map((section) => ({ ...section, tiles: sortByOrder(tilesFor(section.ids)) })).filter(
        (section) => section.tiles.length > 0,
      ),
    [sortByOrder, tilesFor],
  );
  const quickTiles = useMemo(
    () => quickApps.map((app) => quickAppTile(app, navigation)),
    [quickApps, navigation],
  );
  const comingSoonTiles = useMemo(
    () => sortByOrder(tilesFor(COMING_SOON_IDS)),
    [sortByOrder, tilesFor],
  );
  const recentTiles = useMemo(
    () => tilesFor(recent).slice(0, RECENT_SHOWN),
    [tilesFor, recent],
  );

  // Search looks at everything the Menu can open, not only what is on screen.
  const results = useMemo(
    () =>
      searching
        ? searchMenu(
            [
              ...sections.flatMap((section) => section.tiles),
              ...quickTiles,
              ...tilesFor(['permissions', 'about']),
            ],
            query,
          )
        : [],
    [searching, sections, quickTiles, tilesFor, query],
  );
  const comingSoonResults = useMemo(
    () => (searching ? searchMenu(comingSoonTiles, query) : []),
    [searching, comingSoonTiles, query],
  );

  const persistMenuOrder = useCallback(async (nextOrder: string[]) => {
    await AsyncStorage.setItem(APP_MENU_ORDER_KEY, JSON.stringify(nextOrder));
    if (!user) return; // no account to save it to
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
  }, [user]);

  // Move one tile inside its section. The section's keys keep the slots they
  // already hold in the saved order, so other sections (and keys the web
  // added) stay where they were.
  const reorderSection = useCallback(
    (tiles: MenuTileItem[], fromIndex: number, toIndex: number) => {
      const moved = tiles.map((tile) => orderKeyOf(tile.id));
      const sectionKeys = new Set(moved);
      const current = [...appOrder, ...moved.filter((key) => !appOrder.includes(key))];
      const [picked] = moved.splice(fromIndex, 1);
      moved.splice(toIndex, 0, picked);
      let next = 0;
      const nextOrder = current.map((key) => (sectionKeys.has(key) ? moved[next++] : key));
      setAppOrder(nextOrder);
      void persistMenuOrder(nextOrder);
    },
    [appOrder, persistMenuOrder],
  );

  const handleDragActive = useCallback((active: boolean) => {
    setIsDragging(active);
    // A short tick says the tile is lifted (iOS only has a long buzz here).
    if (active && Platform.OS === 'android') Vibration.vibrate(15);
  }, []);

  const handleLogout = () => {
    const next = others.filter((a) => !a.expired).sort((a, b) => b.usedAt - a.usedAt)[0];
    Alert.alert(
      'Log out',
      next
        ? `You will need to sign in again to use this account. Connect opens ${next.name || 'your other account'} next.`
        : 'You will need to sign in again to use your account.',
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Log out', style: 'destructive', onPress: () => logout() },
      ],
    );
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

  const helpRows: MenuRowItem[] = [
    { id: 'permissions', label: 'Permissions', hint: 'Microphone, camera, calls', faIcon: 'shield-alt' },
    { id: 'about', label: 'About', hint: 'Version and updates', faIcon: 'info-circle' },
  ]
    .filter((row) => isAvailable(row.id))
    .map((row) => ({ ...row, onPress: actions[row.id] }));

  const card = {
    backgroundColor: glassFill(themeColors.surface.primary),
    borderColor: glassHairline(themeColors),
  };
  const tint = withAlpha(themeColors.primary, 0.14);
  const tileWidth = `${100 / columns}%` as `${number}%`;

  const renderGrid = (tiles: MenuTileItem[], reorderable = false) => (
    <SortableGrid
      items={tiles}
      keyExtractor={(tile) => tile.id}
      onReorder={
        reorderable ? (fromIndex, toIndex) => reorderSection(tiles, fromIndex, toIndex) : undefined
      }
      onDragActiveChange={handleDragActive}
      style={styles.grid}
      itemStyle={[styles.gridCell, { width: tileWidth }]}
      renderItem={(tile, { dragHandlers }) => <MenuTile item={tile} dragHandlers={dragHandlers} />}
    />
  );

  const renderSection = (id: string, title: string, content: React.ReactNode, dimmed = false) => (
    <View key={id} style={[styles.section, dimmed && styles.dimmed]}>
      <Text
        style={[styles.sectionTitle, { color: themeColors.text.secondary }]}
        accessibilityRole="header"
      >
        {title}
      </Text>
      {content}
    </View>
  );

  const renderSearchResults = () => {
    if (results.length === 0 && comingSoonResults.length === 0) {
      return (
        <View style={[styles.emptySearch, card]}>
          <Icon name="search-off" size={32} color={themeColors.text.tertiary} />
          <Text style={[styles.emptySearchTitle, { color: themeColors.text.primary }]}>
            Nothing called “{query.trim()}”
          </Text>
          <Text style={[styles.emptySearchText, { color: themeColors.text.secondary }]}>
            Try another word, like camera, pulse or todo.
          </Text>
          <Pressable
            onPress={() => setQuery('')}
            accessibilityRole="button"
            style={({ pressed }) => [
              styles.emptySearchButton,
              { backgroundColor: tint, opacity: pressed ? 0.72 : 1 },
            ]}
          >
            <Text style={[styles.emptySearchButtonText, { color: themeColors.primary }]}>
              Show the whole menu
            </Text>
          </Pressable>
        </View>
      );
    }
    return (
      <>
        {results.length > 0 && renderSection('results', 'Results', renderGrid(results))}
        {comingSoonResults.length > 0 &&
          renderSection('soon-results', 'Coming soon', renderGrid(comingSoonResults), true)}
      </>
    );
  };

  const renderProfileCard = () => (
    <Pressable
      onPress={() => go('MyProfile')}
      accessibilityRole="button"
      accessibilityLabel="View your profile"
      style={({ pressed }) => [
        styles.profileCard,
        card,
        { transform: [{ scale: pressed ? 0.985 : 1 }], opacity: pressed ? 0.88 : 1 },
      ]}
    >
      <View style={[styles.profileAvatarRing, { borderColor: themeColors.primary }]}>
        <View style={styles.profileAvatarWrap}>
          {myProfile?.profilePic ? (
            <ProfileImage uri={myProfile.profilePic} pixelSize={112} style={styles.avatar} />
          ) : (
            <View
              style={[
                styles.avatar,
                styles.avatarPlaceholder,
                { backgroundColor: glassFill(themeColors.surface.secondary) },
              ]}
            >
              <Icon name="person" size={28} color={themeColors.text.secondary} />
            </View>
          )}
        </View>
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
          {connectsCount > 0
            ? `See your profile · ${connectsCount} ${connectsCount === 1 ? 'connect' : 'connects'}`
            : 'See your profile'}
        </Text>
      </View>
      <Icon name="chevron-right" size={24} color={themeColors.text.tertiary} />
    </Pressable>
  );

  const renderWelcomeCard = () => (
    <View style={[styles.welcomeCard, card]}>
      <View style={[styles.welcomeIcon, { backgroundColor: tint }]}>
        <Icon name="favorite" size={22} color={themeColors.primary} />
      </View>
      <Text style={[styles.welcomeTitle, { color: themeColors.text.primary }]}>
        Welcome to Connect
      </Text>
      <Text style={[styles.welcomeText, { color: themeColors.text.secondary }]}>
        Log in to see your profile, chat with connects, and sync your settings.
      </Text>
      <View style={styles.welcomeActions}>
        <Pressable
          onPress={() => go('Login')}
          accessibilityRole="button"
          style={({ pressed }) => [
            styles.welcomeButton,
            { backgroundColor: themeColors.primary, opacity: pressed ? 0.85 : 1 },
          ]}
        >
          <Text style={[styles.welcomeButtonText, { color: themeColors.onPrimary }]}>Log in</Text>
        </Pressable>
        <Pressable
          onPress={() => go('Register')}
          accessibilityRole="button"
          style={({ pressed }) => [
            styles.welcomeButton,
            {
              backgroundColor: withAlpha(themeColors.text.primary, 0.08),
              opacity: pressed ? 0.85 : 1,
            },
          ]}
        >
          <Text style={[styles.welcomeButtonText, { color: themeColors.text.primary }]}>
            Create account
          </Text>
        </Pressable>
      </View>
    </View>
  );

  if (isChessGameActive) {
    const ChessGame = require('./ChessGame').default;
    return <ChessGame />;
  }

  return (
    <GlassBackground>
    <SafeAreaView style={styles.safe} edges={[]}>
      <StatusBar barStyle={isDarkMode ? 'light-content' : 'dark-content'} />
      <ScrollView
        style={styles.container}
        scrollEnabled={!isDragging}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={styles.scrollContent}
      >
        <View style={styles.header}>
          <Text
            style={[styles.title, { color: themeColors.text.primary }]}
            accessibilityRole="header"
          >
            Menu
          </Text>
          <Pressable
            onPress={() => openAiAgentWithVoice()}
            onLongPress={chooseAiVoiceLanguage}
            accessibilityRole="button"
            accessibilityLabel="Open AI Agent"
            accessibilityHint="Long press to choose the voice language"
            hitSlop={6}
            style={({ pressed }) => [
              styles.aiButton,
              { backgroundColor: tint, opacity: pressed ? 0.72 : 1 },
            ]}
          >
            <Icon name="psychology" size={20} color={themeColors.primary} />
            <Text style={[styles.aiButtonText, { color: themeColors.primary }]}>Ask AI</Text>
          </Pressable>
        </View>

        <View style={[styles.searchBar, card]}>
          <Icon name="search" size={20} color={themeColors.text.tertiary} />
          <VoiceTextInput
            value={query}
            onChangeText={setQuery}
            placeholder="Search the menu"
            placeholderTextColor={themeColors.text.tertiary}
            style={[styles.searchInput, { color: themeColors.text.primary }]}
            autoCapitalize="none"
            autoCorrect={false}
            returnKeyType="go"
            onSubmitEditing={() => results[0]?.onPress()}
            accessibilityLabel="Search the menu"
          />
          {query.length > 0 && (
            <Pressable
              onPress={() => setQuery('')}
              hitSlop={12}
              accessibilityRole="button"
              accessibilityLabel="Clear search"
            >
              <Icon name="close" size={20} color={themeColors.text.secondary} />
            </Pressable>
          )}
        </View>

        {searching ? (
          renderSearchResults()
        ) : (
          <>
            {user ? renderProfileCard() : renderWelcomeCard()}

            {recentTiles.length >= RECENT_MIN &&
              renderSection(
                'recent',
                'Recent',
                <View style={[styles.recentCard, card]}>
                  {recentTiles.map((tile) => (
                    <View key={tile.id} style={styles.recentCell}>
                      <MenuTile item={tile} compact />
                    </View>
                  ))}
                </View>,
              )}

            {/* Quick apps sit above "Web & Google", or last when that is left out. */}
            {sections.map((section) => (
              <React.Fragment key={section.id}>
                {section.id === 'internet' &&
                  quickTiles.length > 0 &&
                  renderSection('quick', 'Quick apps', renderGrid(quickTiles))}
                {renderSection(section.id, section.title, renderGrid(section.tiles, true))}
              </React.Fragment>
            ))}
            {!sections.some((section) => section.id === 'internet') &&
              quickTiles.length > 0 &&
              renderSection('quick', 'Quick apps', renderGrid(quickTiles))}

            <Text style={[styles.reorderHint, { color: themeColors.text.tertiary }]}>
              Hold a tile and drag it to move it.
            </Text>

            {comingSoonTiles.length > 0 && (
              <Pressable
                onPress={() => setShowComingSoon((open) => !open)}
                accessibilityRole="button"
                accessibilityState={{ expanded: showComingSoon }}
                style={({ pressed }) => [styles.moreToggle, { opacity: pressed ? 0.6 : 1 }]}
              >
                <Text style={[styles.moreToggleText, { color: themeColors.primary }]}>
                  {showComingSoon ? 'Hide coming soon' : `Coming soon (${comingSoonTiles.length})`}
                </Text>
                <Icon
                  name={showComingSoon ? 'expand-less' : 'expand-more'}
                  size={22}
                  color={themeColors.primary}
                />
              </Pressable>
            )}
            {showComingSoon && (
              <View style={styles.dimmed}>{renderGrid(comingSoonTiles, true)}</View>
            )}

            <View style={styles.rows}>
              <MenuRowGroup items={helpRows} />
              {user && (
                <MenuRowGroup
                  items={[
                    {
                      id: 'accounts',
                      label: others.length ? 'Switch account' : 'Add another account',
                      hint: others.length
                        ? others.map((a) => a.name).filter(Boolean).join(', ')
                        : 'Stay logged in to more than one',
                      faIcon: 'user-friends',
                      badge: unreadElsewhere,
                      onPress: openAccountSwitcher,
                    },
                    { id: 'logout', label: 'Log out', faIcon: 'sign-out-alt', danger: true, onPress: handleLogout },
                  ]}
                />
              )}
            </View>
          </>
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
    backgroundColor: 'transparent',
  },
  container: {
    flex: 1,
  },
  scrollContent: {
    paddingHorizontal: 14,
    paddingTop: 10,
    paddingBottom: 120,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 12,
    marginLeft: 2,
    gap: 12,
  },
  title: {
    flex: 1,
    fontSize: 28,
    fontWeight: '800',
    letterSpacing: -0.6,
  },
  aiButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    height: 38,
    paddingLeft: 11,
    paddingRight: 14,
    borderRadius: 19,
  },
  aiButtonText: {
    fontSize: 14,
    fontWeight: '700',
  },
  searchBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderWidth: 1,
    borderRadius: 16,
    paddingHorizontal: 12,
    minHeight: 48,
    marginBottom: 12,
  },
  searchInput: {
    flex: 1,
    fontSize: 15,
    paddingVertical: 8,
  },
  welcomeCard: {
    borderWidth: 1,
    borderRadius: 20,
    padding: 16,
  },
  welcomeIcon: {
    width: 40,
    height: 40,
    borderRadius: 13,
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
  welcomeButton: {
    flex: 1,
    minHeight: 46,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  welcomeButtonText: {
    fontWeight: '700',
    fontSize: 15,
  },
  profileCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    borderWidth: 1,
    borderRadius: 20,
    paddingVertical: 12,
    paddingHorizontal: 14,
  },
  profileAvatarRing: {
    width: 62,
    height: 62,
    borderRadius: 31,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  profileAvatarWrap: {
    width: 54,
    height: 54,
    borderRadius: 27,
    overflow: 'hidden',
  },
  avatar: {
    width: '100%',
    height: '100%',
  },
  avatarPlaceholder: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  profileBody: {
    flex: 1,
    minWidth: 0,
  },
  profileName: {
    fontSize: 18,
    fontWeight: '800',
    marginBottom: 2,
    textTransform: 'capitalize',
  },
  profileHint: {
    fontSize: 14,
  },
  section: {
    marginTop: 22,
  },
  sectionTitle: {
    marginBottom: 10,
    marginHorizontal: 2,
    fontSize: 16,
    fontWeight: '800',
    letterSpacing: -0.2,
  },
  recentCard: {
    flexDirection: 'row',
    borderWidth: 1,
    borderRadius: 20,
    paddingVertical: 12,
    paddingHorizontal: 6,
  },
  recentCell: {
    flex: 1,
    paddingHorizontal: 3,
  },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    margin: -TILE_GAP / 2,
  },
  gridCell: {
    padding: TILE_GAP / 2,
  },
  dimmed: {
    opacity: 0.7,
  },
  reorderHint: {
    marginTop: 16,
    fontSize: 13,
    textAlign: 'center',
  },
  moreToggle: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    minHeight: 48,
  },
  moreToggleText: {
    fontSize: 14,
    fontWeight: '700',
  },
  rows: {
    marginTop: 14,
    gap: 12,
  },
  emptySearch: {
    borderWidth: 1,
    borderRadius: 20,
    padding: 24,
    alignItems: 'center',
    marginTop: 12,
    gap: 6,
  },
  emptySearchTitle: {
    fontSize: 16,
    fontWeight: '700',
    marginTop: 4,
    textAlign: 'center',
  },
  emptySearchText: {
    fontSize: 14,
    textAlign: 'center',
  },
  emptySearchButton: {
    minHeight: 44,
    marginTop: 10,
    paddingHorizontal: 22,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptySearchButtonText: {
    fontSize: 14,
    fontWeight: '700',
  },
});

export default Menu;
