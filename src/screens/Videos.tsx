import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  ActivityIndicator,
  Alert,
  Dimensions,
  FlatList,
  NativeSyntheticEvent,
  NativeScrollEvent,
  RefreshControl,
  StyleSheet,
  StatusBar,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import Modal from '../components/SystemBarsModal';
import { useNavigation, NavigationProp } from '@react-navigation/native';
import KeyboardSafeView from '../components/KeyboardSafeView';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import Icon from 'react-native-vector-icons/Ionicons';
import { LikeReactIcon } from '../components/post/ReactIcons';
import VoiceTextInput from '../components/VoiceTextInput';
import { Video as ExpoVideo, ResizeMode } from '../lib/avCompat';
import { useNowPlaying } from '../lib/mediaCover';
import { useDispatch, useSelector } from 'react-redux';
import api, { profileAPI } from '../lib/api';
import { useFocusEffect } from '@react-navigation/native';
import UserPP from '../components/UserPP';
import { fitWatchContainSize, useWatchTokens } from '../theme/watchTokens';
import { useToast } from '../contexts/ToastContext';
import WatchSkeleton from '../components/skeleton/WatchSkeleton';
import { saveWatchVideoFromUrl } from '../lib/saveWatchVideo';
import {
  isWatchDownloadActive,
  subscribeWatchDownloads,
  WatchDownloadJob,
} from '../utils/watchDownloadProgress';
import { RootState } from '../store';
import { addPost } from '../reducers/postsReducer';
import { updateProfileField } from '../reducers/profileReducer';
import { useWatchPip } from '../contexts/WatchPipContext';
import { useGlassHeaderInset } from '../components/glass';
import { useReport } from '../components/report/useReport';
import { FeedMenuSheet, FeedSheets, usePostFeed } from '../components/post/PostFeedControls';
import { createPlayMeter, flushWatchViews, reportWatchView } from '../utils/watchSeen';
import { createRoundCounter, SAVING_BUFFER_SECONDS, useDataSaver } from '../lib/dataSaver';
import VideoPoster from '../components/watch/VideoPoster';

type Video = {
  _id: string;
  videoUrl?: string;
  thumbnail?: string;
  caption?: string;
  photos?: string;
  type?: string;
  author?: {
    _id?: string;
    username?: string;
    fullName?: string;
    profilePic?: string;
    isActive?: boolean;
  };
  user?: {
    name?: string;
    username?: string;
    avatar?: string;
    profilePicture?: string;
    photo?: string;
  };
  likesCount?: number;
  commentsCount?: number;
  reacts?: Array<{ profile?: any; type?: string }>;
  comments?: any[];
  shares?: any[];
  /** Why the server put this video here (the ranked video feed). */
  feedContext?: {
    reason?: { kind?: string; label?: string } | null;
    why?: Array<{ kind: string; text: string }>;
  };
};

const sameId = (a: any, b: any) =>
  String(a?._id || a || '') === String(b?._id || b || '');

type RootStackParamList = {
  SingleVideo: { videoId: string };
  SingleWatch: { watchId: string };
  [key: string]: any;
};

const { height: SCREEN_HEIGHT, width: SCREEN_WIDTH } = Dimensions.get('window');

const VideoPlaceholder = ({ text, muted }: { text: string; muted: string }) => (
  <View style={styles.placeholder}>
    <Text style={{ color: text }}>Video will play here</Text>
    <Text style={{ color: muted, marginTop: 6 }}>Loading video...</Text>
  </View>
);

