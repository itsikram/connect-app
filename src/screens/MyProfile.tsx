import { isVideoFileUrl, screenImage, viewerImage } from '../lib/imageUrl';
import React from 'react';
import { useChunkedCount } from '../hooks/useChunkedCount';
import {
  View,
  Text,
  TextInput,
  StyleSheet,
  Image,
  Pressable,
  ScrollView,
  useWindowDimensions,
  ActivityIndicator,
  Platform,
  TouchableOpacity,
  RefreshControl,
  Alert,
  DeviceEventEmitter,
} from 'react-native';
import Modal from '../components/SystemBarsModal';
import { useSelector } from 'react-redux';
import Icon from 'react-native-vector-icons/MaterialIcons';
import { RootState } from '../store';
import { useTabBarScroll } from '../contexts/HeaderVisibilityContext';
import { useTheme } from '../contexts/ThemeContext';
import api, { connectAPI, userAPI } from '../lib/api';
import PostItem from '../components/Post';
import PostVideo from '../components/post/PostVideo';
import ProfileVideoCard from '../components/profile/ProfileVideoCard';
import * as ImagePicker from 'expo-image-picker';
import { useDispatch } from 'react-redux';
import {
  setProfile,
  updateProfilePic,
  updateCoverPic,
  updateProfileField,
} from '../reducers/profileReducer';
import { useNavigation, useRoute } from '@react-navigation/native';
import ImageCropModal from '../components/ImageCropModal';
import ProfileImage from '../components/ProfileImage';
import ImageWithSkeleton from '../components/ImageWithSkeleton';
import ProfileImageWithSkeleton from '../components/ProfileImageWithSkeleton';
import { DEFAULT_COVER_ASSET, isDefaultCoverUrl } from '../lib/profileImage';
import VerifiedName from '../components/VerifiedName';
import ProfileSkeleton, {
  ProfileConnectsSkeleton,
  ProfileMediaSkeleton,
} from '../components/skeleton/ProfileSkeleton';
import PostSkeleton from '../components/skeleton/PostSkeleton';
import CreateStoryModal from '../components/story/CreateStoryModal';
import { POST_UPDATED_EVENT } from '../utils/postEvents';
import { useToast } from '../contexts/ToastContext';
import { GLASS_SIZE, glassFill, glassHairline } from '../theme/glass';
import GlassBackground from '../components/glass/GlassBackground';
import { getProfileImageSource } from '../lib/profileImage';
import { isOfflineError, openProfileCache, type SavedPicture } from '../lib/profileCache';

// How often an offline profile page looks whether the internet is back.
const RETRY_OFFLINE_MS = 15000;
const NO_INTERNET = 'No internet connection.';

function formatMonthYear(dateInput: any): string {
  try {
    const d = dateInput ? new Date(dateInput) : null;
    if (!d || isNaN(d.getTime())) return 'Unknown';
    const month = d.toLocaleString('default', { month: 'long' });
    const year = d.getFullYear();
    return `${month} ${year}`;
  } catch (_) {
    return 'Unknown';
  }
}

type TabKey = 'Posts' | 'About' | 'Connects' | 'Images' | 'Videos';

