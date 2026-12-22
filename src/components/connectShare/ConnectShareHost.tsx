import React, { useEffect, useRef } from 'react';
import { Animated, Pressable, StyleSheet, Text, View } from 'react-native';
import Icon from 'react-native-vector-icons/MaterialIcons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useSelector } from 'react-redux';
import type { RootState } from '../../store';
import { navigate } from '../../lib/navigationService';
import {
  acceptIncoming,
  declineIncoming,
  dismissNotice,
  startConnectShare,
  stopConnectShare,
} from '../../lib/connectShare/engine';
import useConnectShare from '../../hooks/useConnectShare';
import { useReduceMotion } from '../glass/motion';
import IncomingShareSheet from './IncomingShareSheet';
import { useShareColors } from './ui';

const NOTICE_MS = 4500;

/**
 * Mounted once in App.tsx for the signed-in user: keeps Connect Share
 * running, asks about files sent from anywhere, and shows its short notes.
 */
export default function ConnectShareHost() {
  const profile = useSelector((s: RootState) => s.profile as any);
  const profileId = profile?._id ? String(profile._id) : '';
  const name = String(profile?.fullName || profile?.user?.firstName || profile?.username || 'Me');
  const pic = String(profile?.profilePic || '');
  const username = String(profile?.username || '');

  useEffect(() => {
    startConnectShare(profileId ? { profileId, name, profilePic: pic, username } : null);
  }, [profileId, name, pic, username]);
  useEffect(() => () => stopConnectShare(), []);

  const share = useConnectShare();
  const incoming = share.incoming[0];
  return (
    <>
      {incoming ? (
        <IncomingShareSheet
          key={incoming.tid}
          incoming={incoming}
          waiting={share.incoming.length - 1}
          onAccept={() => acceptIncoming(incoming.tid)}
          onDecline={() => declineIncoming(incoming.tid)}
        />
      ) : null}
      {share.notice ? <NoticeToast key={share.notice.id} notice={share.notice} onScreen={share.active} /> : null}
    </>
  );
}

function NoticeToast({ notice, onScreen }: { notice: NonNullable<ReturnType<typeof useConnectShare>['notice']>; onScreen: boolean }) {
  const c = useShareColors();
  const insets = useSafeAreaInsets();
  const reduce = useReduceMotion();
  const enter = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (reduce) enter.setValue(1);
    else Animated.spring(enter, { toValue: 1, useNativeDriver: true, friction: 8 }).start();
    const timer = setTimeout(() => dismissNotice(notice.id), NOTICE_MS);
    return () => clearTimeout(timer);
  }, [enter, notice.id, reduce]);
  const color = notice.tone === 'success' ? c.success : notice.tone === 'error' ? c.error : c.primary;
  const icon = notice.tone === 'success' ? 'check-circle' : notice.tone === 'error' ? 'error-outline' : 'info-outline';
  // A finished download away from the screen: offer to go and see it.
  const view = notice.tid && !onScreen;
  return (
    <Animated.View
      pointerEvents="box-none"
      style={[
        styles.toastWrap,
        { bottom: insets.bottom + 88 },
        { opacity: enter, transform: [{ translateY: enter.interpolate({ inputRange: [0, 1], outputRange: [24, 0] }) }] },
      ]}
    >
      <View
        style={[styles.toast, { backgroundColor: c.elevated, borderColor: c.border }]}
        accessibilityLiveRegion="polite"
        accessibilityRole="alert"
      >
        <Icon name={icon} size={20} color={color} />
        <Text style={[styles.toastText, { color: c.text }]} numberOfLines={2}>
          {notice.text}
        </Text>
        {view ? (
          <Pressable
            onPress={() => {
              dismissNotice(notice.id);
              navigate('Menu', { screen: 'ConnectShare' });
            }}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel="Open Connect Share"
          >
            <Text style={[styles.toastAction, { color: c.primary }]}>View</Text>
          </Pressable>
        ) : null}
        <Pressable onPress={() => dismissNotice(notice.id)} hitSlop={10} accessibilityRole="button" accessibilityLabel="Dismiss">
          <Icon name="close" size={18} color={c.muted} />
        </Pressable>
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  toastWrap: { position: 'absolute', left: 16, right: 16, alignItems: 'center' },
  toast: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    maxWidth: 520,
    width: '100%',
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 16,
    paddingHorizontal: 14,
    paddingVertical: 12,
    elevation: 6,
    shadowColor: '#000',
    shadowOpacity: 0.18,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 4 },
  },
  toastText: { flex: 1, fontSize: 14, lineHeight: 19 },
  toastAction: { fontSize: 14, fontWeight: '800' },
});