const VideoItemBase = ({
  post,
  isActive,
  containerHeight,
  onOpenPip,
  onDeleted,
  onHidden,
}: {
  post: Video;
  isActive: boolean;
  containerHeight: number;
  onOpenPip?: (post: Video) => void;
  onDeleted?: (watchId: string) => void;
  /** Hidden from the feed, or (with `authorId`) its author snoozed. */
  onHidden?: (watchId: string, authorId?: string) => void;
}) => {
  const t = useWatchTokens();
  const navigation =
    useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const dispatch = useDispatch();
  const myProfile = useSelector((state: RootState) => state.profile);
  const { showInfo, showSuccess, showError } = useToast();
  const [downloadJob, setDownloadJob] = useState<WatchDownloadJob | null>(null);

  const sourceUri = post?.videoUrl || post.photos;
  const authorName =
    post?.author?.fullName ||
    post?.user?.name ||
    post?.author?.username ||
    post?.user?.username ||
    'Unknown';
  const authorAvatar =
    post?.author?.profilePic ||
    post?.user?.avatar ||
    post?.user?.profilePicture ||
    post?.user?.photo ||
    '';
  const authorIsActive = post?.author?.isActive || false;
  const myId = myProfile?._id;
  const initialReacts = Array.isArray(post?.reacts) ? post.reacts : [];
  const [liked, setLiked] = useState(() =>
    initialReacts.some(react => sameId(react?.profile, myId)),
  );
  const [reactsCount, setReactsCount] = useState(
    typeof post?.likesCount === 'number'
      ? post.likesCount
      : initialReacts.length,
  );
  const [sharesCount, setSharesCount] = useState(
    Array.isArray(post?.shares) ? post.shares.length : 0,
  );
  const [shareOpen, setShareOpen] = useState(false);
  const [shareCap, setShareCap] = useState('');
  const [sharing, setSharing] = useState(false);
  const [following, setFollowing] = useState(() =>
    (myProfile?.following || []).some((id: any) =>
      sameId(id, post?.author?._id),
    ),
  );
  const [followBusy, setFollowBusy] = useState(false);
  const report = useReport();
  const isOwnWatch = sameId(post?.author?._id || post?.author, myId);
  const { pip: currentPip, isPipActive } = useWatchPip();

  // "Show more / fewer like this", "Snooze" and "Why am I seeing this?", as
  // on posts. A video hidden or snoozed leaves the list once the server has it.
  const [feedMenuOpen, setFeedMenuOpen] = useState(false);
  const closeFeedMenu = useCallback(() => setFeedMenuOpen(false), []);
  const feed = usePostFeed(post, { video: true, viewerId: myId, onMenuClose: closeFeedMenu });
  const reportVideo = useCallback(() => {
    setFeedMenuOpen(false);
    report.open({
      kind: 'watch',
      contentId: post._id,
      profileId: String(post?.author?._id || post?.author || ''),
      name: post?.author?.fullName,
      text: post?.caption,
    });
  }, [post, report.open]);
  const feedDone = !feed.busy && (feed.state === 'hidden' || feed.state === 'snoozed') ? feed.state : null;
  useEffect(() => {
    if (!feedDone) return;
    onHidden?.(post._id, feedDone === 'snoozed' ? post?.author?._id : undefined);
    // onHidden is made anew on each render of the list.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [feedDone, post._id]);

  // How much of the video was played: the server learns from that, and shows
  // a played video lower next time. Told when the person moves on.
  const playMeter = useRef(createPlayMeter()).current;
  const tellWatchTime = useCallback(() => {
    if (isOwnWatch || !post?._id) return;
    const view = playMeter.take();
    if (view) reportWatchView({ watchId: post._id, ...view });
  }, [isOwnWatch, playMeter, post?._id]);
  useEffect(() => {
    if (!isActive) tellWatchTime();
  }, [isActive, tellWatchTime]);
  useEffect(() => () => tellWatchTime(), [tellWatchTime]);

  const [isManuallyPaused, setIsManuallyPaused] = useState(false);
  // While saving data the videos above and below this one are only pictures
  // until they are swiped to. A video already opened keeps what it loaded.
  const savingData = useDataSaver();
  const [opened, setOpened] = useState(isActive);
  useEffect(() => {
    if (isActive) setOpened(true);
  }, [isActive]);
  const showPlayer = !savingData || isActive || opened;
  const rounds = useRef(createRoundCounter()).current;
  const onPlaybackStatus = useCallback(
    (status: any) => {
      playMeter.tick(status);
      if (rounds.tick(status)) setIsManuallyPaused(true);
    },
    [playMeter, rounds],
  );
  const [naturalSize, setNaturalSize] = useState({ width: 0, height: 0 });
  const videoBox = fitWatchContainSize(
    naturalSize.width,
    naturalSize.height,
    SCREEN_WIDTH,
    containerHeight,
  );

  useEffect(() => {
    setFollowing(
      (myProfile?.following || []).some((id: any) =>
        sameId(id, post?.author?._id),
      ),
    );
  }, [myProfile?.following, post?.author?._id]);

  useEffect(() => {
    return subscribeWatchDownloads(list => {
      setDownloadJob(list.find(job => job.id === post._id) || null);
    });
  }, [post._id]);

  const handleDownload = useCallback(async () => {
    try {
      const result = await saveWatchVideoFromUrl(post);
      if (result.reason === 'in-progress') {
        showInfo('This video is already downloading…');
        return;
      }
      if (result.reason === 'already-saved') {
        showInfo('Already saved to Downloads');
        return;
      }
      if (result.reason === 'cancelled') return;
      showSuccess('Video saved to Downloads');
    } catch (err: any) {
      showError(err?.message || 'Failed to download video');
    }
  }, [post, showError, showInfo, showSuccess]);

  const handleDelete = useCallback(() => {
    if (!isOwnWatch || !post?._id || !myId) return;
    Alert.alert('Delete video', 'Are you sure you want to delete this video?', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          try {
            const res = await api.post('/watch/delete', {
              watchId: post._id,
              authorId: myId,
            });
            if (res.status === 200) {
              onDeleted?.(post._id);
              showSuccess('Video deleted');
            }
          } catch (err: any) {
            showError(err?.response?.data?.message || 'Failed to delete video');
          }
        },
      },
    ]);
  }, [isOwnWatch, myId, onDeleted, post._id, showError, showSuccess]);

  const handleReact = useCallback(async () => {
    if (!post?._id || !myId) return;
    const next = !liked;
    setLiked(next);
    setReactsCount(n => Math.max(0, n + (next ? 1 : -1)));
    try {
      if (next) {
        const res = await api.post('/react/addReact', {
          id: post._id,
          postType: 'watch',
          reactType: 'like',
        });
        if (res.status === 200 && Array.isArray(res.data?.reacts)) {
          setReactsCount(res.data.reacts.length);
        }
      } else {
        const res = await api.post('/react/removeReact', {
          id: post._id,
          postType: 'watch',
          reactor: myId,
        });
        if (res.status === 200 && Array.isArray(res.data?.reacts)) {
          setReactsCount(res.data.reacts.length);
        }
      }
    } catch (err) {
      setLiked(!next);
      setReactsCount(n => Math.max(0, n + (next ? -1 : 1)));
      Alert.alert('Error', 'Failed to update reaction');
    }
  }, [liked, myId, post._id]);

  const handleShareNow = useCallback(async () => {
    if (!post?._id || sharing) return;
    setSharing(true);
    try {
      const res = await api.post('/watch/share', {
        watchId: post._id,
        caption: shareCap,
      });
      if (res.status === 200) {
        setSharesCount(n => n + 1);
        if (res.data?.post) dispatch(addPost(res.data.post));
        setShareOpen(false);
        setShareCap('');
        showSuccess('Video shared to your feed');
      }
    } catch (err) {
      Alert.alert('Error', 'Failed to share video');
    } finally {
      setSharing(false);
    }
  }, [dispatch, post._id, shareCap, sharing, showSuccess]);

  const handleFollow = useCallback(async () => {
    const targetId = post?.author?._id;
    if (!targetId || !myId || followBusy || isOwnWatch) return;
    const next = !following;
    setFollowing(next);
    setFollowBusy(true);
    try {
      const res = next
        ? await profileAPI.follow(String(targetId))
        : await profileAPI.unfollow(String(targetId));
      if (res.status === 200) {
        setFollowing(!!res.data?.following);
        if (Array.isArray(res.data?.followingIds)) {
          dispatch(
            updateProfileField({
              field: 'following',
              value: res.data.followingIds,
            }),
          );
        }
        showSuccess(next ? 'Following' : 'Unfollowed');
      }
    } catch (err) {
      setFollowing(!next);
      Alert.alert('Error', 'Failed to update follow');
    } finally {
      setFollowBusy(false);
    }
  }, [
    dispatch,
    followBusy,
    following,
    isOwnWatch,
    myId,
    post?.author?._id,
    showSuccess,
  ]);

  useEffect(() => {
    if (isActive) {
      setIsManuallyPaused(false);
      rounds.reset();
    }
  }, [isActive, rounds]);

  const nowPlaying = useNowPlaying(post?.caption || authorName, post?.thumbnail, isActive);
  const shouldPlayVideo = isActive && !isManuallyPaused && !isPipActive;

  return (
    <View
      style={[
        styles.item,
        { height: containerHeight, backgroundColor: t.pageBg },
      ]}
    >
      {sourceUri ? (
        <>
          <View
            style={[
              styles.videoWell,
              { height: containerHeight, backgroundColor: t.pageBg },
            ]}
          >
            {showPlayer ? <ExpoVideo
              source={{ uri: sourceUri }}
              nowPlaying={nowPlaying}
              forwardBufferSeconds={savingData ? SAVING_BUFFER_SECONDS : undefined}
              style={[
                styles.video,
                videoBox,
                { backgroundColor: t.pageBg, marginBottom: 120 },
              ]}
              resizeMode={ResizeMode.CONTAIN}
              shouldPlay={shouldPlayVideo}
              // Not the video in front (the page was left, or this is the next
              // one, kept ready): it cannot be started, and it leaves the
              // notification centre.
              holdPaused={!isActive}
              isLooping
              isMuted={!!currentPip?.muted}
              useNativeControls={true}
              onPlaybackStatusUpdate={onPlaybackStatus}
              onReadyForDisplay={(event: any) => {
                const size = event?.naturalSize;
                if (size?.width && size?.height) {
                  setNaturalSize({ width: size.width, height: size.height });
                }
              }}
            /> : (
              <VideoPoster
                thumbnail={post?.thumbnail}
                width={SCREEN_WIDTH}
                style={[styles.video, videoBox, { marginBottom: 120 }]}
              />
            )}
            <TouchableOpacity
              onPress={() => setIsManuallyPaused(p => !p)}
              style={[
                styles.pauseToggle,
                {
                  backgroundColor: t.playBadgeBg,
                  borderColor: t.chipBorder,
                },
              ]}
              activeOpacity={0.8}
            >
              <Icon
                name={isManuallyPaused ? 'play' : 'pause'}
                size={18}
                color={t.mediaIcon}
              />
            </TouchableOpacity>
            {isManuallyPaused && (
              <View pointerEvents="none" style={styles.playOverlay}>
                <View
                  style={[
                    styles.playBadge,
                    {
                      backgroundColor: t.playBadgeBg,
                      borderColor: t.chipBorder,
                    },
                  ]}
                >
                  <Icon name="play" size={36} color={t.mediaIcon} />
                </View>
              </View>
            )}
          </View>
        </>
      ) : (
        <VideoPlaceholder text={t.text} muted={t.muted} />
      )}

      <View style={styles.sideActions}>
        {isOwnWatch ? (
          <TouchableOpacity
            onPress={handleDelete}
            activeOpacity={0.8}
            style={styles.sideAction}
          >
            <View
              style={[
                styles.sideBtn,
                { backgroundColor: t.btnBg, borderColor: t.chipBorder },
              ]}
            >
              <Icon name="trash-outline" size={20} color={t.error} />
            </View>
            <Text style={[styles.sideCount, { color: t.chromeMuted }]}>Delete</Text>
          </TouchableOpacity>
        ) : (
          <TouchableOpacity
            onPress={() => setFeedMenuOpen(true)}
            activeOpacity={0.8}
            style={styles.sideAction}
            accessibilityRole="button"
            accessibilityLabel="More options for this video"
          >
            <View
              style={[
                styles.sideBtn,
                { backgroundColor: t.btnBg, borderColor: t.chipBorder },
              ]}
            >
              <Icon name="ellipsis-horizontal" size={20} color={t.chromeText} />
            </View>
            <Text style={[styles.sideCount, { color: t.chromeMuted }]}>More</Text>
          </TouchableOpacity>
        )}
        <TouchableOpacity
          onPress={() =>
            navigation.navigate('SingleWatch', { watchId: post._id })
          }
          activeOpacity={0.8}
          style={styles.sideAction}
        >
          <View
            style={[
              styles.sideBtn,
              { backgroundColor: t.btnBg, borderColor: t.chipBorder },
            ]}
          >
            <Icon name="open-outline" size={20} color={t.chromeText} />
          </View>
          <Text style={[styles.sideCount, { color: t.chromeMuted }]}>
            Details
          </Text>
        </TouchableOpacity>

        <TouchableOpacity
          onPress={() => onOpenPip && onOpenPip(post)}
          activeOpacity={0.8}
          style={styles.sideAction}
        >
          <View
            style={[
              styles.sideBtn,
              { backgroundColor: t.btnBg, borderColor: t.chipBorder },
            ]}
          >
            <Icon name="tv-outline" size={20} color={t.chromeText} />
          </View>
          <Text style={[styles.sideCount, { color: t.chromeMuted }]}>PiP</Text>
        </TouchableOpacity>

        <TouchableOpacity
          onPress={handleReact}
          activeOpacity={0.8}
          style={styles.sideAction}
        >
          <View
            style={[
              styles.sideBtn,
              { backgroundColor: t.btnBg, borderColor: t.chipBorder },
            ]}
          >
            <LikeReactIcon
              liked={!!liked}
              size={26}
              off={<Icon name="thumbs-up-outline" size={22} color={t.chromeText} />}
            />
          </View>
          {reactsCount > 0 ? (
            <Text style={[styles.sideCount, { color: t.chromeMuted }]}>
              {reactsCount}
            </Text>
          ) : (
            <Text style={[styles.sideCount, { color: t.chromeMuted }]}>
              Like
            </Text>
          )}
        </TouchableOpacity>
        {!isOwnWatch ? (
          <>
            <TouchableOpacity
              onPress={() => setShareOpen(true)}
              activeOpacity={0.8}
              style={styles.sideAction}
            >
              <View style={[styles.sideBtn, { backgroundColor: t.btnBg, borderColor: t.chipBorder }]}>
                <Icon name="share-social" size={20} color={t.chromeText} />
              </View>
              <Text style={[styles.sideCount, { color: t.chromeMuted }]}>
                {sharesCount > 0 ? sharesCount : 'Share'}
              </Text>
            </TouchableOpacity>
            <TouchableOpacity onPress={handleDownload} activeOpacity={0.8} style={styles.sideAction}>
              <View style={[styles.sideBtn, { backgroundColor: t.btnBg, borderColor: t.chipBorder }]}>
                {isWatchDownloadActive(downloadJob) ? (
                  <ActivityIndicator size="small" color={t.primary} />
                ) : (
                  <Icon
                    name={downloadJob?.status === 'completed' ? 'checkmark' : 'download-outline'}
                    size={20}
                    color={downloadJob?.status === 'completed' ? t.success : t.chromeText}
                  />
                )}
              </View>
              <Text style={[styles.sideCount, { color: t.chromeMuted }]}>
                {downloadJob?.status === 'waiting' ? 'Waiting' : downloadJob?.status === 'downloading' ? `${Math.round(downloadJob.percent)}%` : 'Save'}
              </Text>
            </TouchableOpacity>
          </>
        ) : null}
      </View>

      <View
        style={[
          styles.meta,
          { backgroundColor: t.metaBg, borderColor: t.chipBorder },
        ]}
      >
        <View style={styles.authorRow}>
          {authorAvatar ? (
            <UserPP size={40} image={authorAvatar} isActive={authorIsActive} />
          ) : (
            <View
              style={[styles.avatarFallback, { backgroundColor: t.chipBg }]}
            >
              <Icon name="person" size={22} color={t.chromeMuted} />
            </View>
          )}
          <Text
            style={[styles.authorName, { color: t.chromeText }]}
            numberOfLines={1}
          >
            {authorName}
          </Text>
          {isOwnWatch ? null : (
            <TouchableOpacity
              onPress={handleFollow}
              disabled={followBusy}
              activeOpacity={0.8}
              style={[
                styles.followBtn,
                {
                  backgroundColor: following ? t.chipBg : t.primary,
                  borderWidth: following ? 1 : 0,
                  borderColor: t.chipBorder,
                  opacity: followBusy ? 0.6 : 1,
                },
              ]}
            >
              <Text
                style={{
                  color: following ? t.chromeText : t.ctaText,
                  fontSize: 12,
                  fontWeight: '700',
                }}
              >
                {following ? 'Following' : 'Follow'}
              </Text>
            </TouchableOpacity>
          )}
        </View>
        {!!post?.feedContext?.reason?.label && (
          <View style={styles.feedReason}>
            <Icon name="sparkles-outline" size={12} color={t.primary} />
            <Text
              style={{ color: t.chromeMuted, fontSize: 12, flexShrink: 1 }}
              numberOfLines={1}
            >
              {post.feedContext.reason.label}
            </Text>
          </View>
        )}
        {!!post?.caption && (
          <Text
            style={{ color: t.chromeMuted, fontSize: 14 }}
            numberOfLines={2}
          >
            {post.caption}
          </Text>
        )}
      </View>

      <FeedMenuSheet
        feed={feed}
        post={post}
        visible={feedMenuOpen}
        onClose={closeFeedMenu}
        onReport={reportVideo}
      />
      <FeedSheets feed={feed} post={post} />
      {report.sheet}

      <Modal
        visible={shareOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setShareOpen(false)}
      >
        <KeyboardSafeView force>
          <TouchableOpacity
            style={styles.modalBackdrop}
            activeOpacity={1}
            onPress={() => {
              if (!sharing) setShareOpen(false);
            }}
          >
            <TouchableOpacity
              style={[
                styles.sheet,
                { backgroundColor: t.surface, borderColor: t.chipBorder },
              ]}
              activeOpacity={1}
              onPress={(event) => event.stopPropagation()}
            >
            <Text style={[styles.sheetTitle, { color: t.chromeText }]}>
              Share video
            </Text>
            <Text style={[styles.sheetSubtitle, { color: t.chromeMuted }]}>
              Add a message before sharing this video to your feed.
            </Text>
            <VoiceTextInput
              value={shareCap}
              onChangeText={setShareCap}
              placeholder="Say something about this video…"
              placeholderTextColor={t.placeholder}
              multiline
              editable={!sharing}
              maxLength={500}
              style={[
                styles.sheetInput,
                {
                  backgroundColor: t.inputBg,
                  color: t.chromeText,
                  borderColor: t.chipBorder,
                },
              ]}
            />
            <Text style={[styles.sheetCounter, { color: t.chromeMuted }]}>
              {shareCap.length}/500
            </Text>
            <TouchableOpacity
              onPress={handleShareNow}
              disabled={sharing}
              style={[
                styles.sheetCta,
                { backgroundColor: t.primary, alignSelf: 'stretch', opacity: sharing ? 0.6 : 1 },
              ]}
            >
              {sharing ? (
                <ActivityIndicator color={t.ctaText} />
              ) : (
                <Text style={{ color: t.ctaText, fontWeight: '700' }}>
                  Share Now
                </Text>
              )}
            </TouchableOpacity>
            <TouchableOpacity
              onPress={() => setShareOpen(false)}
              disabled={sharing}
              style={styles.sheetCancel}
            >
              <Text style={{ color: t.chromeMuted }}>Cancel</Text>
            </TouchableOpacity>
            </TouchableOpacity>
          </TouchableOpacity>
        </KeyboardSafeView>
      </Modal>
    </View>
  );
};

