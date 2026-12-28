import React from 'react';
import {
  Animated,
  FlatList,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
  useWindowDimensions,
} from 'react-native';
import moment from 'moment';
import Icon from 'react-native-vector-icons/MaterialIcons';
import { useTheme } from '../../contexts/ThemeContext';
import { APP_HEADER_HEIGHT } from '../../contexts/HeaderVisibilityContext';
import { GAMES } from '../../lib/games';
import type { GameInvite } from '../../lib/ludo/types';
import { GLASS_RADIUS, glassElevation, glassPalette, glassShadow, withAlpha } from '../../theme/glass';
import GlassSurface from '../glass/GlassSurface';
import { useSheetSpring } from '../glass/motion';
import ProfileImage from '../ProfileImage';
import Modal, { useRealSafeAreaInsets } from '../SystemBarsModal';
import { ReactIcon } from '../post/ReactIcons';
import { isFresh } from '../../lib/motion';
import { getNotificationInfo } from './notificationInfo';

const gameOf = (invite: GameInvite) => GAMES[invite.game || 'ludo'];

// New reactions near the top bounce once as the panel opens, not again for a while.
const bounceOnOpen = (item: any, index: number) =>
  isFresh(`notif:${item?._id || index}`, !item?.isSeen && index < 6) ? 1 : 0;

type Props = {
  visible: boolean;
  notifications: any[];
  gameInvites: GameInvite[];
  onClose: () => void;
  onOpen: (notification: any) => void;
  /** The "more" button and a long press: mark read / delete. */
  onMore: (notification: any) => void;
  onMarkAllRead: () => void;
  onClearAll: () => void;
  onAcceptInvite: (invite: GameInvite) => void;
  onRejectInvite: (invite: GameInvite) => void;
};

/**
 * The notification list that drops from the app header. It is a modal, so a
 * tap outside and the Android back button close it, and the list scrolls
 * (Android sends no scroll touches to a view outside its parent's bounds).
 */
