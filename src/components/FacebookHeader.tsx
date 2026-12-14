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
  useWindowDimensions,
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
import type { LudoInvite } from '../lib/ludo/types';
import { glassPalette, glassShadow, withAlpha } from '../theme/glass';
import { useGlassBlurTarget } from './glass/GlassBlurTarget';
import GlassSurface, { useGlassMode } from './glass/GlassSurface';
import { usePressScale } from './glass/motion';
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
const BAR_HEIGHT = 48;
const BAR_GAP = (APP_HEADER_HEIGHT - BAR_HEIGHT) / 2;

let LinearGradient: React.ComponentType<any> | null = null;
try {
  LinearGradient = require('expo-linear-gradient').LinearGradient;
} catch (_) {
  // The bar just goes without its sheen.
}

/** A 44pt header action that shrinks a little and lights up while pressed. */
function HeaderButton({
  label,
  hint,
  state,
  onPress,
  onLongPress,
  children,
}: {
  label: string;
  hint?: string;
  state?: AccessibilityState;
  onPress?: () => void;
  onLongPress?: () => void;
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

const FacebookHeader: React.FC<FacebookHeaderProps> = ({
  title,
  blurTab,
  onOpenAIAgent,
  onLongPressAIAgent,
}) => {
  const { colors: themeColors, isDarkMode } = useTheme();
  const blurTarget = useGlassBlurTarget(blurTab);
  const glassMode = useGlassMode(Boolean(blurTarget));
  const isNarrow = useWindowDimensions().width < 350;
  const navigation = useNavigation();
  const { translateY, show: showHeader } = useHeaderVisibility();
  const myProfile = useSelector((state: RootState) => state.profile);
  const { isConnected, emit, on, off } = useSocket();
  const [notifications, setNotifications] = React.useState<any[]>([]);
  const [ludoInvites, setLudoInvites] = React.useState<LudoInvite[]>([]);
  // Every tab keeps its own header mounted; only the visible logo animates.
  const [focused, setFocused] = React.useState(false);
  const [notifOpen, setNotifOpen] = React.useState(false);
  const [searchOpen, setSearchOpen] = React.useState(false);
  const [searchInitialQuery, setSearchInitialQuery] = React.useState('');
  const [unreadCount, setUnreadCount] = React.useState(0);
  const [isConnectPlus, setIsConnectPlus] = React.useState(false);
  const badgeAnimation = React.useRef(new Animated.Value(1)).current;

  const loadSubscription = React.useCallback(async () => {
    api.get('/wallet')
      .then((response) => {
        const wallet = response.data;
        const active = wallet?.connectPlusActive === true ||
          (wallet?.subscriptionStatus === 'active' &&
            Boolean(wallet.subscriptionExpiresAt) &&
            new Date(wallet.subscriptionExpiresAt).getTime() > Date.now());
        setIsConnectPlus(active);
      })
      .catch((error) => {
        setIsConnectPlus(false);
        console.warn('Unable to load Connect+ status:', error);
      });
  }, []);

  useFocusEffect(
    React.useCallback(() => {
      void loadSubscription();
    }, [loadSubscription]),
  );

  // All tabs share one scroll state: always start a tab with its header
  // showing, and never leave the panel open behind another tab.
  useFocusEffect(
    React.useCallback(() => {
      showHeader();
      setFocused(true);
      return () => {
        setNotifOpen(false);
        setFocused(false);
      };
    }, [showHeader]),
  );
  React.useEffect(() => showHeader(), [title, showHeader]);

  React.useEffect(() => {
    let mounted = true;
    const refresh = () => {
      if (mounted) void loadSubscription();
    };
    const interval = setInterval(refresh, 60000);
    return () => {
      mounted = false;
      clearInterval(interval);
    };
  }, [loadSubscription]);

  React.useEffect(() => {
    const subscription = DeviceEventEmitter.addListener(
      'open-hashtag-search',
      (query: string) => {
        setSearchInitialQuery(query);
        setSearchOpen(true);
      },
    );
    return () => subscription.remove();
  }, []);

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

  const notificationToLudoInvite = React.useCallback((notification: any): LudoInvite | null => {
    const type = String(notification?.type || notification?.data?.type || '').toLowerCase();
    const data = notification?.data || notification?.meta || {};
    const gameId = data.gameId || notification?.gameId;
    const inviterId =
      data.inviterId ||
      data.by ||
      notification?.fromUserId ||
      notification?.senderId ||
      notification?.userId;
    if (type !== 'ludo_invite' || !gameId || !inviterId) return null;
    return {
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

  const resolveLudoInviteNotification = React.useCallback(
    async (invite: LudoInvite) => {
      if (!invite.gameId) return;
      try {
        await api.post('/notification/resolve-ludo-invite', {
          gameId: invite.gameId,
          inviterId: invite.by || invite.from,
        });
      } catch (error) {
        console.warn('Unable to resolve Ludo invite notification:', error);
      }
    },
    [],
  );

  const acceptLudoInvite = React.useCallback(
    (invite: LudoInvite) => {
      if (!invite.gameId) return;
      setLudoInvites((prev) =>
        prev.filter((item) => item.inviteId !== invite.inviteId && item.gameId !== invite.gameId),
      );
      // Each game has its own Ludo screen; it takes the seat on arrival.
      (navigation as any).navigate('Menu', {
        screen: 'LudoGame',
        params: { gameId: invite.gameId, acceptInvite: { slotIndex: invite.slotIndex } },
      });
      void resolveLudoInviteNotification(invite);
    },
    [navigation, resolveLudoInviteNotification],
  );

  const rejectLudoInvite = React.useCallback(
    (invite: LudoInvite) => {
      if (!invite.gameId) return;
      setLudoInvites((prev) =>
        prev.filter((item) => item.inviteId !== invite.inviteId && item.gameId !== invite.gameId),
      );
      emit('ludo:invites:dismiss', {
        gameId: invite.gameId,
        by: invite.by || invite.from,
      });
      void resolveLudoInviteNotification(invite);
    },
    [emit, resolveLudoInviteNotification],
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
    const nav = navigation as any;
    try {
      if (type === 'message') {
        closeNotifications();
        nav.navigate('Message', { screen: 'MessageList' });
      } else if (type === 'ludo_invite') {
        closeNotifications();
        nav.navigate('Menu', {
          screen: 'LudoGame',
          params: { gameId: data.gameId || notification.gameId || null },
        });
      } else if (type === 'chess_invite') {
        closeNotifications();
        nav.navigate('Menu', { screen: 'MenuHome' });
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
          ludoInvites.forEach((invite) => {
            emit('ludo:invites:dismiss', {
              gameId: invite.gameId,
              by: invite.by || invite.from,
            });
            void resolveLudoInviteNotification(invite);
          });
          setLudoInvites([]);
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
    emit('fetchNotifications', myProfile._id);
    emit('ludo:invites:get', {});

    const handleLudoInvite = (invite: LudoInvite) => {
      if (!invite?.gameId) return;
      setLudoInvites((prev) => {
        const withoutExisting = prev.filter(
          (item) => item.inviteId !== invite.inviteId && item.gameId !== invite.gameId,
        );
        return [invite, ...withoutExisting];
      });
    };
    const handleLudoInvites = (data: { invites?: LudoInvite[] }) => {
      setLudoInvites(Array.isArray(data?.invites) ? data.invites : []);
    };

    const handleOld = (data: any[]) => {
      // Copy first: every mounted header gets this same array from the socket.
      const reversedData = Array.isArray(data) ? [...data].reverse() : [];
      setNotifications(reversedData);
      setLudoInvites(
        reversedData
          .map(notificationToLudoInvite)
          .filter((invite): invite is LudoInvite => Boolean(invite)),
      );
      const unread = reversedData.filter(
        n => shouldCountNotification(n) && !n.isSeen,
      ).length;
      setUnreadCount(unread);
    };
    const handleNew = (data: any) => {
      setNotifications(prev => [data, ...prev]);
      const ludoInvite = notificationToLudoInvite(data);
      if (ludoInvite) {
        setLudoInvites((prev) => [
          ludoInvite,
          ...prev.filter((item) => item.gameId !== ludoInvite.gameId),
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
    on('ludo:invite', handleLudoInvite);
    on('ludo:invites', handleLudoInvites);
    return () => {
      off('oldNotifications', handleOld);
      off('newNotification', handleNew);
      off('ludo:invite', handleLudoInvite);
      off('ludo:invites', handleLudoInvites);
    };
  }, [myProfile?._id, isConnected, emit, on, off, notificationToLudoInvite]);

  const badgeCount = unreadCount + ludoInvites.length;
  const palette = glassPalette(isDarkMode);

  return (
    <Animated.View
      pointerEvents="box-none"
      style={[styles.container, { transform: [{ translateY }] }]}
    >
      {LinearGradient && glassMode === 'solid' ? (
        // Softens whatever scrolls through the gap around the bar. Real
        // glass goes without: it needs the content behind it.
        <LinearGradient
          pointerEvents="none"
          colors={[
            withAlpha(themeColors.background.primary, 0.9),
            withAlpha(themeColors.background.primary, 0),
          ]}
          style={StyleSheet.absoluteFill}
        />
      ) : null}
      <View style={[styles.barShadow, IS_IOS && glassShadow(isDarkMode, 'high')]}>
        <GlassSurface
          variant="bar"
          bordered
          highlight
          tintColor={
            glassMode === 'solid'
              ? undefined
              : IS_IOS
                ? palette.barTint
                : palette.barTintAndroid
          }
          fallbackColor={palette.barSolid}
          blurTarget={blurTarget}
          // Android shadows need an opaque view, so only the solid bar has one.
          style={[
            styles.bar,
            !IS_IOS && glassMode === 'solid' && glassShadow(isDarkMode, 'high'),
          ]}
        >
          {LinearGradient && glassMode !== 'liquid' ? (
            <LinearGradient
              pointerEvents="none"
              colors={
                glassMode === 'solid'
                  ? palette.barSheen
                  : palette.barSheenGlass
              }
              locations={[0, 0.5, 1]}
              style={[StyleSheet.absoluteFill, styles.sheen]}
            />
          ) : null}
          {title ? (
            <View style={styles.leading}>
              <HeaderButton label="Go back" onPress={handleBack}>
                <Icon name="arrow-back" size={23} color={iconColor} />
              </HeaderButton>
              <Text
                numberOfLines={1}
                accessibilityRole="header"
                style={[styles.title, { color: themeColors.text.primary }]}
              >
                {title}
              </Text>
            </View>
          ) : (
            <Pressable
              style={({ pressed }) => [
                styles.leading,
                styles.brand,
                pressed && styles.pressed,
              ]}
              onPress={handleLogoPress}
              accessibilityRole="button"
              accessibilityLabel="Connect, go to the top of Home"
            >
              <AnimatedLogo size={38} active={focused} />
              <Text
                numberOfLines={1}
                style={[
                  styles.wordmark,
                  isNarrow && styles.wordmarkNarrow,
                  { color: themeColors.primary },
                ]}
              >
                Connect
              </Text>
            </Pressable>
          )}
          <HeaderButton label="Search" onPress={() => setSearchOpen(true)}>
            <Icon name="search" size={24} color={iconColor} />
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
              size={24}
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
                <Icon name="star" size={9} color="#3A2A00" />
              </View>
            ) : null}
          </HeaderButton>
        </GlassSurface>
      </View>
      <NotificationPanel
        visible={notifOpen}
        notifications={notifications}
        ludoInvites={ludoInvites}
        onClose={closeNotifications}
        onOpen={handleNotificationPress}
        onMore={showNotificationOptions}
        onMarkAllRead={markAllNotificationsRead}
        onClearAll={clearAllNotifications}
        onAcceptInvite={invite => {
          closeNotifications();
          acceptLudoInvite(invite);
        }}
        onRejectInvite={rejectLudoInvite}
      />
      <SearchModal
        visible={searchOpen}
        initialQuery={searchInitialQuery}
        onClose={() => setSearchOpen(false)}
      />
    </Animated.View>
  );
};

const CONNECT_PLUS_COLOR = '#F5B301';

const styles = StyleSheet.create({
  container: {
    height: APP_HEADER_HEIGHT,
    paddingVertical: BAR_GAP,
    // Lines up with the floating tab bar below.
    paddingHorizontal: IS_IOS ? 14 : 12,
  },
  barShadow: { borderRadius: BAR_HEIGHT / 2 },
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    height: BAR_HEIGHT,
    borderRadius: BAR_HEIGHT / 2,
    paddingLeft: 5,
    paddingRight: 4,
  },
  sheen: { borderRadius: BAR_HEIGHT / 2 },
  leading: {
    flex: 1,
    minWidth: 0,
    height: '100%',
    flexDirection: 'row',
    alignItems: 'center',
  },
  brand: { gap: 7 },
  pressed: { opacity: 0.7 },
  wordmark: {
    flexShrink: 1,
    fontSize: 22,
    fontWeight: '800',
    letterSpacing: -0.4,
  },
  wordmarkNarrow: { fontSize: 17 },
  title: {
    flexShrink: 1,
    marginLeft: 2,
    fontSize: 18,
    fontWeight: '700',
    letterSpacing: -0.2,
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
