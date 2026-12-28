import React from 'react';
import {
  Alert,
  Animated,
  DeviceEventEmitter,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
  type AccessibilityState,
} from 'react-native';
import Icon from 'react-native-vector-icons/MaterialIcons';
import {
  useFocusEffect,
  useNavigation,
} from '@react-navigation/native';
import { useSelector } from 'react-redux';
import { useTheme } from '../contexts/ThemeContext';
import { useSocket } from '../contexts/SocketContext';
import {
  APP_HEADER_HEIGHT,
  useHeaderVisibility,
} from '../contexts/HeaderVisibilityContext';
import { RootState } from '../store';
import api from '../lib/api';
import { canOpenSearch, noPageOpensSearch, onSearchRequest, takeSearchRequest } from '../lib/appLinkSignals';
import { useConnectPlus } from '../hooks/useConnectPlus';
import { GAMES, GAME_IDS, gameOfInviteType } from '../lib/games';
import type { GameInvite } from '../lib/ludo/types';
import { GLASS_SIZE, glassPalette, withAlpha } from '../theme/glass';
import { useGlassBlurTarget } from './glass/GlassBlurTarget';
import GlassSurface from './glass/GlassSurface';
import { usePressScale } from './glass/motion';
import { ConnectGlyphView } from './icons/ConnectIcon';
import { CONNECT_ICONS } from './icons/connectIcons';
import AnimatedLogo from './AnimatedLogo';
import NotificationPanel from './header/NotificationPanel';
import { goBackInTab } from './header/goBackInTab';
import ProfileImage from './ProfileImage';
import SearchModal from './SearchModal';

interface FacebookHeaderProps {
  /** Set on inner pages: a back button and this title replace the logo. */
  title?: string;
  /** Tab whose screens (see withGlassBlur) the bar can blur on Android. */
  blurTab?: string;
  onOpenAIAgent?: () => void;
  onLongPressAIAgent?: () => void;
}

/** Sent when the logo is tapped on Home, which then scrolls back to the top. */
export const HOME_SCROLL_TOP_EVENT = 'home-scroll-to-top';

const IS_IOS = Platform.OS === 'ios';
// iOS 26 header (DESIGN.md §4): no full-width bar, floating glass pieces
// (a round back button or the logo, and a capsule that groups the actions)
// over a "scroll edge" fade that keeps content scrolling under readable.
const BAR_HEIGHT = GLASS_SIZE.bar;
const BAR_GAP = (APP_HEADER_HEIGHT - BAR_HEIGHT) / 2;
const EDGE_FADE = 34;

let LinearGradient: React.ComponentType<any> | null = null;
try {
  LinearGradient = require('expo-linear-gradient').LinearGradient;
} catch (_) {
  // The header just goes without its scroll-edge fade.
}

/** A 44pt header action that shrinks a little and lights up while pressed. */
function HeaderButton({
  label,
  hint,
  state,
  onPress,
  onLongPress,
  size = 40,
  children,
}: {
  label: string;
  hint?: string;
  state?: AccessibilityState;
  onPress?: () => void;
  onLongPress?: () => void;
  /** Diameter; 40 inside the action capsule, 48 as a piece of its own. */
  size?: number;
  children: React.ReactNode;
}) {
  const { isDarkMode } = useTheme();
  const press = usePressScale(0.88);
  return (
    <Pressable
      onPress={onPress}
      onLongPress={onLongPress}
      hitSlop={{ top: 4, bottom: 4 }}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={hint}
      accessibilityState={state}
      {...press.handlers}
    >
      {({ pressed }) => (
        <Animated.View
          style={[
            styles.button,
            { width: size, height: size, borderRadius: size / 2 },
            press.style,
            (pressed || state?.expanded) && {
              backgroundColor: glassPalette(isDarkMode).activeLens,
            },
          ]}
        >
          {children}
        </Animated.View>
      )}
    </Pressable>
  );
}

/** Whose notifications a header asked for just now, in this same redraw. */
let askingFor = '';