export default function NotificationPanel({
  visible,
  notifications,
  gameInvites,
  onClose,
  onOpen,
  onMore,
  onMarkAllRead,
  onClearAll,
  onAcceptInvite,
  onRejectInvite,
}: Props) {
  const { colors, isDarkMode } = useTheme();
  const palette = glassPalette(isDarkMode);
  const insets = useRealSafeAreaInsets();
  const window = useWindowDimensions();
  const spring = useSheetSpring(visible, -14);
  const [unreadOnly, setUnreadOnly] = React.useState(false);

  const unread = notifications.filter(item => !item.isSeen).length;
  const shown = unreadOnly ? notifications.filter(item => !item.isSeen) : notifications;
  const faint = withAlpha(colors.text.primary, 0.06);

  const renderInvite = (invite: GameInvite) => (
    <View
      key={invite.inviteId || `${invite.gameId}-${invite.by || invite.from}`}
      style={[styles.row, { backgroundColor: withAlpha(colors.primary, 0.08) }]}
    >
      <View style={[styles.avatar, styles.center, { backgroundColor: withAlpha(colors.primary, 0.16) }]}>
        <Icon name={gameOf(invite).icon} size={22} color={colors.primary} />
      </View>
      <View style={styles.rowBody}>
        <Text style={[styles.rowText, styles.rowTextUnread, { color: colors.text.primary }]}>
          {invite.name || 'A connect'} invited you to play {gameOf(invite).name}
        </Text>
        <View style={styles.inviteActions}>
          <TouchableOpacity
            onPress={() => onAcceptInvite(invite)}
            style={[styles.inviteButton, { backgroundColor: colors.primary }]}
            accessibilityRole="button"
            accessibilityLabel={`Accept ${gameOf(invite).name} invitation`}
          >
            <Text style={[styles.inviteButtonText, { color: isDarkMode ? '#04222B' : '#FFFFFF' }]}>
              Accept
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            onPress={() => onRejectInvite(invite)}
            style={[styles.inviteButton, { backgroundColor: faint }]}
            accessibilityRole="button"
            accessibilityLabel={`Reject ${gameOf(invite).name} invitation`}
          >
            <Text style={[styles.inviteButtonText, { color: colors.text.primary }]}>Reject</Text>
          </TouchableOpacity>
        </View>
      </View>
    </View>
  );

  const renderItem = ({ item, index }: { item: any; index: number }) => {
    const burst = bounceOnOpen(item, index);
    const info = getNotificationInfo(item);
    return (
      <Pressable
        onPress={() => onOpen(item)}
        onLongPress={() => onMore(item)}
        accessibilityRole="button"
        accessibilityLabel={`${item.isSeen ? '' : 'Unread. '}${item.text || 'Notification'}`}
        style={({ pressed }) => [
          styles.row,
          !item.isSeen && { backgroundColor: withAlpha(colors.primary, 0.08) },
          pressed && { backgroundColor: faint },
        ]}
      >
        <View>
          {info.avatar ? (
            <ProfileImage uri={info.avatar} pixelSize={96} style={styles.avatar} />
          ) : (
            <View style={[styles.avatar, styles.center, { backgroundColor: withAlpha(colors.primary, 0.16) }]}>
              {info.react ? (
                <ReactIcon type={info.react} size={26} burst={burst} />
              ) : (
                <Icon name={info.icon} size={22} color={colors.primary} />
              )}
            </View>
          )}
          {info.avatar ? (
            <View
              style={[
                styles.typeBadge,
                styles.center,
                {
                  backgroundColor: info.react ? colors.surface.elevated : info.color,
                  borderColor: colors.surface.elevated,
                },
              ]}
            >
              {info.react ? (
                <ReactIcon type={info.react} size={18} burst={burst} />
              ) : (
                <Icon name={info.icon} size={11} color="#FFFFFF" />
              )}
            </View>
          ) : null}
        </View>
        <View style={styles.rowBody}>
          <Text
            numberOfLines={2}
            style={[
              styles.rowText,
              !item.isSeen && styles.rowTextUnread,
              { color: colors.text.primary },
            ]}
          >
            {item.text}
          </Text>
          <Text
            numberOfLines={1}
            style={[styles.rowTime, { color: item.isSeen ? colors.text.secondary : colors.primary }]}
          >
            {moment(item.timestamp || item.createdAt).fromNow()} · {info.label}
          </Text>
        </View>
        {!item.isSeen ? <View style={[styles.unreadDot, { backgroundColor: colors.primary }]} /> : null}
        <TouchableOpacity
          onPress={() => onMore(item)}
          style={[styles.moreButton, styles.center]}
          accessibilityRole="button"
          accessibilityLabel="Notification options"
        >
          <Icon name="more-horiz" size={20} color={colors.text.secondary} />
        </TouchableOpacity>
      </Pressable>
    );
  };

  const filterChip = (label: string, active: boolean, onPress: () => void) => (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityState={{ selected: active }}
      style={[styles.chip, { backgroundColor: active ? palette.activeLens : faint }]}
    >
      <Text style={[styles.chipText, { color: active ? colors.primary : colors.text.secondary }]}>
        {label}
      </Text>
    </Pressable>
  );

  const textButton = (label: string, onPress: () => void) => (
    <TouchableOpacity onPress={onPress} style={styles.textButton} accessibilityRole="button">
      <Text style={[styles.textButtonLabel, { color: colors.primary }]}>{label}</Text>
    </TouchableOpacity>
  );

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose} onAppLink={onClose}>
      <Pressable
        style={[StyleSheet.absoluteFill, { backgroundColor: withAlpha('#000000', isDarkMode ? 0.4 : 0.16) }]}
        onPress={onClose}
        accessibilityLabel="Close notifications"
      />
      <Animated.View
        // The Android modal already starts below the status bar.
        style={[
          styles.panelWrap,
          { marginTop: APP_HEADER_HEIGHT + 4 + (Platform.OS === 'android' ? 0 : insets.top) },
          glassShadow(isDarkMode, 'high'),
          spring,
        ]}
      >
        <GlassSurface
          variant="sheet"
          // The feed is right behind this list, and iOS drew no glass here.
          solid
          bordered
          highlight
          style={[
            styles.panel,
            glassElevation('high'),
            { maxHeight: Math.round((window.height - insets.top - insets.bottom) * 0.72) },
          ]}
        >
          <View style={styles.titleRow}>
            <Text style={[styles.title, { color: colors.text.primary }]} accessibilityRole="header">
              Notifications
            </Text>
            {notifications.length > 0 ? textButton('Clear all', onClearAll) : null}
          </View>
          {notifications.length > 0 ? (
            <View style={styles.filterRow}>
              {filterChip('All', !unreadOnly, () => setUnreadOnly(false))}
              {filterChip(unread ? `Unread (${unread})` : 'Unread', unreadOnly, () => setUnreadOnly(true))}
              <View style={styles.spacer} />
              {unread > 0 ? textButton('Mark all read', onMarkAllRead) : null}
            </View>
          ) : null}
          <FlatList
            data={shown}
            keyExtractor={(item: any, index) => String(item._id || index)}
            renderItem={renderItem}
            ListHeaderComponent={gameInvites.length ? <>{gameInvites.map(renderInvite)}</> : null}
            ListEmptyComponent={
              gameInvites.length ? null : (
                <View style={styles.empty}>
                  <Icon name="notifications-none" size={44} color={colors.text.tertiary} />
                  <Text style={[styles.emptyTitle, { color: colors.text.primary }]}>
                    {unreadOnly ? 'You are all caught up' : 'No notifications yet'}
                  </Text>
                  <Text style={[styles.emptyText, { color: colors.text.secondary }]}>
                    {unreadOnly
                      ? 'New notifications will show up here.'
                      : "We'll tell you when something new happens."}
                  </Text>
                </View>
              )
            }
            style={styles.list}
            contentContainerStyle={styles.listContent}
            initialNumToRender={8}
            showsVerticalScrollIndicator={false}
          />
        </GlassSurface>
      </Animated.View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  center: { alignItems: 'center', justifyContent: 'center' },
  spacer: { flex: 1 },
  panelWrap: {
    marginHorizontal: 12,
    maxWidth: 440,
    width: 'auto',
    alignSelf: 'stretch',
    borderRadius: GLASS_RADIUS.sheet,
  },
  panel: { borderRadius: GLASS_RADIUS.sheet, overflow: 'hidden' },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: 44,
    paddingLeft: 18,
    paddingRight: 8,
    paddingTop: 8,
  },
  title: { fontSize: 21, fontWeight: '800', letterSpacing: -0.3 },
  filterRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingLeft: 14,
    paddingRight: 8,
    paddingBottom: 6,
  },
  chip: { minHeight: 34, borderRadius: 17, paddingHorizontal: 14, justifyContent: 'center' },
  chipText: { fontSize: 13, fontWeight: '700' },
  textButton: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 10 },
  textButtonLabel: { fontSize: 13, fontWeight: '700' },
  list: { flexGrow: 0, flexShrink: 1 },
  listContent: { paddingHorizontal: 8, paddingBottom: 10, gap: 2 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    minHeight: 64,
    paddingVertical: 10,
    paddingLeft: 10,
    paddingRight: 2,
    borderRadius: 18,
  },
  avatar: { width: 44, height: 44, borderRadius: 22 },
  typeBadge: {
    position: 'absolute',
    right: -4,
    bottom: -3,
    width: 21,
    height: 21,
    borderRadius: 11,
    borderWidth: 2,
  },
  rowBody: { flex: 1, minWidth: 0 },
  rowText: { fontSize: 14, lineHeight: 19 },
  rowTextUnread: { fontWeight: '600' },
  rowTime: { fontSize: 12, marginTop: 2, fontWeight: '500' },
  unreadDot: { width: 9, height: 9, borderRadius: 5 },
  moreButton: { width: 40, height: 44 },
  inviteActions: { flexDirection: 'row', gap: 8, marginTop: 8 },
  inviteButton: {
    minWidth: 84,
    minHeight: 36,
    borderRadius: 18,
    paddingHorizontal: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  inviteButtonText: { fontSize: 13, fontWeight: '700' },
  empty: { alignItems: 'center', paddingVertical: 34, paddingHorizontal: 24 },
  emptyTitle: { fontSize: 16, fontWeight: '700', marginTop: 10 },
  emptyText: { fontSize: 14, lineHeight: 20, marginTop: 4, textAlign: 'center' },
});
