import React, { useEffect, useState, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ScrollView,
  RefreshControl,
} from 'react-native';
import { DeviceEventEmitter } from 'react-native';
import { useTheme } from '../contexts/ThemeContext';
import { useDispatch, useSelector } from 'react-redux';
import { RootState } from '../store';
import { connectAPI } from '../lib/api';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import ConnectCardSkeleton from '../components/skeleton/ConnectCardSkeleton';
import PersonRow, { PersonAction } from '../components/connects/PersonRow';
import Icon from 'react-native-vector-icons/MaterialIcons';
import ConnectCacheManager, {
  CONNECT_CACHE_EVENT,
} from '../utils/connectCacheManager';
import { profileDisplayName } from '../utils/reactTypes';
import { setProfile } from '../reducers/profileReducer';
import RelationshipPickerModal from '../components/RelationshipPickerModal';
import { useSocket } from '../contexts/SocketContext';
import { useHeaderVisibility } from '../contexts/HeaderVisibilityContext';
import { GlassBackground, glassLite, glassPalette, glassShadow, useGlassHeaderInset } from '../components/glass';

const uniqueById = (items: any[]) => {
  const seen = new Set<string>();
  return (Array.isArray(items) ? items : []).filter(item => {
    const id = String(item?._id || '');
    if (!id || seen.has(id)) return false;
    seen.add(id);
    return true;
  });
};

const SUGGESTIONS_SHOWN = 8;
const SENT_SHOWN = 5;