const FacebookHeader: React.FC<FacebookHeaderProps> = ({
  title,
  blurTab,
  onOpenAIAgent,
  onLongPressAIAgent,
}) => {
  const { colors: themeColors, isDarkMode } = useTheme();
  const blurTarget = useGlassBlurTarget(blurTab);
  const navigation = useNavigation();
  const { translateY, show: showHeader } = useHeaderVisibility();
  const myProfile = useSelector((state: RootState) => state.profile);
  const { isConnected, emit, on, off } = useSocket();
  const [notifications, setNotifications] = React.useState<any[]>([]);
  const [gameInvites, setGameInvites] = React.useState<GameInvite[]>([]);
  // Every tab keeps its own header mounted; only the visible logo animates.
  const [focused, setFocused] = React.useState(false);
  const [notifOpen, setNotifOpen] = React.useState(false);
  const [searchOpen, setSearchOpen] = React.useState(false);
  const [searchInitialQuery, setSearchInitialQuery] = React.useState('');
  const [unreadCount, setUnreadCount] = React.useState(0);
  const isConnectPlus = useConnectPlus(myProfile?._id);
  const badgeAnimation = React.useRef(new Animated.Value(1)).current;

  const onScreenRef = React.useRef(false);
  const openSearch = React.useCallback((query: string) => {
    setSearchInitialQuery(query);
    setSearchOpen(true);
  }, []);
  const openRequestedSearch = React.useCallback(() => {
    const query = takeSearchRequest();
    if (query) openSearch(query);
  }, [openSearch]);

  // All tabs share one scroll state: always start a tab with its header
  // showing, and never leave the panel open behind another tab.
  useFocusEffect(
    React.useCallback(() => {
      showHeader();
      setFocused(true);
      onScreenRef.current = true;
      const leave = canOpenSearch();
      openRequestedSearch();
      return () => {
        setNotifOpen(false);
        setFocused(false);
        onScreenRef.current = false;
        leave();
      };
    }, [showHeader, openRequestedSearch]),
  );
  React.useEffect(() => showHeader(), [title, showHeader]);

  React.useEffect(() => {
    // Only the header on screen: the other tabs would show theirs later on.
    // On a page without one, Home's.
    const hashtags = DeviceEventEmitter.addListener(
      'open-hashtag-search',
      (query: string) => {
        if (onScreenRef.current || (blurTab === 'Home' && noPageOpensSearch())) openSearch(query);
      },
    );
    const requests = onSearchRequest(() => {
      if (onScreenRef.current) openRequestedSearch();
    });
    return () => {
      hashtags.remove();
      requests.remove();
    };
  }, [blurTab, openRequestedSearch, openSearch]);

  const iconColor = themeColors.text.primary;

  const isMessageNotification = (notification: any) => {
    const type = String(
      notification?.type ||
        notification?.category ||
        notification?.kind ||
        notification?.meta?.type ||
        '',
    ).toLowerCase();

    return (
      type === 'message' ||
      type === 'new_message' ||
      type === 'message_received' ||
      type === 'received_message' ||
      type.includes('message')
    );
  };

  const shouldCountNotification = (notification: any) =>
    !isMessageNotification(notification);

  const notificationToInvite = React.useCallback((notification: any): GameInvite | null => {
    const type = String(notification?.type || notification?.data?.type || '').toLowerCase();
    const data = notification?.data || notification?.meta || {};
    const gameId = data.gameId || notification?.gameId;
    const inviterId =
      data.inviterId ||
      data.by ||
      notification?.fromUserId ||
      notification?.senderId ||
      notification?.userId;
    const game = gameOfInviteType(type);
    if (!game || !gameId || !inviterId) return null;
    return {
      game,
      gameId: String(gameId),
      by: String(inviterId),
      from: String(inviterId),
      name: data.name || notification?.title,
      avatar: data.avatar || notification?.icon,
      playerCount: Number(data.playerCount) || 4,
      slotIndex: Number.isInteger(Number(data.slotIndex)) ? Number(data.slotIndex) : 1,
      inviteId: data.inviteId || notification?._id,
    };
  }, []);

  const resolveInviteNotification = React.useCallback(
    async (invite: GameInvite) => {
      if (!invite.gameId) return;
      try {
        await api.post(`/notification/resolve-${invite.game || 'ludo'}-invite`, {
          gameId: invite.gameId,
          inviterId: invite.by || invite.from,
        });
      } catch (error) {
        console.warn('Unable to resolve game invite notification:', error);
      }
    },
    [],
  );

  const acceptInvite = React.useCallback(
    (invite: GameInvite) => {
      if (!invite.gameId) return;
      setGameInvites((prev) =>
        prev.filter((item) => item.inviteId !== invite.inviteId && item.gameId !== invite.gameId),
      );
      // Each game has its own screen; it takes the seat on arrival. Only Ludo has
      // more than one seat to choose from.
      const game = invite.game || 'ludo';
      (navigation as any).navigate('Menu', {
        screen: GAMES[game].screen,
        params: {
          gameId: invite.gameId,
          acceptInvite: game === 'ludo' ? { slotIndex: invite.slotIndex } : true,
        },
      });
      void resolveInviteNotification(invite);
    },
    [navigation, resolveInviteNotification],
  );

  const rejectInvite = React.useCallback(
    (invite: GameInvite) => {
      if (!invite.gameId) return;
      setGameInvites((prev) =>
        prev.filter((item) => item.inviteId !== invite.inviteId && item.gameId !== invite.gameId),
      );
      emit(`${invite.game || 'ludo'}:invites:dismiss`, {
        gameId: invite.gameId,
        by: invite.by || invite.from,
      });
      void resolveInviteNotification(invite);
    },
    [emit, resolveInviteNotification],
  );

  const OBJECT_ID = /([a-f0-9]{24})/i;
  const extractId = (value: any): string => {
    if (value == null || value === '') return '';
    if (typeof value === 'object' && value._id != null) return String(value._id);
    const match = String(value).match(OBJECT_ID);
    return match ? match[1] : '';
  };

  const markNotificationAsRead = (notificationId: string) => {
    const target = notifications.find(notif => notif._id === notificationId);
    if (!target || target.isSeen) return;
    setNotifications(prev =>
      prev.map(notif =>
        notif._id === notificationId ? { ...notif, isSeen: true } : notif,
      ),
    );
    if (shouldCountNotification(target)) {
      setUnreadCount(prev => Math.max(0, prev - 1));
    }
    api.post('/notification/view', { notificationId }).catch(err =>
      console.warn('Failed to mark notification read', err),
    );
  };

  const markAllNotificationsRead = () => {
    if (!myProfile?._id) return;
    setNotifications(prev => prev.map(notif => ({ ...notif, isSeen: true })));
    setUnreadCount(0);
    api.post('/notification/viewall', { profile: myProfile._id }).catch(err =>
      console.warn('Failed to mark all notifications read', err),
    );
  };

  const deleteNotification = (notification: any) => {
    setNotifications(prev => prev.filter(n => n._id !== notification._id));
    if (!notification.isSeen && shouldCountNotification(notification)) {
      setUnreadCount(prev => Math.max(0, prev - 1));
    }
    api
      .post('/notification/delete', { notificationId: notification._id })
      .catch(err => console.warn('Failed to delete notification', err));
  };

  const showNotificationOptions = (notification: any) => {
    Alert.alert('Notification', String(notification.text || ''), [
      { text: 'Cancel', style: 'cancel' },
      ...(notification.isSeen
        ? []
        : [
            {
              text: 'Mark as read',
              onPress: () => markNotificationAsRead(notification._id),
            },
          ]),
      {
        text: 'Delete',
        style: 'destructive' as const,
        onPress: () => deleteNotification(notification),
      },
    ]);
  };

  const closeNotifications = () => setNotifOpen(false);

  /** Same targets as the web's getNotificationLink, mapped to app screens. */
  const handleNotificationPress = (notification: any) => {
    markNotificationAsRead(notification._id);

    const type = String(notification.type || '');
    const data =
      notification.data && typeof notification.data === 'object'
        ? notification.data
        : {};
    const link = String(notification.link || '');
    const postId =
      extractId(data.postId) ||
      (link.startsWith('/post/') ? extractId(link) : '');
    const senderId = data.senderId ? String(data.senderId) : '';
    const game = gameOfInviteType(type);
    const nav = navigation as any;
    try {
      if (type === 'message') {
        closeNotifications();
        nav.navigate('Message', { screen: 'MessageList' });
      } else if (game) {
        closeNotifications();
        nav.navigate('Menu', {
          screen: GAMES[game].screen,
          params: { gameId: data.gameId || notification.gameId || null },
        });
      } else if (postId && type !== 'storyComment' && type !== 'storyReact') {
        closeNotifications();
        nav.navigate('Home', { screen: 'SinglePost', params: { postId } });
      } else if (
        (type === 'connectReq' || type === 'connectReqAccept') &&
        senderId
      ) {
        closeNotifications();
        nav.navigate('Home', {
          screen: 'ConnectProfile',
          params: { connectId: senderId },
        });
      } else if (type === 'storyComment' || type === 'storyReact') {
        closeNotifications();
        nav.navigate('Home', { screen: 'HomeMain' });
      }
    } catch (err) {
      console.warn('Failed to navigate for notification', err);
    }
  };

  const clearAllNotifications = () => {
    Alert.alert('Clear notifications', 'Delete all notifications?', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete all',
        style: 'destructive',
        onPress: () => {
          setNotifications([]);
          gameInvites.forEach((invite) => {
            emit(`${invite.game || 'ludo'}:invites:dismiss`, {
              gameId: invite.gameId,
              by: invite.by || invite.from,
            });
            void resolveInviteNotification(invite);
          });
          setGameInvites([]);
          setUnreadCount(0);
          if (myProfile?._id) {
            api
              .post('/notification/deleteall', { profile: myProfile._id })
              .catch(err => console.warn('Failed to delete notifications', err));
          }
        },
      },
    ]);
  };

  const handleBack = () => goBackInTab(navigation);

  const handleLogoPress = () => {
    const nav = navigation as any;
    const tabs = nav.getState?.();
    if (tabs?.routes?.[tabs.index]?.name === 'Home') {
      DeviceEventEmitter.emit(HOME_SCROLL_TOP_EVENT);
      return;
    }
    nav.navigate('Home', { screen: 'HomeMain' });
  };

  const handleProfilePress = () => {
    (navigation as any).navigate('Menu', { screen: 'MyProfile' });
  };

  React.useEffect(() => {
    if (!myProfile?._id || !isConnected) return;
    // Every tab's header hears the one answer. On a reconnect, common on
    // mobile data, each of them used to ask for the whole list at once.
    if (askingFor !== myProfile._id) {
      askingFor = myProfile._id;
      void Promise.resolve().then(() => {
        askingFor = '';
      });
      emit('fetchNotifications', myProfile._id);
      GAME_IDS.forEach((game) => emit(`${game}:invites:get`, {}));
    }

    const inviteHandlers = GAME_IDS.map((game) => ({
      game,
      onInvite: (invite: GameInvite) => {
        if (!invite?.gameId) return;
        setGameInvites((prev) => [
          { ...invite, game },
          ...prev.filter((item) => item.inviteId !== invite.inviteId && item.gameId !== invite.gameId),
        ]);
      },
      // The server's list of one game; the other games' invitations stay.
      onInvites: (data: { invites?: GameInvite[] }) => {
        const list = (Array.isArray(data?.invites) ? data.invites : []).map((invite) => ({ ...invite, game }));
        setGameInvites((prev) => [...list, ...prev.filter((item) => (item.game || 'ludo') !== game)]);
      },
    }));

    const handleOld = (data: any[]) => {
      // Copy first: every mounted header gets this same array from the socket.
      const reversedData = Array.isArray(data) ? [...data].reverse() : [];
      setNotifications(reversedData);
      setGameInvites(
        reversedData
          .map(notificationToInvite)
          .filter((invite): invite is GameInvite => Boolean(invite)),
      );
      const unread = reversedData.filter(
        n => shouldCountNotification(n) && !n.isSeen,
      ).length;
      setUnreadCount(unread);
    };
    const handleNew = (data: any) => {
      setNotifications(prev => [data, ...prev]);
      const gameInvite = notificationToInvite(data);
      if (gameInvite) {
        setGameInvites((prev) => [
          gameInvite,
          ...prev.filter((item) => item.gameId !== gameInvite.gameId),
        ]);
      }
      if (shouldCountNotification(data)) {
        setUnreadCount(prev => prev + 1);
      }

      // Animate badge when new notification arrives
      Animated.sequence([
        Animated.timing(badgeAnimation, {
          toValue: 1.3,
          duration: 150,
          useNativeDriver: true,
        }),
        Animated.timing(badgeAnimation, {
          toValue: 1,
          duration: 150,
          useNativeDriver: true,
        }),
      ]).start();
    };
    on('oldNotifications', handleOld);
    on('newNotification', handleNew);
    inviteHandlers.forEach(({ game, onInvite, onInvites }) => {
      on(`${game}:invite`, onInvite);
      on(`${game}:invites`, onInvites);
    });
    return () => {
      off('oldNotifications', handleOld);
      off('newNotification', handleNew);
      inviteHandlers.forEach(({ game, onInvite, onInvites }) => {
        off(`${game}:invite`, onInvite);
        off(`${game}:invites`, onInvites);
      });
    };
  }, [myProfile?._id, isConnected, emit, on, off, notificationToInvite]);

  const badgeCount = unreadCount + gameInvites.length;
  const palette = glassPalette(isDarkMode);
  const pageColor = themeColors.background.primary;
  // One look for every floating piece; Android 12+ blurs the screen behind.
  const pieceProps = {
    variant: 'bar' as const,
    rim: true,
    shadow: 'high' as const,
    tintColor: blurTarget && !IS_IOS ? palette.barTintAndroid : IS_IOS ? palette.barTint : undefined,
    fallbackColor: palette.barSolid,
    blurTarget,
  };

  return (
    <Animated.View
      pointerEvents="box-none"
      style={[styles.container, { transform: [{ translateY }] }]}
    >
      {LinearGradient ? (
        // The scroll edge: page colour fading out, so what scrolls under the
        // floating pieces never fights with them.
        <LinearGradient
          pointerEvents="none"
          colors={[
            withAlpha(pageColor, 0.94),
            withAlpha(pageColor, 0.72),
            withAlpha(pageColor, 0),
          ]}
          locations={[0, 0.55, 1]}
          style={styles.edge}
        />
      ) : null}
      <View pointerEvents="box-none" style={styles.row}>
        {title ? (
          <View pointerEvents="box-none" style={styles.leading}>
            <GlassSurface {...pieceProps} style={styles.circle}>
              <HeaderButton label="Go back" onPress={handleBack} size={BAR_HEIGHT}>
                <ConnectGlyphView
                  icon={CONNECT_ICONS['chevron-left']}
                  size={24}
                  color={iconColor}
                  tint={0}
                />
              </HeaderButton>
            </GlassSurface>
            <Text
              numberOfLines={1}
              accessibilityRole="header"
              style={[
                styles.title,
                {
                  color: themeColors.text.primary,
                  textShadowColor: withAlpha(pageColor, 0.9),
                },
              ]}
            >
              {title}
            </Text>
          </View>
        ) : (
          <View pointerEvents="box-none" style={styles.leading}>
            <Pressable
              style={({ pressed }) => [pressed && styles.pressed]}
              onPress={handleLogoPress}
              accessibilityRole="button"
              accessibilityLabel="Connect, go to the top of Home"
            >
              <GlassSurface {...pieceProps} style={styles.circle}>
                <AnimatedLogo size={44} active={focused} />
              </GlassSurface>
            </Pressable>
          </View>
        )}
        <GlassSurface {...pieceProps} style={styles.capsule}>
          <HeaderButton label="Search" onPress={() => setSearchOpen(true)}>
            <Icon name="search" size={23} color={iconColor} />
          </HeaderButton>
          <HeaderButton
            label="Open AI Agent"
            hint="Hold to talk"
            onPress={onOpenAIAgent}
            onLongPress={onLongPressAIAgent}
          >
            <Icon name="auto-awesome" size={21} color={themeColors.primary} />
          </HeaderButton>
          <HeaderButton
            label={
              badgeCount > 0
                ? `Notifications, ${badgeCount} unread`
                : 'Notifications'
            }
            state={{ expanded: notifOpen }}
            onPress={() => setNotifOpen(true)}
          >
            <Icon
              name={badgeCount > 0 ? 'notifications' : 'notifications-none'}
              size={23}
              color={iconColor}
            />
            {badgeCount > 0 ? (
              <Animated.View
                style={[
                  styles.badge,
                  {
                    borderColor: palette.barSolid,
                    transform: [{ scale: badgeAnimation }],
                  },
                ]}
              >
                <Text style={styles.badgeText}>
                  {badgeCount > 99 ? '99+' : badgeCount}
                </Text>
              </Animated.View>
            ) : null}
          </HeaderButton>
          <HeaderButton
            label={
              isConnectPlus ? 'Your profile, Connect Plus active' : 'Your profile'
            }
            onPress={handleProfilePress}
          >
            <ProfileImage
              uri={myProfile?.profilePic}
              pixelSize={96}
              style={[
                styles.avatar,
                {
                  borderColor: isConnectPlus
                    ? CONNECT_PLUS_COLOR
                    : withAlpha(themeColors.text.primary, 0.18),
                },
              ]}
            />
            {isConnectPlus ? (
              <View style={[styles.plusBadge, { borderColor: palette.barSolid }]}>
                <Icon name="star" size={9} color="#062D3B" />
              </View>
            ) : null}
          </HeaderButton>
        </GlassSurface>
      </View>
      <NotificationPanel
        visible={notifOpen}
        notifications={notifications}
        gameInvites={gameInvites}
        onClose={closeNotifications}
        onOpen={handleNotificationPress}
        onMore={showNotificationOptions}
        onMarkAllRead={markAllNotificationsRead}
        onClearAll={clearAllNotifications}
        onAcceptInvite={invite => {
          closeNotifications();
          acceptInvite(invite);
        }}
        onRejectInvite={rejectInvite}
      />
      <SearchModal
        visible={searchOpen}
        initialQuery={searchInitialQuery}
        onClose={() => setSearchOpen(false)}
        onOpenNotifications={() => setNotifOpen(true)}
        onOpenAIAgent={onOpenAIAgent}
        onOpenAIVoice={onLongPressAIAgent}
      />
    </Animated.View>
  );
};

