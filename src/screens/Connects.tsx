import React, { useEffect, useState, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ScrollView,
  RefreshControl,
  ActivityIndicator,
} from 'react-native';
import { DeviceEventEmitter } from 'react-native';
import { useTheme } from '../contexts/ThemeContext';
import { useDispatch, useSelector } from 'react-redux';
import { RootState } from '../store';
import { connectAPI } from '../lib/api';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import ConnectCardSkeleton from '../components/skeleton/ConnectCardSkeleton';
import ProfileImage from '../components/ProfileImage';
import Icon from 'react-native-vector-icons/MaterialIcons';
import ConnectCacheManager, {
  CONNECT_CACHE_EVENT,
} from '../utils/connectCacheManager';
import VerifiedName from '../components/VerifiedName';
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

const Connects = () => {
  const navigation = useNavigation();
  const { colors: themeColors, isDarkMode } = useTheme();
  const headerInset = useGlassHeaderInset();
  const { onScroll } = useHeaderVisibility();
  const glass = glassPalette(isDarkMode);
  // Sections are tinted glass cards; the tiles inside them a lighter chip tint.
  const sectionGlass = [glassLite(isDarkMode, 20), glassShadow(isDarkMode)];
  const cardBg = glass.fallback.chip;
  const textColor = themeColors.text.primary;
  const subTextColor = themeColors.text.secondary;
  const buttonBg = themeColors.primary;
  const buttonText = themeColors.text.inverse;
  const removeBtnBg = themeColors.surface.secondary;
  const removeBtnText = themeColors.text.primary;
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

  return (
    <GlassBackground>
    <ScrollView
      style={[styles.connectsContent, { backgroundColor: 'transparent' }]}
      onScroll={onScroll}
      scrollEventThrottle={16}
      contentContainerStyle={{ paddingTop: headerInset }}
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
      <View style={[styles.sectionContainer, sectionGlass]}>
        <View style={styles.headingRow}>
          <Text style={[styles.headingTitle, { color: textColor }]}>
            Connect Requests
          </Text>
          {connectRequests.length > 0 ? (
            <Text style={[styles.headingCount, { color: subTextColor }]}>{connectRequests.length}</Text>
          ) : null}
        </View>
        <View style={styles.connectGridContainer}>
          {loading && <ConnectCardSkeleton count={4} />}
          {!loading &&
            connectRequests.length > 0 &&
            connectRequests.map((connect: any) => (
              <View
                key={connect._id}
                style={[styles.connectGridItem, { backgroundColor: cardBg }]}
              >
                <TouchableOpacity
                  style={styles.profileLink}
                  onPress={() => navigateToConnectProfile(connect)}
                  disabled={Boolean(profileLoadingId)}
                  accessibilityRole="link"
                  accessibilityLabel={`View ${profileDisplayName(connect)} profile`}
                >
                  <View style={styles.profilePictureWrapper}>
                    <ProfileImage
                      uri={connect.profilePic}
                      pixelSize={200}
                      style={styles.profilePicture}
                    />
                  </View>
                </TouchableOpacity>
                <View style={styles.gridBody}>
                  <TouchableOpacity
                    style={styles.profileNameContainer}
                    onPress={() => navigateToConnectProfile(connect)}
                    disabled={Boolean(profileLoadingId)}
                    accessibilityRole="link"
                  >
                    <VerifiedName
                      name={profileDisplayName(connect)}
                      verified={connect.isVerified}
                      textStyle={[styles.profileName, { color: textColor }]}
                      numberOfLines={2}
                      style={styles.profileNameRow}
                    />
                  </TouchableOpacity>
                  <View style={styles.buttonRow}>
                    <TouchableOpacity
                      style={[
                        styles.addConnectBtn,
                        { backgroundColor: buttonBg },
                      ]}
                      onPress={() => {
                        setRelationshipTarget({ id: connect._id, action: 'accept' });
                      }}
                      accessibilityLabel="Accept connect request"
                      disabled={Boolean(actionLoading)}
                    >
                      {actionLoading?.id === connect._id && actionLoading.action === 'accept' ? (
                        <ActivityIndicator size="small" color={buttonText} />
                      ) : (
                        <>
                          <Icon name="person-add" size={18} color={buttonText} />
                          <Text style={[styles.buttonLabel, { color: buttonText }]}>Confirm</Text>
                        </>
                      )}
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={[
                        styles.connectionActionBtn,
                        { backgroundColor: removeBtnBg },
                      ]}
                      onPress={() => {
                        handleDeleteConnectRequest(connect._id);
                      }}
                      accessibilityLabel="Delete connect request"
                      disabled={Boolean(actionLoading)}
                    >
                      {actionLoading?.id === connect._id && actionLoading.action === 'delete' ? (
                        <ActivityIndicator size="small" color={removeBtnText} />
                      ) : (
                        <Text style={[styles.buttonLabel, { color: removeBtnText }]}>Delete</Text>
                      )}
                    </TouchableOpacity>
                  </View>
                </View>
              </View>
            ))}
          {!loading && connectRequests.length === 0 && (
            <Text style={[styles.dataNotFound, { color: subTextColor }]}>
              No new connect requests
            </Text>
          )}
        </View>
      </View>

      <View style={[styles.sectionContainer, sectionGlass]}>
        <View style={styles.headingRow}>
          <Text style={[styles.headingTitle, { color: textColor }]}>Sent Requests</Text>
        </View>
        <View style={styles.connectGridContainer}>
          {loading && <ConnectCardSkeleton count={4} />}
          {!loading && sentRequests.map((connect: any) => (
            <View key={connect._id} style={[styles.connectGridItem, { backgroundColor: cardBg }]}>
              <TouchableOpacity
                style={styles.profileLink}
                onPress={() => navigateToConnectProfile(connect)}
                disabled={Boolean(profileLoadingId)}
                accessibilityRole="link"
              >
                <View style={styles.profilePictureWrapper}>
                  <ProfileImage uri={connect.profilePic} pixelSize={200} style={styles.profilePicture} />
                </View>
              </TouchableOpacity>
              <View style={styles.gridBody}>
                <TouchableOpacity
                  style={styles.profileNameContainer}
                  onPress={() => navigateToConnectProfile(connect)}
                  disabled={Boolean(profileLoadingId)}
                  accessibilityRole="link"
                >
                  <VerifiedName
                    name={profileDisplayName(connect)}
                    verified={connect.isVerified}
                    textStyle={[styles.profileName, { color: textColor }]}
                    numberOfLines={2}
                    style={styles.profileNameRow}
                  />
                </TouchableOpacity>
                <TouchableOpacity
                  style={[styles.connectionActionBtn, { backgroundColor: removeBtnBg }]}
                  onPress={() => handleCancelSentRequest(connect._id)}
                  disabled={Boolean(actionLoading)}
                  accessibilityLabel="Cancel sent connect request"
                >
                  {actionLoading?.id === connect._id && actionLoading.action === 'cancel'
                    ? <ActivityIndicator size="small" color={removeBtnText} />
                    : <Text style={[styles.buttonLabel, { color: removeBtnText }]}>Cancel request</Text>}
                </TouchableOpacity>
              </View>
            </View>
          ))}
          {!loading && sentRequests.length === 0 && (
            <Text style={[styles.dataNotFound, { color: subTextColor }]}>
              You haven't sent any requests
            </Text>
          )}
        </View>
      </View>

      <View
        style={[
          styles.sectionContainer,
          sectionGlass,
          { marginBottom: 100 },
        ]}
      >
        <View style={styles.headingRow}>
          <Text style={[styles.headingTitle, { color: textColor }]}>
            People You May Know
          </Text>
        </View>
        <View style={styles.connectGridContainer}>
          {loading && <ConnectCardSkeleton count={6} />}
          {!loading &&
            connectSuggestions.length > 0 &&
            connectSuggestions.map((connect: any) => (
              <View
                key={connect._id}
                style={[styles.connectGridItem, { backgroundColor: cardBg }]}
              >
                <TouchableOpacity
                  style={styles.profileLink}
                  onPress={() => navigateToConnectProfile(connect)}
                  disabled={Boolean(profileLoadingId)}
                  accessibilityRole="link"
                  accessibilityLabel={`View ${profileDisplayName(connect)} profile`}
                >
                  <View style={styles.profilePictureWrapper}>
                    <ProfileImage
                      uri={connect.profilePic}
                      pixelSize={200}
                      style={styles.profilePicture}
                    />
                  </View>
                </TouchableOpacity>
                <View style={styles.gridBody}>
                  <TouchableOpacity
                    style={styles.profileNameContainer}
                    onPress={() => navigateToConnectProfile(connect)}
                    disabled={Boolean(profileLoadingId)}
                    accessibilityRole="link"
                  >
                    <VerifiedName
                      name={profileDisplayName(connect)}
                      verified={connect.isVerified}
                      textStyle={[styles.profileName, { color: textColor }]}
                      numberOfLines={2}
                      style={styles.profileNameRow}
                    />
                  </TouchableOpacity>
                  <View style={styles.buttonRow}>
                    <TouchableOpacity
                      style={[
                        styles.addConnectBtn,
                        { backgroundColor: buttonBg },
                      ]}
                      onPress={() => {
                        setRelationshipTarget({ id: connect._id, action: 'send' });
                      }}
                      accessibilityLabel="Add connect"
                      disabled={Boolean(actionLoading)}
                    >
                      {actionLoading?.id === connect._id && actionLoading.action === 'send' ? (
                        <ActivityIndicator size="small" color={buttonText} />
                      ) : (
                        <>
                          <Icon name="person-add" size={18} color={buttonText} />
                          <Text style={[styles.buttonLabel, { color: buttonText }]}>Add</Text>
                        </>
                      )}
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={[
                        styles.connectionActionBtn,
                        { backgroundColor: removeBtnBg },
                      ]}
                      onPress={() => {
                        handleDisconnect(connect._id);
                      }}
                      accessibilityLabel="Remove suggestion"
                      disabled={Boolean(actionLoading)}
                    >
                      {actionLoading?.id === connect._id && actionLoading.action === 'disconnect' ? (
                        <ActivityIndicator size="small" color={removeBtnText} />
                      ) : (
                        <Text style={[styles.buttonLabel, { color: removeBtnText }]}>Remove</Text>
                      )}
                    </TouchableOpacity>
                  </View>
                </View>
              </View>
            ))}
          {!loading && connectSuggestions.length === 0 && (
            <Text style={[styles.dataNotFound, { color: subTextColor }]}>
              No suggestions right now. Check back later.
            </Text>
          )}
        </View>
      </View>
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
    backgroundColor: '#f7f7f7',
    padding: 12,
  },
  sectionContainer: {
    backgroundColor: '#fff',
    borderRadius: 10,
    marginBottom: 18,
    padding: 12,
    shadowColor: '#000',
    shadowOpacity: 0.05,
    shadowRadius: 4,
    shadowOffset: { width: 0, height: 2 },
    elevation: 2,
  },
  headingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 10,
  },
  headingTitle: {
    fontSize: 18,
    fontWeight: 'bold',
    color: '#222',
  },
  viewMoreBtn: {
    color: '#007bff',
    fontSize: 15,
    fontWeight: '500',
  },
  connectGridContainer: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
  },
  dataNotFound: {
    width: '100%',
    textAlign: 'center',
    color: '#888',
    fontSize: 15,
    marginVertical: 16,
  },
  connectGridItem: {
    width: '48%',
    borderRadius: 14,
    marginBottom: 12,
    padding: 12,
    alignItems: 'center',
    shadowColor: '#000',
    shadowOpacity: 0.05,
    shadowRadius: 4,
    shadowOffset: { width: 0, height: 2 },
    elevation: 2,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(127, 127, 127, 0.18)',
  },
  profilePictureWrapper: {
    width: 60,
    height: 60,
    borderRadius: 30,
    overflow: 'hidden',
    marginBottom: 10,
    backgroundColor: '#eee',
  },
  profileLink: {
    alignItems: 'center',
    width: '100%',
  },
  profilePicture: {
    width: '100%',
    height: '100%',
    resizeMode: 'cover',
  },
  gridBody: {
    alignItems: 'stretch',
    justifyContent: 'center',
    width: '100%',
  },
  profileName: {
    fontSize: 16,
    fontWeight: '600',
    color: '#222',
    lineHeight: 20,
    textAlign: 'center',
  },
  profileNameContainer: {
    minHeight: 40,
    justifyContent: 'center',
    marginBottom: 6,
  },
  profileNameRow: {
    justifyContent: 'center',
  },
  buttonRow: {
    width: '100%',
    gap: 8,
  },
  buttonLabel: {
    fontSize: 14,
    fontWeight: '700',
  },
  headingCount: {
    fontSize: 15,
    fontWeight: '600',
  },
  addConnectBtn: {
    flexDirection: 'row',
    gap: 6,
    borderRadius: 10,
    minHeight: 40,
    paddingHorizontal: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  addConnectBtnText: {
    color: '#fff',
    fontWeight: 'bold',
    fontSize: 13,
    textAlign: 'center',
  },
  connectionActionBtn: {
    borderRadius: 10,
    minHeight: 40,
    paddingHorizontal: 8,
    alignItems: 'center',
    justifyContent: 'center',
    width: '100%',
  },
  connectionActionBtnText: {
    color: '#333',
    fontWeight: 'bold',
    fontSize: 13,
    textAlign: 'center',
  },
});

export default Connects;