const Connects = () => {
  const navigation = useNavigation();
  const { colors: themeColors, isDarkMode } = useTheme();
  const headerInset = useGlassHeaderInset();
  const { onScroll } = useHeaderVisibility();
  const glass = glassPalette(isDarkMode);
  // Sections are tinted glass cards; people are rows inside them.
  const sectionGlass = [glassLite(isDarkMode, 20), glassShadow(isDarkMode)];
  const textColor = themeColors.text.primary;
  const subTextColor = themeColors.text.secondary;
  const myProfile = useSelector((state: RootState) => state.profile);
  const dispatch = useDispatch();
  const { on: onSocketEvent, off: offSocketEvent } = useSocket();

  const [connectRequests, setConnectRequests] = useState<any[]>([]);
  const [sentRequests, setSentRequests] = useState<any[]>([]);
  const [connectSuggestions, setConnectSuggestions] = useState<any[]>([]);
  const [refreshing, setRefreshing] = useState(false);
  const [loading, setLoading] = useState(true);
  const [actionLoading, setActionLoading] = useState<{ id: string; action: string } | null>(null);
  const [profileLoadingId, setProfileLoadingId] = useState<string | null>(null);
  const [relationshipTarget, setRelationshipTarget] = useState<{ id: string; action: 'send' | 'accept' } | null>(null);
  // Long lists start short; "See all" opens them.
  const [expanded, setExpanded] = useState({ suggestions: false, sent: false });

  useFocusEffect(
    useCallback(() => {
      setProfileLoadingId(null);
      return () => setProfileLoadingId(null);
    }, []),
  );

  const fetchConnectData = useCallback(async () => {
    if (!myProfile?._id) return;

    try {
      setLoading(true);
      const [connectRequestsRes, sentRequestsRes, connectSuggestionsRes] = await Promise.all([
        connectAPI.getConnectRequest(myProfile._id),
        connectAPI.getSentConnectRequest(myProfile._id),
        connectAPI.getConnectSuggestions(myProfile._id),
      ]);

      const requests = uniqueById(connectRequestsRes.data);
      const sent = uniqueById(sentRequestsRes.data);
      const suggestions = uniqueById(connectSuggestionsRes.data);
      setConnectRequests(requests);
      setSentRequests(sent);
      setConnectSuggestions(suggestions);
      await Promise.all([
        ConnectCacheManager.setCached(myProfile._id, 'requests', requests),
        ConnectCacheManager.setCached(myProfile._id, 'sentRequests', sent),
        ConnectCacheManager.setCached(myProfile._id, 'suggestions', suggestions),
      ]);
    } catch (error) {
      console.error('Error fetching connect data:', error);
    } finally {
      setLoading(false);
    }
  }, [myProfile?._id]);

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    await fetchConnectData();
    setRefreshing(false);
  }, [fetchConnectData]);

  useEffect(() => {
    let mounted = true;
    const loadConnectData = async () => {
      if (!myProfile?._id) return;
      const [cachedRequests, cachedSent, cachedSuggestions] = await Promise.all([
        ConnectCacheManager.getCached(myProfile._id, 'requests'),
        ConnectCacheManager.getCached(myProfile._id, 'sentRequests'),
        ConnectCacheManager.getCached(myProfile._id, 'suggestions'),
      ]);
      if (mounted && cachedRequests && cachedSent && cachedSuggestions) {
        setConnectRequests(cachedRequests);
        setSentRequests(cachedSent);
        setConnectSuggestions(cachedSuggestions);
        setLoading(false);
      }
      await fetchConnectData();
    };
    loadConnectData();
    const subscription = DeviceEventEmitter.addListener(
      CONNECT_CACHE_EVENT,
      event => {
        if (!mounted || event?.profileId !== myProfile?._id) return;
        if (event.list === 'requests')
          setConnectRequests(uniqueById(event.items));
        if (event.list === 'sentRequests')
          setSentRequests(uniqueById(event.items));
        if (event.list === 'suggestions')
          setConnectSuggestions(uniqueById(event.items));
      },
    );
    const handleSocketCacheUpdate = async (event: any) => {
      if (!mounted || String(event?.profileId) !== String(myProfile?._id)) return;
      const list = event?.list as 'requests' | 'suggestions' | 'sentRequests';
      if (!['requests', 'suggestions', 'sentRequests'].includes(list)) return;
      if (event.action === 'remove' && event.targetProfileId) {
        await ConnectCacheManager.removeProfile(myProfile._id, list, event.targetProfileId);
        return;
      }
      if (event.action !== 'refresh') return;
      const response = list === 'requests'
        ? await connectAPI.getConnectRequest(myProfile._id)
        : list === 'sentRequests'
          ? await connectAPI.getSentConnectRequest(myProfile._id)
          : await connectAPI.getConnectSuggestions(myProfile._id);
      const items = uniqueById(response.data);
      if (list === 'requests') setConnectRequests(items);
      if (list === 'suggestions') setConnectSuggestions(items);
      if (list === 'sentRequests') setSentRequests(items);
      await ConnectCacheManager.setCached(myProfile._id, list, items);
    };
    onSocketEvent('connectCacheUpdate', handleSocketCacheUpdate);
    return () => {
      mounted = false;
      subscription.remove();
      offSocketEvent('connectCacheUpdate', handleSocketCacheUpdate);
    };
  }, [fetchConnectData, myProfile?._id, onSocketEvent, offSocketEvent]);

  const handleSendConnectRequest = async (connectId: string, relationTypes: string[]) => {
    if (actionLoading) return;
    setActionLoading({ id: connectId, action: 'send' });
    try {
      const res = await connectAPI.sendConnectRequest(connectId, relationTypes);
      console.log(res.data);
      setConnectSuggestions(prev => prev.filter((f: any) => f._id !== connectId));
      const sent = await connectAPI.getSentConnectRequest(myProfile._id);
      const nextSent = uniqueById(sent.data);
      setSentRequests(nextSent);
      await ConnectCacheManager.setCached(myProfile._id, 'sentRequests', nextSent);
      if (myProfile?._id)
        await ConnectCacheManager.removeProfile(
          myProfile._id,
          'suggestions',
          connectId,
        );
    } catch (error) {
      console.log(error);
    } finally {
      setActionLoading(null);
    }
  };
  const handleDisconnect = async (connectId: string) => {
    if (actionLoading) return;
    setActionLoading({ id: connectId, action: 'disconnect' });
    try {
      const res = await connectAPI.disconnect(connectId);
      console.log(res.data);
      if (res.data?.myProfile) {
        dispatch(setProfile({ ...myProfile, ...res.data.myProfile }));
      }
      // Hide from suggestions if present
      setConnectSuggestions(prev => prev.filter((f: any) => f._id !== connectId));
      if (myProfile?._id)
        await ConnectCacheManager.removeProfile(
          myProfile._id,
          'suggestions',
          connectId,
        );
    } catch (error) {
      console.log(error);
    } finally {
      setActionLoading(null);
    }
  };

  const handleCancelSentRequest = async (connectId: string) => {
    if (actionLoading) return;
    setActionLoading({ id: connectId, action: 'cancel' });
    try {
      await connectAPI.cancelConnectRequest(connectId);
      setSentRequests(prev => prev.filter(item => item._id !== connectId));
      if (myProfile?._id)
        await ConnectCacheManager.removeProfile(myProfile._id, 'sentRequests', connectId);
    } catch (error) {
      console.error('Error cancelling connect request:', error);
    } finally {
      setActionLoading(null);
    }
  };

  const handleAcceptConnectRequest = async (connectId: string, relationTypes: string[]) => {
    if (actionLoading) return;
    setActionLoading({ id: connectId, action: 'accept' });
    console.log('accept connect request', connectId);
    try {
      const res = await connectAPI.acceptConnectRequest(connectId, relationTypes);
      if (res.data?.myProfile) {
        dispatch(setProfile({ ...myProfile, ...res.data.myProfile }));
      }
      console.log(res.data);
      // Remove the accepted request from the list
      setConnectRequests(prev => prev.filter((f: any) => f._id !== connectId));
      if (myProfile?._id) {
        await Promise.all([
          ConnectCacheManager.removeProfile(myProfile._id, 'requests', connectId),
          ConnectCacheManager.removeProfile(
            myProfile._id,
            'suggestions',
            connectId,
          ),
        ]);
      }
    } catch (error) {
      console.log(error);
    } finally {
      setActionLoading(null);
    }
  };

  const handleDeleteConnectRequest = async (connectId: string) => {
    if (actionLoading) return;
    setActionLoading({ id: connectId, action: 'delete' });
    try {
      const res = await connectAPI.deleteConnectRequest(connectId);
      console.log(res.data);
      // Remove the deleted request from the list
      setConnectRequests(prev => prev.filter((f: any) => f._id !== connectId));
      if (myProfile?._id)
        await ConnectCacheManager.removeProfile(
          myProfile._id,
          'requests',
          connectId,
        );
    } catch (error) {
      console.log(error);
    } finally {
      setActionLoading(null);
    }
  };

  const navigateToConnectProfile = (connect: any) => {
    if (profileLoadingId) return;
    const id = String(connect?._id || '');
    if (!id) return;
    setProfileLoadingId(id);
    (navigation as any).navigate('ConnectProfile', {
      connectId: id,
      connectData: connect,
    });
  };

  const busyKey = (id: string) => (actionLoading?.id === id ? actionLoading.action : null);

  const row = (connect: any, index: number, status: string, actions: PersonAction[], extra?: Partial<React.ComponentProps<typeof PersonRow>>) => (
    <PersonRow
      key={connect._id}
      divider={index > 0}
      name={profileDisplayName(connect)}
      verified={connect.isVerified}
      profilePic={connect.profilePic}
      status={status}
      actions={actions}
      busy={busyKey(connect._id)}
      disabled={Boolean(actionLoading)}
      onOpenProfile={() => navigateToConnectProfile(connect)}
      openDisabled={Boolean(profileLoadingId)}
      {...extra}
    />
  );

  const heading = (title: string, count?: number) => (
    <View style={styles.headingRow}>
      <Text style={[styles.headingTitle, { color: textColor }]}>{title}</Text>
      {count ? (
        <View style={[styles.countPill, { backgroundColor: glass.fallback.chip }]}>
          <Text style={[styles.countText, { color: subTextColor }]}>{count}</Text>
        </View>
      ) : null}
    </View>
  );

  const moreButton = (list: 'suggestions' | 'sent', total: number, shown: number) =>
    total > shown || expanded[list] ? (
      <TouchableOpacity
        style={[styles.moreButton, { borderTopColor: themeColors.border.primary }]}
        onPress={() => setExpanded(prev => ({ ...prev, [list]: !prev[list] }))}
        accessibilityRole="button"
      >
        <Text style={[styles.moreLabel, { color: themeColors.primary }]}>
          {expanded[list] ? 'Show less' : `See all ${total}`}
        </Text>
        <Icon name={expanded[list] ? 'expand-less' : 'expand-more'} size={18} color={themeColors.primary} />
      </TouchableOpacity>
    ) : null;

  const requestsSection = (
    <View key="requests" style={[styles.sectionContainer, sectionGlass]}>
      {heading('Connect requests', connectRequests.length)}
      {loading && <ConnectCardSkeleton count={2} />}
      {!loading &&
        connectRequests.map((connect: any, index: number) =>
          row(connect, index, 'Wants to connect', [
            {
              key: 'accept',
              kind: 'primary',
              label: 'Confirm',
              accessibilityLabel: `Confirm ${profileDisplayName(connect)}'s connect request`,
              onPress: () => setRelationshipTarget({ id: connect._id, action: 'accept' }),
            },
            {
              key: 'delete',
              kind: 'icon',
              icon: 'close',
              label: 'Delete',
              accessibilityLabel: `Delete ${profileDisplayName(connect)}'s connect request`,
              onPress: () => handleDeleteConnectRequest(connect._id),
            },
          ], { highlight: true }),
        )}
      {!loading && connectRequests.length === 0 && (
        <Text style={[styles.dataNotFound, { color: subTextColor }]}>No new connect requests</Text>
      )}
    </View>
  );

  const shownSuggestions = expanded.suggestions
    ? connectSuggestions
    : connectSuggestions.slice(0, SUGGESTIONS_SHOWN);
  const suggestionsSection = (
    <View key="suggestions" style={[styles.sectionContainer, sectionGlass]}>
      {heading('People you may know')}
      {loading && <ConnectCardSkeleton count={5} />}
      {!loading &&
        shownSuggestions.map((connect: any, index: number) =>
          row(connect, index, connect.username ? `@${connect.username}` : 'Suggested for you', [
            {
              key: 'send',
              kind: 'primary',
              label: 'Add',
              icon: 'person-add',
              accessibilityLabel: `Add ${profileDisplayName(connect)}`,
              onPress: () => setRelationshipTarget({ id: connect._id, action: 'send' }),
            },
            {
              key: 'disconnect',
              kind: 'icon',
              label: 'Remove',
              icon: 'close',
              accessibilityLabel: `Remove ${profileDisplayName(connect)} from suggestions`,
              onPress: () => handleDisconnect(connect._id),
            },
          ]),
        )}
      {!loading && moreButton('suggestions', connectSuggestions.length, shownSuggestions.length)}
      {!loading && connectSuggestions.length === 0 && (
        <Text style={[styles.dataNotFound, { color: subTextColor }]}>
          No suggestions right now. Check back later.
        </Text>
      )}
    </View>
  );

  const shownSent = expanded.sent ? sentRequests : sentRequests.slice(0, SENT_SHOWN);
  const sentSection = (
    <View key="sent" style={[styles.sectionContainer, sectionGlass]}>
      {heading('Sent requests', sentRequests.length)}
      {loading && <ConnectCardSkeleton count={2} buttons={1} />}
      {!loading &&
        shownSent.map((connect: any, index: number) =>
          row(connect, index, 'Request sent', [
            {
              key: 'cancel',
              kind: 'ghost',
              label: 'Cancel',
              accessibilityLabel: `Cancel the request to ${profileDisplayName(connect)}`,
              onPress: () => handleCancelSentRequest(connect._id),
            },
          ], { statusIcon: 'schedule' }),
        )}
      {!loading && moreButton('sent', sentRequests.length, shownSent.length)}
      {!loading && sentRequests.length === 0 && (
        <Text style={[styles.dataNotFound, { color: subTextColor }]}>
          You haven't sent any requests
        </Text>
      )}
    </View>
  );

  return (
    <GlassBackground>
    <ScrollView
      style={[styles.connectsContent, { backgroundColor: 'transparent' }]}
      onScroll={onScroll}
      scrollEventThrottle={16}
      contentContainerStyle={{ paddingTop: headerInset, paddingBottom: 82 }}
      scrollIndicatorInsets={{ top: headerInset }}
      refreshControl={
        <RefreshControl
          refreshing={refreshing}
          onRefresh={onRefresh}
          colors={[themeColors.primary]}
          tintColor={themeColors.primary}
          progressViewOffset={headerInset}
        />
      }
    >
      {/* Incoming requests lead only while there are some; otherwise they go last. */}
      {connectRequests.length > 0
        ? [requestsSection, suggestionsSection, sentSection]
        : [suggestionsSection, sentSection, requestsSection]}
      <RelationshipPickerModal visible={Boolean(relationshipTarget)} colors={themeColors}
        loading={Boolean(actionLoading)} onCancel={() => setRelationshipTarget(null)}
        onSubmit={(types: string[]) => {
          const target = relationshipTarget;
          setRelationshipTarget(null);
          if (target?.action === 'send') handleSendConnectRequest(target.id, types);
          else if (target) handleAcceptConnectRequest(target.id, types);
        }} />
    </ScrollView>
    </GlassBackground>
  );
};

const styles = StyleSheet.create({
  connectsContent: {
    flex: 1,
    padding: 12,
  },
  sectionContainer: {
    borderRadius: 16,
    marginBottom: 14,
    paddingHorizontal: 14,
    paddingTop: 14,
    paddingBottom: 4,
  },
  headingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 4,
  },
  headingTitle: {
    fontSize: 17,
    fontWeight: '700',
  },
  countPill: {
    minWidth: 22,
    height: 22,
    borderRadius: 11,
    paddingHorizontal: 7,
    alignItems: 'center',
    justifyContent: 'center',
  },
  countText: {
    fontSize: 12,
    fontWeight: '700',
  },
  moreButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
    paddingVertical: 12,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  moreLabel: {
    fontSize: 14,
    fontWeight: '600',
  },
  dataNotFound: {
    width: '100%',
    textAlign: 'center',
    fontSize: 14,
    marginVertical: 16,
  },
});

export default Connects;