const CONNECT_PLUS_COLOR = '#12C8EA';

const styles = StyleSheet.create({
  container: {
    height: APP_HEADER_HEIGHT,
    paddingVertical: BAR_GAP,
    // Lines up with the floating tab bar below.
    paddingHorizontal: GLASS_SIZE.tabBarSide,
  },
  edge: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: 0,
    height: APP_HEADER_HEIGHT + EDGE_FADE,
  },
  row: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  leading: {
    flex: 1,
    minWidth: 0,
    height: '100%',
    flexDirection: 'row',
    alignItems: 'center',
  },
  circle: {
    width: BAR_HEIGHT,
    height: BAR_HEIGHT,
    borderRadius: BAR_HEIGHT / 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  capsule: {
    flexDirection: 'row',
    alignItems: 'center',
    height: BAR_HEIGHT,
    borderRadius: BAR_HEIGHT / 2,
    paddingHorizontal: 4,
    gap: 2,
  },
  pressed: { opacity: 0.7 },
  title: {
    flexShrink: 1,
    marginLeft: 10,
    fontSize: 19,
    fontWeight: '700',
    letterSpacing: -0.4,
    textShadowOffset: { width: 0, height: 0 },
    textShadowRadius: 8,
  },
  button: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatar: {
    width: 32,
    height: 32,
    borderRadius: 16,
    borderWidth: 1.5,
  },
  badge: {
    position: 'absolute',
    top: 0,
    right: -1,
    minWidth: 20,
    height: 20,
    borderRadius: 10,
    borderWidth: 2,
    paddingHorizontal: 4,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#E5323B',
  },
  badgeText: {
    color: '#FFFFFF',
    fontSize: 10,
    fontWeight: '800',
    lineHeight: 12,
    textAlign: 'center',
  },
  plusBadge: {
    position: 'absolute',
    right: 1,
    bottom: 1,
    width: 15,
    height: 15,
    borderRadius: 8,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: CONNECT_PLUS_COLOR,
  },
});

export default FacebookHeader;