/**
 * Memoized: swiping changes `isActive` for two items only, and the rest of
 * the mounted ones (each holds a video player) should not render again.
 */
const VideoItem = React.memo(VideoItemBase);

export { VideoItem };

const Videos = () => {
  const t = useWatchTokens();
  const headerInset = useGlassHeaderInset();
  const [videos, setVideos] = useState<Video[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(true);
  const [activeIndex, setActiveIndex] = useState(0);
  const [isScreenFocused, setIsScreenFocused] = useState(true);
  const [listHeight, setListHeight] = useState(SCREEN_HEIGHT);
  const { showSuccess } = useToast();
  // The server ranks the videos for this person and keeps that order under a
  // visit id: later pages ask for the same visit, so nothing repeats.
  const feedVisitRef = useRef<string | null>(null);

  // Use global WatchPipContext to open a floating Pip player that persists across screens
  const { pip: currentPip, isPipActive, startPip } = useWatchPip();
  const navigation =
    useNavigation<NavigationProp<Record<string, object | undefined>>>();

  const openGlobalPip = (post: Video) => {
    const uri = post?.videoUrl || post?.photos;
    if (!uri) return;
    // Start the global Watch PiP
    startPip({
      videoUrl: uri,
      watchId: post._id,
      title: post.caption || post?.author?.fullName || 'Watch',
      thumbnail: post.thumbnail || '',
      playing: true,
      source: 'watch',
    });
    // In-feed playback stops by itself: no item is active while the pop-out
    // is open. The list keeps its place, so the video in front can play again
    // once the pop-out is closed.
    // navigate back to Home tab so pip floats above app like media players
    navigation.navigate('Home');
  };

  const closeGlobalPip = () => {
    // close via context
    // useWatchPip provides closePip but we don't destructure it here; call startPip(null) is not valid
    // better to call update via optional hook - instead, import useWatchPip and call closePip if needed
    // Keep a no-op here; WatchPipPlayer will provide its own close control.
  };

  // `fresh` asks the server for a new ranking now (pull to refresh).
  const fetchFeed = useCallback(async (pageNum = 1, append = false, fresh = false) => {
    if (append) setLoadingMore(true);
    else setLoading(true);
    try {
      const params: Record<string, unknown> = { page: pageNum, limit: 10 };
      if (pageNum > 1 && feedVisitRef.current) params.visit = feedVisitRef.current;
      if (pageNum === 1 && fresh) params.refresh = 1;
      const res = await api.get('/feed/watches', { params });
      if (res.status === 200) {
        const data = res.data || {};
        if (pageNum === 1) feedVisitRef.current = data.visit || null;
        const items: Video[] = Array.isArray(data.watches)
          ? data.watches
          : [];
        const more = data.hasMore === true;
        setHasMore(more);
        setVideos(prev => {
          const next = append ? [...prev, ...items] : items;
          const seen = new Set<string>();
          return next.filter(item => {
            if (!item?._id || seen.has(item._id)) return false;
            seen.add(item._id);
            return true;
          });
        });
      }
    } catch (e) {
      console.log('Failed to load videos', e);
    } finally {
      if (append) setLoadingMore(false);
      else setLoading(false);
    }
  }, []);

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    setPage(1);
    // What was just watched goes first, so the new ranking knows about it.
    await flushWatchViews();
    await fetchFeed(1, false, true);
    setRefreshing(false);
  }, [fetchFeed]);

  // Leaving the screen: the video that was playing has told its watch time
  // by now (children run first); send it rather than wait for the timer.
  useEffect(() => {
    if (!isScreenFocused) void flushWatchViews();
  }, [isScreenFocused]);

  const onVideoHidden = useCallback(
    (watchId: string, authorId?: string) => {
      setVideos(prev =>
        prev.filter(
          video => video._id !== watchId && !(authorId && sameId(video.author?._id, authorId)),
        ),
      );
      showSuccess(
        authorId
          ? 'Snoozed for 30 days. You can undo this in Settings, under Feed.'
          : "Video hidden. You'll see fewer videos like this.",
      );
    },
    [showSuccess],
  );

  useEffect(() => {
    fetchFeed(1, false);
  }, [fetchFeed]);

  useFocusEffect(
    useCallback(() => {
      setIsScreenFocused(true);
      return () => {
        setIsScreenFocused(false);
      };
    }, []),
  );

  // Leaving the screen makes every item inactive (see renderVideo), which
  // pauses and holds its video. The list keeps its place: forgetting it here
  // left the video in front without an active item on coming back, so it
  // stayed paused until the next swipe.

  const onEndReached = () => {
    if (!loadingMore && hasMore) {
      const next = page + 1;
      setPage(next);
      fetchFeed(next, true);
    }
  };

  const viewabilityConfig = useMemo(
    () => ({ viewAreaCoveragePercentThreshold: 80 }),
    [],
  );
  const onViewableItemsChanged = useRef(({ viewableItems }: any) => {
    if (viewableItems && viewableItems.length > 0) {
      const first = viewableItems[0];
      if (typeof first.index === 'number') setActiveIndex(first.index);
    }
  }).current;

  const onMomentumScrollEnd = useCallback(
    (e: NativeSyntheticEvent<NativeScrollEvent>) => {
      const offsetY = e.nativeEvent.contentOffset.y;
      const newIndex = Math.round(offsetY / listHeight);
      if (newIndex !== activeIndex) setActiveIndex(newIndex);
    },
    [activeIndex, listHeight],
  );

  // Stable functions for the list rows, so the memoized items hold.
  const openPipRef = useRef(openGlobalPip);
  openPipRef.current = openGlobalPip;
  const openPipStable = useCallback((post: Video) => openPipRef.current(post), []);
  const hiddenRef = useRef(onVideoHidden);
  hiddenRef.current = onVideoHidden;
  const hiddenStable = useCallback(
    (watchId: string, authorId?: string) => hiddenRef.current(watchId, authorId),
    [],
  );
  const removeVideo = useCallback((watchId: string) => {
    setVideos(prev => prev.filter(video => video._id !== watchId));
  }, []);
  const videoKey = useCallback(
    (item: Video, idx: number) => item._id || String(idx),
    [],
  );
  const videoLayout = useCallback(
    (_: unknown, index: number) => ({
      length: listHeight,
      offset: listHeight * index,
      index,
    }),
    [listHeight],
  );
  const renderVideo = useCallback(
    ({ item, index }: { item: Video; index: number }) => (
      <VideoItem
        post={item}
        isActive={index === activeIndex && isScreenFocused && !isPipActive}
        containerHeight={listHeight}
        onOpenPip={openPipStable}
        onDeleted={removeVideo}
        onHidden={hiddenStable}
      />
    ),
    [
      activeIndex,
      isScreenFocused,
      isPipActive,
      listHeight,
      openPipStable,
      removeVideo,
      hiddenStable,
    ],
  );

  if (loading && videos.length === 0) {
    return (
      <View style={{ flex: 1, backgroundColor: t.pageBg, paddingTop: headerInset }}>
        <WatchSkeleton />
      </View>
    );
  }

  return (
    <View
      style={{
        flex: 1,
        backgroundColor: t.pageBg,
        // Full-height paged videos stay below the floating glass header.
        paddingTop: headerInset,
      }}
    >
      <StatusBar barStyle={t.statusBar} />
      {/* No useTabBarScroll here: the tab bar stays put on Videos. */}
      <FlatList
        style={{ flex: 1 }}
        data={videos}
        keyExtractor={videoKey}
        renderItem={renderVideo}
        // Every item is a full screen with its own video player. The list's
        // default (10 at once, 21 kept) started ten players and downloads on
        // opening the tab; one above and one below the current video is
        // enough for the next swipe to start at once.
        initialNumToRender={1}
        maxToRenderPerBatch={2}
        windowSize={3}
        getItemLayout={listHeight > 0 ? videoLayout : undefined}
        pagingEnabled
        onLayout={e => {
          const height = e.nativeEvent.layout.height;
          if (height > 0 && height !== listHeight) setListHeight(height);
        }}
        onMomentumScrollEnd={onMomentumScrollEnd}
        showsVerticalScrollIndicator={false}
        onEndReached={onEndReached}
        onEndReachedThreshold={0.8}
        viewabilityConfig={viewabilityConfig}
        onViewableItemsChanged={onViewableItemsChanged}
        ListFooterComponent={
          loadingMore ? (
            <View style={styles.footer}>
              <ActivityIndicator color={t.primary} />
            </View>
          ) : null
        }
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            colors={[t.primary]}
            tintColor={t.primary}
          />
        }
        ListEmptyComponent={
          <View
            style={[
              styles.centered,
              { height: SCREEN_HEIGHT, backgroundColor: t.pageBg },
            ]}
          >
            <Icon name="videocam-outline" size={48} color={t.tertiary} />
            <Text style={{ color: t.text, marginTop: 12, fontWeight: '700', fontSize: 17 }}>
              No videos yet
            </Text>
            <Text style={{ color: t.muted, marginTop: 6, textAlign: 'center', paddingHorizontal: 32, lineHeight: 20 }}>
              Videos shared by you and your connects will appear here. Pull down to refresh.
            </Text>
          </View>
        }
      />
    </View>
  );
};