const MyProfile = () => {
  const tabBarScroll = useTabBarScroll();
  const navigation = useNavigation();
  const route = useRoute<any>();
  const { colors: themeColors } = useTheme();
  const { showSuccess, showError } = useToast();
  const myProfile = useSelector((state: RootState) => state.profile);
  const [activeTab, setActiveTab] = React.useState<TabKey>('About');
  const { width } = useWindowDimensions();

  const dispatch = useDispatch();
  const isSmall = width < 380;
  const avatarSize = isSmall ? 120 : 170;
  const coverHeight = isSmall ? 240 : 280;
  const infoOverlap = -Math.round(avatarSize / 3);

  const profileConnects = myProfile?.connects ?? myProfile?.friends;
  const connectsCount = Array.isArray(profileConnects)
    ? profileConnects.length
    : 0;

  const [posts, setPosts] = React.useState<any[]>([]);
  // Posts are drawn a few at a time (see useChunkedCount). About shows them
  // under the details as well: counting on the Posts tab only left About,
  // the tab a profile opens on, with its three newest posts and no more.
  const shownPostCount = useChunkedCount(
    posts.length,
    activeTab === 'Posts' || activeTab === 'About',
  );
  const [postsLoading, setPostsLoading] = React.useState<boolean>(true);
  const [images, setImages] = React.useState<string[]>([]);
  const [imagesLoading, setImagesLoading] = React.useState<boolean>(true);
  const [imageViewerOpen, setImageViewerOpen] = React.useState(false);
  const [imageViewerIndex, setImageViewerIndex] = React.useState(0);
  const [connects, setConnects] = React.useState<any[]>([]);
  const [connectsLoading, setConnectsLoading] = React.useState<boolean>(true);
  const [connectProfileLoadingId, setConnectProfileLoadingId] = React.useState<string | null>(null);
  const [disconnectLoadingId, setDisconnectLoadingId] = React.useState<string | null>(null);
  const [videos, setVideos] = React.useState<any[]>([]);
  const [videosLoading, setVideosLoading] = React.useState<boolean>(true);
  // Drawn a few at a time, like the posts.
  const shownVideoCount = useChunkedCount(videos.length, activeTab === 'Videos');
  const [showFullBio, setShowFullBio] = React.useState<boolean>(false);
  const [isEditingBio, setIsEditingBio] = React.useState<boolean>(false);
  const [bioDraft, setBioDraft] = React.useState<string>('');
  const [isSavingBio, setIsSavingBio] = React.useState<boolean>(false);
  const [refreshing, setRefreshing] = React.useState<boolean>(false);
  const [showProfileCropModal, setShowProfileCropModal] =
    React.useState<boolean>(false);
  const [showCoverCropModal, setShowCoverCropModal] =
    React.useState<boolean>(false);
  const [showCreateStoryModal, setShowCreateStoryModal] =
    React.useState<boolean>(false);
  const [uploadProgress, setUploadProgress] = React.useState<number>(0);
  // Without internet the page shows what was saved (lib/profileCache).
  const [offline, setOffline] = React.useState<boolean>(false);
  const [savedCover, setSavedCover] = React.useState<SavedPicture | undefined>();
  const [savedAvatar, setSavedAvatar] = React.useState<SavedPicture | undefined>();
  // What is known, from the phone or the server: only that is saved, so a
  // failed load never empties the saved copy.
  const known = React.useRef({ id: '', posts: false, connects: false, videos: false, images: false });
  const cache = React.useMemo(() => openProfileCache(String(myProfile?._id || '')), [myProfile?._id]);

  // The header search opens one tab, or the story composer. Both are used up
  // at once, so coming back here later does not open them again.
  const askedTab: TabKey | undefined = route.params?.tab;
  const askedStory = Boolean(route.params?.createStory);
  React.useEffect(() => {
    if (!askedTab && !askedStory) return;
    if (askedTab) setActiveTab(askedTab);
    if (askedStory) setShowCreateStoryModal(true);
    (navigation as any).setParams({ tab: undefined, createStory: undefined });
  }, [askedStory, askedTab, navigation]);
  const displayedConnectsCount = connectsLoading ? connectsCount : connects.length;
  const followersCount = myProfile?.followersCount ?? myProfile?.followers?.length ?? 0;
  const followingCount = myProfile?.followingCount ?? myProfile?.following?.length ?? 0;

  const handleEditBio = () => {
    setBioDraft(myProfile?.bio || '');
    setIsEditingBio(true);
  };

  const handleCancelBioEdit = () => {
    setBioDraft(myProfile?.bio || '');
    setIsEditingBio(false);
  };

  const handleSaveBio = async () => {
    if (isSavingBio) return;

    try {
      setIsSavingBio(true);
      const bio = bioDraft.trim();
      const response = await userAPI.updateProfile({ bio });

      if (response.status !== 200) {
        throw new Error('Profile update failed');
      }

      dispatch(updateProfileField({ field: 'bio', value: bio }));
      setIsEditingBio(false);
      showSuccess('Bio updated successfully');
    } catch (error) {
      console.error('Error saving bio:', error);
      showError(isOfflineError(error) ? NO_INTERNET : 'Failed to update bio. Please try again.');
    } finally {
      setIsSavingBio(false);
    }
  };

  // `quiet`: keep what is on the screen while loading (a refresh); only a
  // list that has never arrived shows its skeleton.
  const fetchProfileData = React.useCallback(async () => {
    if (!myProfile?._id) return;
    const profileId = String(myProfile._id);
    const mine = () => known.current.id === profileId;
    const failed = (error: any) => {
      if (mine() && isOfflineError(error)) setOffline(true);
    };
    const arrived = () => {
      if (mine()) setOffline(false);
    };

    // Posts (for Posts and Images tabs)
    if (!known.current.posts) setPostsLoading(true);
    const loadPosts = api
      .get('/post/myPosts', { params: { profile: myProfile._id } })
      .then(res => {
        if (res.status === 200 && mine()) {
          known.current.posts = true;
          setPosts(Array.isArray(res.data) ? res.data : []);
          arrived();
        }
      })
      .catch(failed)
      .finally(() => mine() && setPostsLoading(false));

    // Connects
    if (!known.current.connects) setConnectsLoading(true);
    // Use server's expected query param `profile`
    const loadConnects = api
      .get('/connects/getConnects', { params: { profile: myProfile._id } })
      .then(res => {
        if (res.status === 200 && mine()) {
          const arr = Array.isArray(res.data) ? res.data : [];
          known.current.connects = true;
          setConnects(
            arr.length
              ? arr
              : Array.isArray(profileConnects)
              ? profileConnects
              : [],
          );
          arrived();
        }
      })
      .catch(error => {
        // Fallback to local profile state if request fails
        if (mine() && !known.current.connects) {
          setConnects(Array.isArray(profileConnects) ? profileConnects : []);
        }
        failed(error);
      })
      .finally(() => mine() && setConnectsLoading(false));

    // Videos (profile watch list)
    if (!known.current.videos) setVideosLoading(true);
    // Every video, as the website's profile lists them: /watch/profileWatch
    // answers three to a page, and only its first page was ever asked for.
    const loadVideos = api
      .get('/watch/myWatchs', { params: { profile: myProfile._id } })
      .then(res => {
        if (res.status === 200 && mine()) {
          const data = res.data.watchs || res.data || [];
          known.current.videos = true;
          setVideos(
            Array.isArray(data)
              ? data.filter(
                  (video: any) =>
                    String(video?.author?._id || video?.author || '') ===
                    profileId,
                )
              : [],
          );
          arrived();
        }
      })
      .catch(failed)
      .finally(() => mine() && setVideosLoading(false));

    // Images
    if (!known.current.images) setImagesLoading(true);
    const loadImages = api
      .get('/profile/getImages', { params: { profileId: myProfile._id } })
      .then(res => {
        if (res.status === 200 && Array.isArray(res.data) && mine()) {
          known.current.images = true;
          setImages(res.data.filter((p: any) => p?.photos).map((p: any) => p.photos));
          arrived();
        }
      })
      .catch(failed)
      .finally(() => mine() && setImagesLoading(false));

    await Promise.all([loadPosts, loadConnects, loadVideos, loadImages]);
  }, [myProfile?._id]);

  // Pull to refresh, and coming back online: the header as well as the lists.
  const refreshAll = React.useCallback(async () => {
    if (!myProfile?._id) return;
    await Promise.all([
      Promise.resolve()
        .then(() => userAPI.getProfile(String(myProfile._id)))
        .then((response: any) => {
          if (response?.data?._id && String(response.data._id) === known.current.id) {
            dispatch(setProfile(response.data));
          }
        })
        .catch(() => {}),
      fetchProfileData(),
    ]);
  }, [myProfile?._id, fetchProfileData, dispatch]);

  const onRefresh = React.useCallback(async () => {
    setRefreshing(true);
    await refreshAll();
    setRefreshing(false);
  }, [refreshAll]);

  // Offline: look again now and then, and as soon as the network changes.
  React.useEffect(() => {
    if (!offline) return undefined;
    const timer = setInterval(refreshAll, RETRY_OFFLINE_MS);
    let unsubscribe: undefined | (() => void);
    try {
      const NetInfo = require('@react-native-community/netinfo').default;
      let first = true; // the listener reports the current state at once
      unsubscribe = NetInfo.addEventListener((net: any) => {
        if (first) first = false;
        else if (net?.isConnected) refreshAll();
      });
    } catch {
      /* the timer still looks */
    }
    return () => {
      clearInterval(timer);
      unsubscribe?.();
    };
  }, [offline, refreshAll]);

  const handlePostDeleted = React.useCallback((postId: string) => {
    setPosts((prev: any[]) => prev.filter(post => post._id !== postId));
  }, []);

  const handlePostUpdated = React.useCallback((updatedPost: any) => {
    if (!updatedPost?._id) return;
    setPosts((prev: any[]) =>
      prev.map(post =>
        post?._id === updatedPost._id ? { ...post, ...updatedPost } : post,
      ),
    );
  }, []);

  const handleDisconnect = async (connectId: string) => {
    if (!connectId || disconnectLoadingId) return;

    setDisconnectLoadingId(connectId);
    try {
      await connectAPI.disconnect(connectId);
      const remainingConnects = connects.filter(
        connect => String(connect?._id) !== String(connectId),
      );
      setConnects(remainingConnects);
      if (Array.isArray(myProfile?.connects)) {
        dispatch(setProfile({ ...myProfile, connects: remainingConnects }));
      } else if (Array.isArray(myProfile?.friends)) {
        dispatch(setProfile({ ...myProfile, friends: remainingConnects }));
      }
    } catch (error: any) {
      Alert.alert(
        'Disconnect failed',
        isOfflineError(error) ? NO_INTERNET : error?.response?.data?.message || 'Unable to disconnect. Please try again.',
      );
    } finally {
      setDisconnectLoadingId(null);
    }
  };

  React.useEffect(() => {
    const sub = DeviceEventEmitter.addListener(
      POST_UPDATED_EVENT,
      handlePostUpdated,
    );
    return () => sub.remove();
  }, [handlePostUpdated]);

  // Show the saved copy at once, then bring it up to date.
  React.useEffect(() => {
    const id = String(myProfile?._id || '');
    known.current = { id, posts: false, connects: false, videos: false, images: false };
    setPosts([]);
    setConnects([]);
    setVideos([]);
    setImages([]);
    setSavedCover(undefined);
    setSavedAvatar(undefined);
    setOffline(false);
    if (!id) return undefined;
    let cancelled = false;
    (async () => {
      const saved = await cache.read().catch(() => null);
      if (cancelled) return;
      if (saved) {
        const has = known.current;
        if (saved.posts) {
          has.posts = true;
          setPosts(saved.posts);
          setPostsLoading(false);
        }
        if (saved.connects) {
          has.connects = true;
          setConnects(saved.connects);
          setConnectsLoading(false);
        }
        if (saved.videos) {
          has.videos = true;
          setVideos(saved.videos);
          setVideosLoading(false);
        }
        if (saved.images) {
          has.images = true;
          setImages(saved.images);
          setImagesLoading(false);
        }
        setSavedCover(saved.cover);
        setSavedAvatar(saved.avatar);
      }
      fetchProfileData();
    })();
    return () => {
      cancelled = true;
    };
  }, [fetchProfileData, cache]);

  // Save the page as it is used. A list is saved once it is known.
  React.useEffect(() => {
    const has = known.current;
    if (!myProfile?._id || has.id !== String(myProfile._id)) return undefined;
    if (!has.posts && !has.connects && !has.videos && !has.images) return undefined;
    const timer = setTimeout(() => {
      // Not a picture still being uploaded (a file on this phone).
      const profile: any = { ...myProfile };
      if (profile.profilePic && !/^(https?:|\/)/i.test(profile.profilePic)) delete profile.profilePic;
      if (profile.coverPic && !/^(https?:|\/)/i.test(profile.coverPic)) delete profile.coverPic;
      cache.write({
        profile,
        ...(has.posts ? { posts } : {}),
        ...(has.connects ? { connects } : {}),
        ...(has.videos ? { videos } : {}),
        ...(has.images ? { images } : {}),
      });
    }, 800);
    return () => clearTimeout(timer);
  }, [myProfile, posts, connects, videos, images, cache]);

  // The two pictures at the top get their own copies.
  React.useEffect(() => {
    if (!myProfile?._id || offline) return undefined;
    let cancelled = false;
    (async () => {
      const cover = myProfile.coverPic;
      if (cover && !isDefaultCoverUrl(cover)) await cache.keepPicture('cover', cover, screenImage(cover));
      const source: any = myProfile.profilePic ? getProfileImageSource(myProfile.profilePic, 400) : undefined;
      if (source?.uri) await cache.keepPicture('avatar', myProfile.profilePic, source.uri, source.headers);
      const saved = await cache.read();
      if (!cancelled) {
        setSavedCover(saved?.cover);
        setSavedAvatar(saved?.avatar);
      }
    })().catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [myProfile?._id, myProfile?.coverPic, myProfile?.profilePic, offline, cache]);

  const [isUploadingCover, setIsUploadingCover] = React.useState(false);
  const [isUploadingPP, setIsUploadingPP] = React.useState(false);

  const uploadToServer = async (
    formData: FormData,
    path: string,
    onProgress?: (progress: number) => void,
  ) => {
    // Requires auth header automatically via api instance
    const res = await api.post(path, formData, {
      headers: {
        'Content-Type': 'multipart/form-data',
      },
      onUploadProgress: (progressEvent: any) => {
        if (progressEvent.total && onProgress) {
          const percent = Math.round(
            (progressEvent.loaded * 100) / progressEvent.total,
          );
          onProgress(percent);
        }
      },
    });
    return res;
  };

  const handleProfileImageSelected = async (uri: string) => {
    if (!myProfile?._id) return;
    try {
      setIsUploadingPP(true);
      setUploadProgress(0);
      // Optimistic update - show the selected image immediately
      dispatch(updateProfilePic(uri));

      const fileName = `pp_${Date.now()}.jpg`;
      const file: any = {
        uri: Platform.OS === 'android' ? uri : uri.replace('file://', ''),
        type: 'image/jpeg',
        name: fileName,
      };
      const uploadFd = new FormData();
      uploadFd.append('image', file);
      const uploaded = await uploadToServer(
        uploadFd,
        '/upload/',
        setUploadProgress,
      );
      const uploadedUrl = uploaded?.data?.secure_url || uploaded?.data?.url;
      if (!uploadedUrl) throw new Error('Upload failed');

      const res = await api.post('/profile/update/profilePic', {
        profilePicUrl: uploadedUrl,
        type: 'profilePic',
      });
      if (res.status === 200) {
        // Instant update profile pic in Redux store with final URL
        dispatch(updateProfilePic(uploadedUrl));
      }
    } catch (e) {
      console.log('Profile picture upload error:', e);
      // Revert optimistic update on error
      if (myProfile?.profilePic) {
        dispatch(updateProfilePic(myProfile.profilePic));
      }
      Alert.alert(
        'Upload Failed',
        'Failed to upload profile picture. Please check your internet connection and try again.',
        [{ text: 'OK' }],
      );
    } finally {
      setIsUploadingPP(false);
      setUploadProgress(0);
    }
  };

  const handleCoverImageSelected = async (uri: string) => {
    if (!myProfile?._id) return;
    try {
      setIsUploadingCover(true);
      setUploadProgress(0);
      // Optimistic update - show the selected image immediately
      dispatch(updateCoverPic(uri));

      const fileName = `cover_${Date.now()}.jpg`;
      const file: any = {
        uri: Platform.OS === 'android' ? uri : uri.replace('file://', ''),
        type: 'image/jpeg',
        name: fileName,
      };
      const uploadFd = new FormData();
      uploadFd.append('image', file);
      const uploaded = await uploadToServer(
        uploadFd,
        '/upload/',
        setUploadProgress,
      );
      const uploadedUrl = uploaded?.data?.secure_url || uploaded?.data?.url;
      if (!uploadedUrl) throw new Error('Upload failed');

      // Update profile cover URL (send as multipart/form-data to satisfy multer)
      const updateFd = new FormData();
      updateFd.append('profile', String(myProfile._id));
      updateFd.append('coverPicUrl', String(uploadedUrl));
      const res = await api.post('/profile/update/coverPic', updateFd, {
        headers: { 'Content-Type': 'multipart/form-data' },
      });
      if (res.status === 200) {
        // Instant update cover pic in Redux store with final URL
        dispatch(updateCoverPic(uploadedUrl));
      }
    } catch (e) {
      console.log('Cover picture upload error:', e);
      // Revert optimistic update on error
      if (myProfile?.coverPic) {
        dispatch(updateCoverPic(myProfile.coverPic));
      }
      Alert.alert(
        'Upload Failed',
        'Failed to upload cover picture. Please check your internet connection and try again.',
        [{ text: 'OK' }],
      );
    } finally {
      setIsUploadingCover(false);
      setUploadProgress(0);
    }
  };

  const onUploadCover = () => {
    setShowCoverCropModal(true);
  };

  const onUploadProfilePic = () => {
    setShowProfileCropModal(true);
  };

  const renderPosts = () => (
    <View>
      {postsLoading && <PostSkeleton count={2} />}
      {!postsLoading && posts.length === 0 && (
        <View
          style={[
            styles.placeholderCard,
            {
              backgroundColor: glassFill(themeColors.surface.secondary),
              borderColor: glassHairline(themeColors),
            },
          ]}
        >
          <Text
            style={[
              styles.placeholderText,
              { color: themeColors.text.primary },
            ]}
          >
            {offline && !known.current.posts ? 'Connect to the internet to load your posts.' : 'No posts yet.'}
          </Text>
        </View>
      )}
      {!postsLoading &&
        posts.slice(0, shownPostCount).map((p: any) => (
          <PostItem
            key={p._id}
            data={p}
            onPostDeleted={handlePostDeleted}
            onPostUpdated={handlePostUpdated}
          />
        ))}
    </View>
  );

  const tabs: {
    key: TabKey;
    label: string;
    count?: number;
    render: () => React.ReactNode;
  }[] = [
    {
      key: 'About',
      label: 'About',
      render: () => (
        <View style={{ gap: 10 }}>
          <View
            style={[
              styles.detailsCard,
              {
                backgroundColor: glassFill(themeColors.surface.secondary),
                borderColor: glassHairline(themeColors),
              },
            ]}
          >
            {myProfile?.bio && (
              <View style={styles.detailsItem}>
                <Icon
                  name="info"
                  size={20}
                  color={themeColors.text.secondary}
                />
                <Text
                  style={[
                    styles.detailsText,
                    { color: themeColors.text.primary },
                  ]}
                >
                  <Text
                    style={[
                      styles.detailsStrong,
                      { color: themeColors.text.primary },
                    ]}
                  >
                    {myProfile.bio}
                  </Text>
                </Text>
              </View>
            )}

            {Array.isArray(myProfile?.workPlaces) &&
              myProfile.workPlaces.map((wp: any, idx: number) => (
                <View key={`wp-${idx}`} style={styles.detailsItem}>
                  <Icon
                    name="work"
                    size={20}
                    color={themeColors.text.secondary}
                  />
                  <Text
                    style={[
                      styles.detailsText,
                      { color: themeColors.text.primary },
                    ]}
                  >
                    <Text>
                      {wp?.designation ? `${wp.designation} at ` : ''}
                    </Text>
                    <Text
                      style={[
                        styles.detailsStrong,
                        { color: themeColors.text.primary },
                      ]}
                    >
                      {wp?.name || 'Unknown workplace'}
                    </Text>
                  </Text>
                </View>
              ))}

            {Array.isArray(myProfile?.schools) &&
              myProfile.schools.map((sc: any, idx: number) => (
                <View key={`sc-${idx}`} style={styles.detailsItem}>
                  <Icon
                    name="school"
                    size={20}
                    color={themeColors.text.secondary}
                  />
                  <Text
                    style={[
                      styles.detailsText,
                      { color: themeColors.text.primary },
                    ]}
                  >
                    Studied at{' '}
                    <Text
                      style={[
                        styles.detailsStrong,
                        { color: themeColors.text.primary },
                      ]}
                    >
                      {sc?.name || 'Unknown school'}
                    </Text>
                    {sc?.degree ? (
                      <Text
                        style={[
                          styles.detailsMuted,
                          { color: themeColors.text.tertiary },
                        ]}
                      >
                        {' '}
                        ({sc.degree})
                      </Text>
                    ) : null}
                  </Text>
                </View>
              ))}

            {!!myProfile?.presentAddress && (
              <View style={styles.detailsItem}>
                <Icon
                  name="home"
                  size={20}
                  color={themeColors.text.secondary}
                />
                <Text
                  style={[
                    styles.detailsText,
                    { color: themeColors.text.primary },
                  ]}
                >
                  Lives in{' '}
                  <Text
                    style={[
                      styles.detailsStrong,
                      { color: themeColors.text.primary },
                    ]}
                  >
                    {myProfile.presentAddress}
                  </Text>
                </Text>
              </View>
            )}

            {!!myProfile?.permanentAddress && (
              <View style={styles.detailsItem}>
                <Icon
                  name="public"
                  size={20}
                  color={themeColors.text.secondary}
                />
                <Text
                  style={[
                    styles.detailsText,
                    { color: themeColors.text.primary },
                  ]}
                >
                  From{' '}
                  <Text
                    style={[
                      styles.detailsStrong,
                      { color: themeColors.text.primary },
                    ]}
                  >
                    {myProfile.permanentAddress}
                  </Text>
                </Text>
              </View>
            )}

            {formatMonthYear(myProfile?.user?.createdAt || myProfile?.createdAt) !== 'Unknown' ? (
            <View style={styles.detailsItem}>
              <Icon
                name="schedule"
                size={20}
                color={themeColors.text.secondary}
              />
              <Text
                style={[
                  styles.detailsText,
                  { color: themeColors.text.primary },
                ]}
              >
                Joined{' '}
                <Text
                  style={[
                    styles.detailsStrong,
                    { color: themeColors.text.primary },
                  ]}
                >
                  {formatMonthYear(
                    myProfile?.user?.createdAt || myProfile?.createdAt,
                  )}
                </Text>
              </Text>
            </View>
            ) : null}
          </View>
          {renderPosts()}
        </View>
      ),
    },
    {
      key: 'Posts',
      label: 'Posts',
      count: posts.length || undefined,
      render: renderPosts,
    },
    {
      key: 'Connects',
      label: 'Connects',
      count: (connectsLoading ? connectsCount : connects.length) || undefined,
      render: () => (
        <View style={{ gap: 10 }}>
          {connectsLoading && <ProfileConnectsSkeleton count={4} showAction />}
          {!connectsLoading && connects.length === 0 && (
            <View
              style={[
                styles.placeholderCard,
                {
                  backgroundColor: glassFill(themeColors.surface.secondary),
                  borderColor: glassHairline(themeColors),
                },
              ]}
            >
              <Text
                style={[
                  styles.placeholderText,
                  { color: themeColors.text.primary },
                ]}
              >
                {offline && !known.current.connects ? 'Connect to the internet to load your connects.' : 'No connects found.'}
              </Text>
            </View>
          )}
          {!connectsLoading && connects.length > 0 && (
            <View style={styles.connectsGrid}>
              {connects.map((f: any) => {
                const userName =
                  f.fullName ||
                  (f.user
                    ? `${f.user.firstName || ''} ${f.user.surname || ''}`.trim()
                    : f.username) ||
                  'Unknown';
                const pp = f.profilePic || (f.user && f.user.profilePic);
                return (
                  <View
                    key={f._id || userName}
                    style={[
                      styles.connectItem,
                      {
                        backgroundColor: glassFill(themeColors.surface.secondary),
                        borderColor: glassHairline(themeColors),
                      },
                    ]}
                  >
                    <TouchableOpacity
                      style={styles.connectProfileButton}
                      onPress={() => {
                        if (connectProfileLoadingId || disconnectLoadingId) return;
                        setConnectProfileLoadingId(f._id);
                        (navigation as any).navigate('ConnectProfile', {
                          connectId: String(f._id),
                          connectData: f,
                        });
                      }}
                      disabled={Boolean(connectProfileLoadingId || disconnectLoadingId)}
                    >
                      {connectProfileLoadingId === f._id && (
                        <ActivityIndicator
                          size="small"
                          color={themeColors.primary}
                          style={styles.connectProfileLoading}
                        />
                      )}
                      <View
                        style={[
                          styles.connectAvatarWrap,
                          { backgroundColor: glassFill(themeColors.surface.secondary) },
                        ]}
                      >
                        {pp ? (
                          <ProfileImage
                            uri={pp}
                            pixelSize={120}
                            style={styles.connectAvatar}
                          />
                        ) : (
                          <View
                            style={[
                              styles.connectAvatar,
                              { backgroundColor: themeColors.gray[400] },
                            ]}
                          />
                        )}
                      </View>
                      <Text
                        style={[
                          styles.connectName,
                          { color: themeColors.text.primary },
                        ]}
                        numberOfLines={1}
                      >
                        {userName}
                      </Text>
                      {Array.isArray(f.relationshipTypes) && f.relationshipTypes.length > 0 && (
                        <Text
                          style={[
                            styles.connectRelationship,
                            { color: themeColors.text.secondary },
                          ]}
                          numberOfLines={2}
                        >
                          {f.relationshipTypes.join(', ')}
                        </Text>
                      )}
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={[
                        styles.disconnectButton,
                        { backgroundColor: themeColors.status.error },
                      ]}
                      onPress={() => handleDisconnect(f._id)}
                      disabled={Boolean(disconnectLoadingId || connectProfileLoadingId)}
                    >
                      {disconnectLoadingId === f._id ? (
                        <ActivityIndicator
                          size="small"
                          color={themeColors.text.inverse}
                        />
                      ) : (
                        <Text
                          style={[
                            styles.disconnectButtonText,
                            { color: themeColors.text.inverse },
                          ]}
                        >
                          Disconnect
                        </Text>
                      )}
                    </TouchableOpacity>
                  </View>
                );
              })}
            </View>
          )}
        </View>
      ),
    },
    {
      key: 'Images',
      label: 'Images',
      count: images.length || undefined,
      render: () => (
        <View>
          {imagesLoading ? (
            <ProfileMediaSkeleton count={2} />
          ) : images.length === 0 ? (
            <View
              style={[
                styles.placeholderCard,
                {
                  backgroundColor: glassFill(themeColors.surface.secondary),
                  borderColor: glassHairline(themeColors),
                },
              ]}
            >
              <Text
                style={[
                  styles.placeholderText,
                  { color: themeColors.text.primary },
                ]}
              >
                {offline && !known.current.images ? 'Connect to the internet to load your images.' : 'No images found.'}
              </Text>
            </View>
          ) : (
            <View>
              {images.map((uri, idx) => (
                <TouchableOpacity
                  key={uri + idx}
                  onPress={() => {
                    setImageViewerIndex(idx);
                    setImageViewerOpen(true);
                  }}
                >
                  <View
                    style={[
                      styles.mediaCard,
                      {
                        backgroundColor: glassFill(themeColors.surface.secondary),
                        borderColor: glassHairline(themeColors),
                      },
                    ]}
                  >
                    {isVideoFileUrl(uri) ? (
                      <PostVideo uri={uri} style={styles.mediaImage} still />
                    ) : (
                      <Image source={{ uri: screenImage(uri) }} style={styles.mediaImage} />
                    )}
                  </View>
                </TouchableOpacity>
              ))}
            </View>
          )}

          <Modal
            visible={imageViewerOpen}
            transparent
            animationType="fade"
            onRequestClose={() => setImageViewerOpen(false)}
          >
            <View style={styles.viewerOverlay}>
              <TouchableOpacity
                style={styles.viewerClose}
                onPress={() => setImageViewerOpen(false)}
              >
                <Icon
                  name="close"
                  size={24}
                  color={themeColors.text.secondary}
                />
              </TouchableOpacity>
              <View style={styles.viewerContent}>
                <TouchableOpacity
                  style={styles.viewerNavLeft}
                  onPress={() => setImageViewerIndex(i => Math.max(0, i - 1))}
                >
                  <Icon
                    name="chevron-left"
                    size={28}
                    color={themeColors.text.secondary}
                  />
                </TouchableOpacity>
                {isVideoFileUrl(images[imageViewerIndex]) ? (
                  <PostVideo
                    key={imageViewerIndex}
                    uri={images[imageViewerIndex]}
                    style={styles.mediaImage}
                    autoPlay
                  />
                ) : (
                  <Image
                    source={{ uri: viewerImage(images[imageViewerIndex]) }}
                    style={styles.mediaImage}
                  />
                )}
                <TouchableOpacity
                  style={styles.viewerNavRight}
                  onPress={() =>
                    setImageViewerIndex(i => Math.min(images.length - 1, i + 1))
                  }
                >
                  <Icon
                    name="chevron-right"
                    size={28}
                    color={themeColors.text.secondary}
                  />
                </TouchableOpacity>
              </View>
              <Text
                style={[
                  styles.viewerCounter,
                  { color: themeColors.text.primary },
                ]}
              >
                {imageViewerIndex + 1} / {images.length}
              </Text>
            </View>
          </Modal>
        </View>
      ),
    },
    {
      key: 'Videos',
      label: 'Videos',
      count: videos.length || undefined,
      render: () => (
        <View>
          {videosLoading && <ProfileMediaSkeleton count={2} variant="video" />}
          {!videosLoading && videos.length === 0 && (
            <View
              style={[
                styles.placeholderCard,
                {
                  backgroundColor: glassFill(themeColors.surface.secondary),
                  borderColor: glassHairline(themeColors),
                },
              ]}
            >
              <Text
                style={[
                  styles.placeholderText,
                  { color: themeColors.text.primary },
                ]}
              >
                {offline && !known.current.videos ? 'Connect to the internet to load your videos.' : 'No videos found.'}
              </Text>
            </View>
          )}
          {!videosLoading && videos.length > 0 && (
            <View>
              {videos.slice(0, shownVideoCount).map((v: any) => {
                return (
                  <ProfileVideoCard
                    key={v._id}
                    video={v}
                    profileId={myProfile._id}
                    canDelete
                    onOpen={() =>
                      (navigation as any).navigate('SingleWatch', {
                        watchId: v._id,
                      })
                    }
                    onDeleted={watchId =>
                      setVideos(prev =>
                        prev.filter(video => video._id !== watchId),
                      )
                    }
                  />
                );
              })}
            </View>
          )}
        </View>
      ),
    },
  ];

  if (!myProfile?._id) {
    return <ProfileSkeleton own />;
  }

  return (
    <GlassBackground>
    <ScrollView
      {...tabBarScroll}
      style={[
        styles.container,
        { backgroundColor: 'transparent' },
      ]}
      contentContainerStyle={{ paddingBottom: 80 }}
      showsVerticalScrollIndicator={false}
      refreshControl={
        <RefreshControl
          refreshing={refreshing}
          onRefresh={onRefresh}
          colors={[themeColors.text.secondary]}
        />
      }
    >
      <View
        style={[
          styles.profileHeader,
          { backgroundColor: glassFill(themeColors.surface.header) },
        ]}
      >
        <View
          style={[
            styles.coverContainer,
            { backgroundColor: themeColors.gray[200] },
          ]}
        >
          {!isDefaultCoverUrl(myProfile?.coverPic) ? (
            <ImageWithSkeleton
              source={{
                uri:
                  savedCover && savedCover.url === myProfile?.coverPic
                    ? savedCover.file
                    : screenImage(myProfile?.coverPic || ''),
              }}
              style={[styles.cover, { height: coverHeight }]}
            />
          ) : (
            <ImageWithSkeleton
              source={DEFAULT_COVER_ASSET}
              resizeMode="cover"
              style={[styles.cover, { height: coverHeight }]}
            />
          )}
          {isUploadingCover && (
            <View style={[styles.coverUploadOverlay, { height: coverHeight }]}>
              <ActivityIndicator
                size="large"
                color={themeColors.text.inverse}
              />
              <Text
                style={[
                  styles.uploadOverlayText,
                  { color: themeColors.text.inverse },
                ]}
              >
                {uploadProgress > 0 ? `${uploadProgress}%` : 'Uploading...'}
              </Text>
            </View>
          )}
          <TouchableOpacity
            style={[
              styles.uploadCoverBtn,
              { backgroundColor: glassFill(themeColors.surface.secondary) },
            ]}
            onPress={onUploadCover}
            disabled={isUploadingCover}
            activeOpacity={0.8}
            hitSlop={{ top: 12, left: 12, right: 12, bottom: 12 }}
          >
            <Icon
              name="photo-camera"
              color={themeColors.text.secondary}
              size={18}
            />
            <Text
              style={[
                styles.uploadCoverText,
                { color: themeColors.text.secondary },
              ]}
            >
              {isUploadingCover ? 'Uploading...' : 'Edit cover photo'}
            </Text>
            {isUploadingCover && (
              <ActivityIndicator
                size="small"
                color={themeColors.text.secondary}
                style={{ marginLeft: 6 }}
              />
            )}
          </TouchableOpacity>
        </View>

        <View
          style={[
            styles.profileInfoContainer,
            {
              marginTop: infoOverlap,
              borderBottomColor: glassHairline(themeColors),
            },
          ]}
          pointerEvents="box-none"
        >
          <View
            style={[
              styles.profilePicSection,
              { height: avatarSize, width: avatarSize },
            ]}
          >
            <View
              style={[
                styles.avatarWrapper,
                {
                  height: avatarSize,
                  width: avatarSize,
                  borderRadius: avatarSize / 2,
                  borderColor: themeColors.gray[400],
                  backgroundColor: glassFill(themeColors.surface.secondary),
                },
                myProfile?.hasStory ? styles.avatarWithStory : undefined,
              ]}
            >
              {savedAvatar && savedAvatar.url === myProfile?.profilePic ? (
                <ImageWithSkeleton source={{ uri: savedAvatar.file }} style={styles.avatar} />
              ) : myProfile?.profilePic ? (
                <ProfileImageWithSkeleton
                  uri={myProfile.profilePic}
                  pixelSize={400}
                  style={styles.avatar}
                />
              ) : myProfile?._id ? (
                // No photo yet: the default avatar, not an empty circle.
                <ProfileImage uri={null} style={styles.avatar} />
              ) : (
                <View
                  style={[
                    styles.avatarPlaceholder,
                    { backgroundColor: themeColors.gray[300] },
                  ]}
                />
              )}
              {isUploadingPP && (
                <View
                  style={[
                    styles.uploadOverlay,
                    { borderRadius: avatarSize / 2 },
                  ]}
                >
                  <ActivityIndicator
                    size="large"
                    color={themeColors.text.inverse}
                  />
                  <Text
                    style={[
                      styles.uploadOverlayText,
                      { color: themeColors.text.inverse },
                    ]}
                  >
                    {uploadProgress > 0 ? `${uploadProgress}%` : 'Uploading...'}
                  </Text>
                </View>
              )}
            </View>
            <Pressable
              style={[
                styles.uploadPPBtn,
                { backgroundColor: glassFill(themeColors.surface.secondary) },
              ]}
              onPress={onUploadProfilePic}
              disabled={isUploadingPP}
            >
              {isUploadingPP ? (
                <ActivityIndicator
                  size="small"
                  color={themeColors.text.secondary}
                />
              ) : (
                <Icon
                  name="photo-camera"
                  color={themeColors.text.secondary}
                  size={18}
                />
              )}
            </Pressable>
          </View>

          <View style={styles.profileInfo}>
            <View style={styles.profileNameBlock}>
            <VerifiedName
              name={myProfile?.fullName || 'My Profile'}
              verified={myProfile?.isVerified}
              verifiedColor={themeColors.primary}
              textStyle={[
                styles.fullName,
                isSmall ? { fontSize: 20 } : null,
                { color: themeColors.text.primary },
              ]}
              numberOfLines={2}
            />
              {displayedConnectsCount > 0 ? (
                <Text
                  style={[
                    styles.connectsCount,
                    { color: themeColors.text.secondary },
                  ]}
                >
                  {displayedConnectsCount} connects
                </Text>
              ) : null}
              <View style={styles.followStats}>
                <Text
                  style={[
                    styles.connectsCount,
                    styles.followStat,
                    { color: themeColors.text.secondary },
                  ]}
                >
                  {followersCount} followers
                </Text>
                <Text
                  style={[
                    styles.connectsCount,
                    styles.followStat,
                    { color: themeColors.text.secondary },
                  ]}
                >
                  {followingCount} following
                </Text>
              </View>
            </View>

            <View
              style={[
                styles.bioSection,
                {
                  backgroundColor: glassFill(themeColors.surface.secondary),
                  borderColor: glassHairline(themeColors),
                },
              ]}
            >
              {isEditingBio ? (
                <View style={styles.bioEditor}>
                  <TextInput
                    value={bioDraft}
                    onChangeText={setBioDraft}
                    placeholder="Tell people about yourself"
                    placeholderTextColor={themeColors.text.tertiary}
                    multiline
                    maxLength={500}
                    autoFocus
                    style={[
                      styles.bioInput,
                      {
                        color: themeColors.text.primary,
                        borderColor: glassHairline(themeColors),
                        backgroundColor: glassFill(themeColors.surface.primary),
                      },
                    ]}
                  />
                  <View style={styles.bioEditorActions}>
                    <Pressable
                      onPress={handleCancelBioEdit}
                      disabled={isSavingBio}
                      style={[
                        styles.bioEditorButton,
                        { borderColor: glassHairline(themeColors) },
                      ]}
                    >
                      <Text style={{ color: themeColors.text.secondary }}>
                        Cancel
                      </Text>
                    </Pressable>
                    <Pressable
                      onPress={handleSaveBio}
                      disabled={isSavingBio}
                      style={[
                        styles.bioEditorButton,
                        { backgroundColor: themeColors.primary },
                      ]}
                    >
                      <Text style={{ color: themeColors.text.inverse }}>
                        {isSavingBio ? 'Saving...' : 'Save'}
                      </Text>
                    </Pressable>
                  </View>
                </View>
              ) : myProfile?.bio ? (
                <>
                  <Text
                    style={[
                      styles.bioText,
                      { color: themeColors.text.primary },
                    ]}
                    numberOfLines={showFullBio ? undefined : 3}
                  >
                    {myProfile.bio}
                  </Text>
                  {myProfile.bio.length > 100 && (
                    <TouchableOpacity
                      style={[
                        styles.bioToggleButton,
                        { backgroundColor: glassFill(themeColors.surface.secondary) },
                      ]}
                      onPress={() => setShowFullBio(!showFullBio)}
                    >
                      <Text
                        style={[
                          styles.bioToggleText,
                          { color: themeColors.text.secondary },
                        ]}
                      >
                        {showFullBio ? 'Show Less' : 'Show More'}
                      </Text>
                    </TouchableOpacity>
                  )}
                </>
              ) : (
                <Text
                  style={[
                    styles.bioPlaceholder,
                    { color: themeColors.text.tertiary },
                  ]}
                >
                  Add a bio to tell people about yourself
                </Text>
              )}
              <TouchableOpacity
                style={[
                  styles.editBioButton,
                  { backgroundColor: glassFill(themeColors.surface.secondary) },
                ]}
                onPress={handleEditBio}
              >
                <Icon
                  name="edit"
                  size={16}
                  color={themeColors.text.secondary}
                />
                <Text
                  style={[
                    styles.editBioText,
                    { color: themeColors.text.secondary },
                  ]}
                >
                  Edit Bio
                </Text>
              </TouchableOpacity>
            </View>

            <View style={styles.profileButtons}>
              <Pressable
                style={[
                  styles.button,
                  styles.primaryButton,
                  { backgroundColor: themeColors.primary },
                ]}
                onPress={() => setShowCreateStoryModal(true)}
              >
                <Icon
                  name="add-circle"
                  size={18}
                  color={themeColors.text.inverse}
                />
                <Text
                  style={[
                    styles.buttonText,
                    { color: themeColors.text.inverse },
                  ]}
                >
                  Add to story
                </Text>
              </Pressable>
              <Pressable
                style={[
                  styles.button,
                  styles.secondaryButton,
                  { backgroundColor: glassFill(themeColors.surface.secondary) },
                ]}
                onPress={() => {
                  (navigation as any).navigate('Settings', {
                    tab: 'profile',
                  });
                }}
              >
                <Icon
                  name="edit"
                  size={18}
                  color={themeColors.text.secondary}
                />
                <Text
                  style={[
                    styles.buttonText,
                    { color: themeColors.text.secondary },
                  ]}
                >
                  Edit profile
                </Text>
              </Pressable>
            </View>
          </View>
        </View>

        {offline ? (
          <View
            style={[styles.offlineNote, { backgroundColor: glassFill(themeColors.surface.secondary) }]}
            accessibilityRole="alert"
          >
            <Icon name="cloud-off" size={16} color={themeColors.text.secondary} />
            <Text style={[styles.offlineText, { color: themeColors.text.secondary }]}>
              No internet. Showing what was saved on this phone.
            </Text>
          </View>
        ) : null}

        <View style={styles.tabRow}>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.tabNavigator}
          >
            {tabs.map(({ key, label, count }) => (
              <Pressable
                key={key}
                onPress={() => setActiveTab(key)}
                style={[
                  styles.tabItem,
                  activeTab === key && [
                    styles.activeTabItem,
                    { backgroundColor: glassFill(themeColors.surface.secondary) },
                  ],
                ]}
              >
                <View style={styles.tabLabelRow}>
                  <Text
                    style={[
                      styles.tabText,
                      { color: themeColors.text.primary },
                      activeTab === key && styles.activeTabText,
                    ]}
                  >
                    {label}
                  </Text>
                  {typeof count === 'number' && count > 0 && (
                    <View
                      style={[
                        styles.countBadge,
                        { backgroundColor: glassFill(themeColors.surface.secondary) },
                      ]}
                    >
                      <Text
                        style={[
                          styles.countBadgeText,
                          { color: themeColors.text.secondary },
                        ]}
                      >
                        {count}
                      </Text>
                    </View>
                  )}
                </View>
              </Pressable>
            ))}
          </ScrollView>
          <View
            style={[
              styles.optionsMenu,
              { backgroundColor: glassFill(themeColors.surface.secondary) },
            ]}
          >
            <Icon
              name="more-horiz"
              size={22}
              color={themeColors.text.secondary}
            />
          </View>
        </View>
      </View>

      <View style={styles.profileContentContainer}>
        {tabs.find(t => t.key === activeTab)?.render()}
      </View>

      {/* Image Crop Modals */}
      <ImageCropModal
        visible={showProfileCropModal}
        onClose={() => setShowProfileCropModal(false)}
        onImageSelected={handleProfileImageSelected}
        type="profile"
        aspectRatio={[1, 1]}
      />

      <ImageCropModal
        visible={showCoverCropModal}
        onClose={() => setShowCoverCropModal(false)}
        onImageSelected={handleCoverImageSelected}
        type="cover"
        aspectRatio={[16, 9]}
      />
      <CreateStoryModal
        visible={showCreateStoryModal}
        onClose={() => setShowCreateStoryModal(false)}
        profileData={myProfile}
      />
    </ScrollView>
    </GlassBackground>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  contentContainer: {
    paddingBottom: 24,
  },
  profileHeader: {
    marginBottom: 15,
  },
  coverContainer: {
    width: '100%',
    overflow: 'hidden',
    borderBottomLeftRadius: 10,
    borderBottomRightRadius: 10,
    position: 'relative',
  },
  cover: {
    width: '100%',
    height: 220,
  },
  coverPlaceholder: {
    // backgroundColor will be set dynamically
  },
  uploadCoverBtn: {
    position: 'absolute',
    right: 16,
    top: 16,
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 6,
    paddingHorizontal: 10,
    borderRadius: 8,
    zIndex: 5,
  },
  uploadCoverText: {
    marginLeft: 6,
    fontSize: 12,
  },
  profileInfoContainer: {
    width: '94%',
    alignSelf: 'center',
    borderBottomWidth: 1,
    paddingBottom: 20,
    flexDirection: 'column',
    alignItems: 'center',
  },
  profilePicSection: {
    position: 'relative',
    height: 190,
    width: 170,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarWrapper: {
    height: 170,
    width: 170,
    borderRadius: 85,
    overflow: 'hidden',
    borderWidth: 3.5,
    marginBottom: 20,
  },
  avatarWithStory: {
    borderColor: '#06ACCE',
  },
  avatar: {
    width: '100%',
    height: '100%',
  },
  avatarPlaceholder: {
    flex: 1,
  },
  uploadPPBtn: {
    position: 'absolute',
    bottom: 20,
    right: 4,
    padding: 8,
    borderRadius: 20,
  },
  profileInfo: {
    width: '100%',
    flex: 1,
    flexDirection: 'column',
    alignItems: 'center',
    justifyContent: 'flex-start',
  },
  profileNameBlock: {
    flexDirection: 'column',
    width: '100%',
    alignItems: 'center',
    marginTop: 10,
  },
  fullName: {
    fontWeight: 'bold',
    fontSize: 22,
    textAlign: 'center',
    textTransform: 'capitalize',
  },
  connectsCount: {
    marginTop: 4,
    textAlign: 'center',
  },
  followStats: {
    flexDirection: 'row',
    justifyContent: 'center',
    marginTop: 4,
  },
  followStat: {
    marginHorizontal: 6,
  },
  profileButtons: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-start',
    marginTop: 10,
  },
  button: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 6,
    paddingHorizontal: 10,
    borderRadius: 6,
    marginLeft: 6,
  },
  primaryButton: {
    // backgroundColor will be set dynamically
  },
  secondaryButton: {
    // backgroundColor will be set dynamically
  },
  iconButton: {
    padding: 8,
    borderRadius: 6,
    marginLeft: 6,
    marginTop: 30,
  },
  buttonText: {
    marginLeft: 6,
    fontWeight: '600',
  },
  tabNavigator: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingBottom: 8,
    paddingTop: 2,
  },
  tabRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
  },
  tabItem: {
    paddingVertical: 10,
    paddingHorizontal: 12,
    marginRight: 6,
    borderRadius: 6,
  },
  tabLabelRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  activeTabItem: {
    borderRadius: 10,
  },
  tabText: {
    // color will be set dynamically
  },
  activeTabText: {
    fontWeight: '700',
  },
  countBadge: {
    marginLeft: 6,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 10,
  },
  countBadgeText: {
    fontSize: 12,
    fontWeight: '700',
  },
  optionsMenu: {
    marginLeft: 'auto',
    padding: 8,
    borderRadius: 6,
  },
  offlineNote: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    marginHorizontal: 12,
    marginTop: 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 10,
  },
  offlineText: { fontSize: 13, flexShrink: 1 },
  profileContentContainer: {
    paddingVertical: 8,
    paddingHorizontal: GLASS_SIZE.tabBarSide,
    gap: 0,
  },
  placeholderCard: {
    borderRadius: 10,
    padding: 16,
    borderWidth: 1,
    // backgroundColor and borderColor will be set dynamically
  },
  detailsCard: {
    borderRadius: 10,
    padding: 16,
    borderWidth: 1,
    gap: 12,
    // backgroundColor and borderColor will be set dynamically
  },
  detailsItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  detailsText: {
    flexShrink: 1,
    // color will be set dynamically
  },
  detailsStrong: {
    fontWeight: '700',
    // color will be set dynamically
  },
  detailsMuted: {
    // color will be set dynamically
  },
  connectsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
  },
  connectItem: {
    width: '48%',
    borderRadius: 10,
    padding: 12,
    marginBottom: 10,
    borderWidth: 1,
    alignItems: 'center',
    // backgroundColor and borderColor will be set dynamically
  },
  connectProfileButton: {
    width: '100%',
    alignItems: 'center',
  },
  connectProfileLoading: {
    position: 'absolute',
    top: 8,
    right: 8,
  },
  connectAvatarWrap: {
    width: 64,
    height: 64,
    borderRadius: 32,
    overflow: 'hidden',
    marginBottom: 8,
    // backgroundColor will be set dynamically
  },
  connectAvatar: {
    width: '100%',
    height: '100%',
  },
  connectName: {
    fontWeight: '600',
    // color will be set dynamically
  },
  connectRelationship: {
    marginTop: 3,
    fontSize: 12,
    textAlign: 'center',
  },
  disconnectButton: {
    width: '100%',
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 34,
    marginTop: 10,
    paddingHorizontal: 8,
    borderRadius: 6,
  },
  disconnectButtonText: {
    fontWeight: '600',
  },
  imageGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
  },
  imageThumb: {
    width: '32%',
    aspectRatio: 1,
    marginBottom: 8,
    borderRadius: 8,
    // backgroundColor will be set dynamically
  },
  mediaCard: {
    borderRadius: 10,
    borderWidth: 1,
    marginBottom: 12,
    overflow: 'hidden',
    // backgroundColor and borderColor will be set dynamically
  },
  mediaImage: {
    width: '100%',
    aspectRatio: 1,
    backgroundColor: '#000',
  },
  viewerOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.9)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 12,
  },
  viewerClose: {
    position: 'absolute',
    top: 30,
    right: 20,
    padding: 8,
    backgroundColor: 'rgba(255,255,255,0.15)',
    borderRadius: 16,
  },
  viewerContent: {
    width: '100%',
    height: '70%',
    alignItems: 'center',
    justifyContent: 'center',
    flexDirection: 'row',
  },
  viewerNavLeft: {
    padding: 10,
  },
  viewerNavRight: {
    padding: 10,
  },
  viewerImage: {
    width: '80%',
    height: '100%',
    resizeMode: 'contain',
  },
  viewerCounter: {
    position: 'absolute',
    bottom: 20,
    // color will be set dynamically
  },
  videoThumbWrap: {
    width: '32%',
    aspectRatio: 1,
    marginBottom: 8,
    borderRadius: 8,
    overflow: 'hidden',
    position: 'relative',
    // backgroundColor will be set dynamically
  },
  playBadge: {
    position: 'absolute',
    right: 6,
    bottom: 6,
    backgroundColor: 'rgba(0,0,0,0.4)',
    borderRadius: 12,
    padding: 2,
  },
  placeholderText: {
    // color will be set dynamically
  },
  bioSection: {
    marginTop: 10,
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderRadius: 12,
    borderWidth: 1,
    width: '100%',
    alignSelf: 'center',
    minHeight: 60,
  },
  bioEditor: {
    width: '100%',
  },
  bioInput: {
    minHeight: 90,
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
    textAlignVertical: 'top',
  },
  bioEditorActions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 8,
    marginTop: 10,
  },
  bioEditorButton: {
    minWidth: 78,
    alignItems: 'center',
    borderRadius: 6,
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  bioText: {
    fontSize: 14,
    textAlign: 'center',
    lineHeight: 20,
    marginBottom: 8,
    // color will be set dynamically
  },
  bioPlaceholder: {
    fontSize: 14,
    textAlign: 'center',
    marginBottom: 10,
    fontStyle: 'italic',
    // color will be set dynamically
  },
  editBioButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 6,
    paddingHorizontal: 12,
    borderRadius: 6,
    alignSelf: 'center',
  },
  editBioText: {
    marginLeft: 6,
    fontSize: 12,
    fontWeight: '600',
    // color will be set dynamically
  },
  bioToggleButton: {
    paddingVertical: 4,
    paddingHorizontal: 10,
    borderRadius: 6,
    alignSelf: 'center',
    marginTop: 8,
  },
  bioToggleText: {
    fontSize: 12,
    fontWeight: '600',
    // color will be set dynamically
  },
  uploadOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: 'rgba(0, 0, 0, 0.6)',
    justifyContent: 'center',
    alignItems: 'center',
    zIndex: 10,
  },
  coverUploadOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    backgroundColor: 'rgba(0, 0, 0, 0.6)',
    justifyContent: 'center',
    alignItems: 'center',
    zIndex: 10,
  },
  uploadOverlayText: {
    marginTop: 8,
    fontSize: 14,
    fontWeight: '600',
  },
});

export default MyProfile;