const styles = StyleSheet.create({
  centered: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  item: {
    width: SCREEN_WIDTH,
    justifyContent: 'center',
    alignItems: 'center',
    overflow: 'hidden',
  },
  placeholder: {
    height: 400,
    width: SCREEN_WIDTH,
    justifyContent: 'center',
    alignItems: 'center',
  },
  videoWell: {
    width: SCREEN_WIDTH,
    alignSelf: 'center',
    justifyContent: 'center',
    alignItems: 'center',
    overflow: 'hidden',
  },
  video: {
    width: SCREEN_WIDTH,
    alignSelf: 'center',
  },
  videoHit: {
    ...StyleSheet.absoluteFill,
    zIndex: 10,
  },
  playOverlay: {
    ...StyleSheet.absoluteFill,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 11,
  },
  pauseToggle: {
    position: 'absolute',
    left: 12,
    top: 12,
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    zIndex: 12,
  },
  playBadge: {
    width: 72,
    height: 72,
    borderRadius: 36,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    marginTop: -115,
  },
  detailsChip: {
    borderRadius: 20,
    paddingHorizontal: 12,
    paddingVertical: 6,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    borderWidth: 1,
  },
  sideActions: {
    position: 'absolute',
    right: 5,
    top: 0,
    bottom: 150,
    justifyContent: 'center',
    alignItems: 'center',
    gap: 16,
    zIndex: 12,
  },
  feedReason: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    marginBottom: 4,
  },
  sideAction: {
    alignItems: 'center',
    minWidth: 48,
  },
  sideBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    shadowColor: '#000',
    shadowOpacity: 0.12,
    shadowRadius: 4,
    shadowOffset: { width: 0, height: 1 },
    elevation: 3,
  },
  sideCount: {
    marginTop: 4,
    fontSize: 12,
    fontWeight: '600',
  },
  meta: {
    position: 'absolute',
    left: '5%',
    width: '90%',
    bottom: 80,
    zIndex: 12,
    borderRadius: 16,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 10,
    marginBottom: 25,
    shadowColor: '#000',
    shadowOpacity: 0.1,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 2 },
    elevation: 4,
  },
  authorRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 8,
    gap: 10,
  },
  avatarFallback: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
  authorName: {
    flex: 1,
    fontWeight: '700',
    fontSize: 16,
  },
  followBtn: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 16,
  },
  footer: {
    height: 80,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  sheet: {
    borderRadius: 20,
    borderWidth: 1,
    padding: 20,
    width: '95%',
    maxHeight: '90%',
    elevation: 5,
    shadowColor: '#000',
    shadowOpacity: 0.15,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 6 },
  },
  sheetTitle: {
    fontSize: 18,
    fontWeight: '700',
    marginBottom: 12,
  },
  sheetSubtitle: {
    fontSize: 13,
    lineHeight: 18,
    marginTop: -6,
    marginBottom: 4,
  },
  sheetInput: {
    minHeight: 88,
    borderRadius: 12,
    borderWidth: 1,
    padding: 12,
    marginBottom: 12,
    textAlignVertical: 'top',
    fontSize: 15,
  },
  sheetCounter: {
    alignSelf: 'flex-end',
    fontSize: 12,
    marginTop: -7,
    marginBottom: 4,
  },
  sheetRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  sheetCta: {
    paddingHorizontal: 18,
    paddingVertical: 10,
    borderRadius: 20,
    alignItems: 'center',
  },
  sheetCancel: {
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 42,
  },
  // PiP window styles
  pipWindow: {
    width: Math.min(360, SCREEN_WIDTH - 32),
    height: Math.round((Math.min(360, SCREEN_WIDTH - 32) * 9) / 16),
    borderRadius: 12,
    overflow: 'hidden',
    borderWidth: 1,
    shadowColor: '#000',
    shadowOpacity: 0.12,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 2 },
    elevation: 6,
  },
  pipVideo: {
    width: '100%',
    height: '100%',
  },
  pipDragHandle: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: 28,
    backgroundColor: 'transparent',
    zIndex: 20,
  },
});

export default Videos;
