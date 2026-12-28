import { isVideoFileUrl, screenImage, sizedImage } from '../lib/imageUrl';
import React, { useState, useEffect, memo, useMemo, useRef, useCallback } from 'react';
import {
  View,
  Text,
  Image,
  TouchableOpacity,
  Pressable,
  StyleSheet,
  TextInput,
  ActivityIndicator,
  Dimensions,
  Alert,
  ScrollView,
  Platform,
  DeviceEventEmitter,
  type TextInputInstance,
} from 'react-native';
import Modal from './SystemBarsModal';
import { useSelector } from 'react-redux';
import * as ImagePicker from 'expo-image-picker';
import { requestPhotoPermission } from '../lib/photoPermission';
import moment from 'moment';
import { useNavigation } from '@react-navigation/native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import Icon from 'react-native-vector-icons/MaterialIcons';
import FAIcon from 'react-native-vector-icons/FontAwesome5';
import api from '../lib/api';
import { useTheme } from '../contexts/ThemeContext';
import UserPP from './UserPP';
import VerifiedName from './VerifiedName';
import VoiceTextInput from './VoiceTextInput';
import MentionTextInput from './MentionTextInput';
import { openLink, trimLink } from '../lib/linkText';
import config from '../lib/config';
import { useFeedTokens } from '../theme/feedTokens';
import {
  CurrentReactIcon,
  PlacedReactIcons,
  ReactPicker,
  getReactLabel,
  uniquePlacedReacts,
} from './post/ReactIcons';
import EditAudienceModal from './post/EditAudienceModal';
import PostVideo from './post/PostVideo';
import {
  FeedHiddenCard,
  FeedMenuItems,
  FeedReasonLine,
  FeedSheets,
  usePostFeed,
} from './post/PostFeedControls';
import { useReport } from './report/useReport';
import KeyboardSafeView from './KeyboardSafeView';
import { isOfflineError } from '../lib/profileCache';
import CacheManager from '../utils/cacheManager';
import { emitPostUpdated } from '../utils/postEvents';
import { getAudienceOption } from '../constants/audience';
import { useModernToast } from '../contexts/ModernToastContext';
import { SkeletonBlock } from './skeleton/Skeleton';
import { GLASS_RADIUS, GLASS_SIZE, glassLiteRaised, glassPalette, glassShadow } from '../theme/glass';
import GlassSheetFill, { useGlassFillColor } from './glass/GlassSheetFill';
import {
  compatibleImagePickerOptions,
  normalizeImageAsset,
} from '../utils/imageUpload';

const SCREEN_WIDTH = Dimensions.get('window').width;
const SCREEN_HEIGHT = Dimensions.get('window').height;
// The list around the cards keeps them off the screen sides (Home, profiles);
// a margin here as well would add up and make posts narrower than the rest.
const CARD_WIDTH = SCREEN_WIDTH - GLASS_SIZE.tabBarSide * 2;
// Photo, name, caption, dividers and comment box all start on this line.
const CARD_PADDING = 14;
const CAPTION_LINES = 3;
const POST_IMAGE_MAX_HEIGHT = 620;
/** Shown height of each post photo already loaded, by its address. */
const postImageHeights = new Map<string, number>();
const POST_IMAGE_HEIGHTS_MAX = 600;
const PROFILE_PIC_SIZE = Math.min(280, SCREEN_WIDTH - 24);
// Labelled actions are easier to understand; only the narrowest phones fall back to icons.
const SHOW_ACTION_LABELS = SCREEN_WIDTH >= 340;

const sameId = (a: any, b: any) =>
  String(a?._id || a || '') === String(b?._id || b || '');

const getProfileId = (profile: any): string => {
  const id = profile?._id || profile?.id || profile;
  return typeof id === 'string' || typeof id === 'number' ? String(id) : '';
};

const uniqueReactTypes = (reacts: any[] = []) => uniquePlacedReacts(reacts);

const commentHasMyReact = (comment: any, myId: any) => {
  const reacts = Array.isArray(comment?.reacts) ? comment.reacts : [];
  return reacts.some(
    (r: any) =>
      sameId(r, myId) || sameId(r?._id, myId) || sameId(r?.profile, myId),
  );
};

const uniqueReactCount = (reacts: any[] = []) => {
  const seen = new Set<string>();
  reacts.forEach(react => {
    const id = String(react?.profile?._id || react?.profile || '');
    if (id) seen.add(id);
  });
  return seen.size;
};

const isPopulatedComment = (comment: any) =>
  !!comment &&
  typeof comment === 'object' &&
  !Array.isArray(comment) &&
  Boolean(comment.body || comment.text || comment.author);

const normalizeComments = (list: any) =>
  (Array.isArray(list) ? list : []).filter(isPopulatedComment);

const updateCommentReacts = (
  comments: any[],
  commentId: any,
  reacts: any[],
): any[] =>
  comments.map(comment => {
    if (sameId(comment?._id, commentId)) {
      return { ...comment, reacts };
    }

    if (Array.isArray(comment?.replies)) {
      return {
        ...comment,
        replies: updateCommentReacts(comment.replies, commentId, reacts),
      };
    }

    return comment;
  });

const commentAuthorName = (comment: any) => {
  const author = comment?.author || {};
  return (
    author.fullName ||
    author.displayName ||
    author.name ||
    [author.firstName, author.surname || author.lastName]
      .filter(Boolean)
      .join(' ')
      .trim() ||
    [author.user?.firstName, author.user?.surname || author.user?.lastName]
      .filter(Boolean)
      .join(' ')
      .trim() ||
    comment?.authorName ||
    'User'
  );
};

const commentAuthorId = (comment: any) => {
  const author = comment?.author;
  return String(
    author?._id ||
      author?.id ||
      author?.user?._id ||
      comment?.authorId ||
      (typeof author === 'string' ? author : '') ||
      '',
  ).trim();
};

const renderMentionBody = (
  body: string,
  onProfilePress: (profileId: string) => void,
  textStyle: any,
  mentionStyle: any,
  onHashtagPress?: (hashtag: string) => void,
) => {
  const value = String(body || '');
  const tokenPattern =
    /@\[([^\]]+)\]\(([a-f\d]{24})\)|(^|[^\p{L}\p{N}_])(#[\p{L}\p{N}_]{1,50})|\b((?:https?:\/\/|www\.)[^\s<>"']+)/giu;
  const parts: React.ReactNode[] = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = tokenPattern.exec(value))) {
    if (match.index > lastIndex) {
      parts.push(
        <Text key={`text-${lastIndex}`} style={textStyle}>
          {value.slice(lastIndex, match.index)}
        </Text>,
      );
    }
    if (match[1]) {
      const mentionProfileId = match[2];
      parts.push(
        <Text
          key={`mention-${match.index}`}
          style={mentionStyle}
          onPress={() => onProfilePress(mentionProfileId)}
        >
          @{match[1].trim()}
        </Text>,
      );
    } else if (match[5]) {
      const link = trimLink(match[5]);
      parts.push(
        <Text
          key={`link-${match.index}`}
          accessibilityRole="link"
          style={mentionStyle}
          onPress={() => openLink(link)}
        >
          {link}
        </Text>,
      );
      lastIndex = match.index + link.length;
      tokenPattern.lastIndex = lastIndex;
      continue;
    } else {
      const hashtag = match[4];
      parts.push(
        <Text
          key={`hashtag-${match.index}`}
          style={mentionStyle}
          onPress={() => onHashtagPress?.(hashtag)}
        >
          {match[3]}
          {match[4]}
        </Text>,
      );
    }
    lastIndex = match.index + match[0].length;
  }

  if (lastIndex < value.length) {
    parts.push(
      <Text key={`text-${lastIndex}`} style={textStyle}>
        {value.slice(lastIndex)}
      </Text>,
    );
  }

  return parts.length ? parts : <Text style={textStyle}>{value}</Text>;
};
// Local colorful SVGs drawn in code (no gradients/filters to ensure compatibility)
// import UserPP from '../UserPP'; // You need to create a React Native version of this
// import PostComment from './PostComment'; // You need to create a React Native version of this

type RootStackParamList = {
  PostDetail: { postId: string };
  SinglePost: { postId: string };
  SingleVideo: { videoId: string };
  ConnectProfile: { connectId: string };
  EditPost: { postId: string };
};

const default_pp_src = config?.DEFAULT_PROFILE_URL;

interface PostProps {
  data: any;
  onPostDeleted?: (postId: string) => void;
  onPostUpdated?: (post: any) => void;
}

const Post: React.FC<PostProps> = ({ data, onPostDeleted, onPostUpdated }) => {
  const post = data || {};
  // Only the three fields a post uses. Selecting the whole profile re-rendered
  // every post on screen on each profile update (connect, follow, settings).
  const myProfileId = useSelector((state: any) => state.profile?._id);
  const myFullName = useSelector((state: any) => state.profile?.fullName);
  const myProfilePic = useSelector((state: any) => state.profile?.profilePic);
  const myProfile = useMemo(
    () => ({ _id: myProfileId, fullName: myFullName, profilePic: myProfilePic }),
    [myProfileId, myFullName, myProfilePic],
  );
  const [totalReacts, setTotalReacts] = useState<number>(
    uniqueReactCount(post.reacts),
  );
  const [totalShares, setTotalShares] = useState<number>(
    post.shares?.length || 0,
  );
  const [totalComments, setTotalComments] = useState<number>(
    Array.isArray(post.comments) ? post.comments.length : 0,
  );
  const [reactType, setReactType] = useState<string | false>(false);
  const [isReacted, setIsReacted] = useState<boolean>(false);
  const [shareCap, setShareCap] = useState<string>('');
  const [placedReacts, setPlacedReacts] = useState<string[]>(
    uniqueReactTypes(post.reacts),
  );
  const [isShareModal, setIsShareModal] = useState<boolean>(false);
  const [isSharing, setIsSharing] = useState<boolean>(false);
  const [isPostOption, setIsPostOption] = useState<boolean>(false);
  const [showDeleteConfirmation, setShowDeleteConfirmation] =
    useState<boolean>(false);
  const [showReactions, setShowReactions] = useState<boolean>(false);
  const [commentText, setCommentText] = useState<string>('');
  const [commentInputHeight, setCommentInputHeight] = useState(38);
  const [comments, setComments] = useState<any[]>(() =>
    normalizeComments(post.comments),
  );
  const [newCommentIds, setNewCommentIds] = useState<string[]>([]);
  const [loadingComments, setLoadingComments] = useState<boolean>(false);
  const [type, setType] = useState<string>(post.type || 'post');
  const [replyingTo, setReplyingTo] = useState<any>(null);
  const [replyText, setReplyText] = useState<string>('');
  const [isPostingComment, setIsPostingComment] = useState<boolean>(false);
  const [commentAttachment, setCommentAttachment] = useState<{
    uri: string;
    fileName?: string;
    mimeType?: string;
  } | null>(null);
  const [isUploadingCommentAttachment, setIsUploadingCommentAttachment] =
    useState<boolean>(false);
  const [isPostingReply, setIsPostingReply] = useState<boolean>(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [commentMenuId, setCommentMenuId] = useState<string | null>(null);
  const [activeCommentReactId, setActiveCommentReactId] = useState<
    string | null
  >(null);
  const [editingCommentId, setEditingCommentId] = useState<string | null>(null);
  const [editingText, setEditingText] = useState<string>('');
  const [updatingCommentId, setUpdatingCommentId] = useState<string | null>(
    null,
  );
  const [likingCommentId, setLikingCommentId] = useState<string | null>(null);
  const [showFullCaption, setShowFullCaption] = useState<boolean>(false);
  const [captionHasMore, setCaptionHasMore] = useState<boolean>(false);
  const captionHeights = useRef({ shown: 0, full: 0 });
  const noteCaptionHeight = (which: 'shown' | 'full', height: number) => {
    captionHeights.current[which] = height;
    const { shown, full } = captionHeights.current;
    // Opened up, both are as tall: keep the button, it now says "See less".
    if (showFullCaption || !shown || !full) return;
    setCaptionHasMore(full - shown > 8);
  };
  const [showAllComments, setShowAllComments] = useState<boolean>(false);
  const [showAllGallery, setShowAllGallery] = useState<boolean>(false);
  const [imageLoadError, setImageLoadError] = useState<boolean>(false);
  const [imageLoading, setImageLoading] = useState<boolean>(true);
  const [imageRetryKey, setImageRetryKey] = useState<number>(0);
  // A photo seen before starts at its real height: a card that scrolls back
  // into view no longer starts square and then pushes the feed up or down.
  const [imageHeight, setImageHeight] = useState<number>(
    () =>
      postImageHeights.get(String(data?.photos || '')) ??
      Math.min(POST_IMAGE_MAX_HEIGHT, CARD_WIDTH),
  );
  const [isEditAudienceModal, setIsEditAudienceModal] = useState(false);
  const [selectedAudience, setSelectedAudience] = useState<number>(
    Number(data?.audience) || 3,
  );
  const [isUpdatingAudience, setIsUpdatingAudience] = useState(false);

  const reactLockRef = useRef(false);
  const commentsFetchedRef = useRef<string | null>(null);
  const commentInputRef = useRef<TextInputInstance>(null);

  useEffect(() => {
    setImageLoading(true);
    setImageLoadError(false);
    setImageRetryKey(0);
  }, [post._id, post.photos]);

  const navigation =
    useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const { showToast } = useModernToast();
  // Said instead of a button that silently does nothing without internet.
  const offlineNotice = (error: unknown) => {
    if (!isOfflineError(error)) return false;
    showToast({ type: 'error', title: 'No internet connection', message: 'Connect to the internet and try again.' });
    return true;
  };
  const { colors: themeColors, isDarkMode } = useTheme();
  const feed = useFeedTokens();
  const cardBg = feed.postBg;
  // Sheets opened from a post turn into glass where blur is available.
  const sheetBg = useGlassFillColor(cardBg);
  const textColor = feed.postText;
  const subTextColor = feed.postTextMuted;
  const borderColor = feed.postBorder;
  const inputBg = feed.inputBg;
  const inputText = feed.postText;
  const accentColor = feed.postAccent;

  const isAuth = sameId(post.author, myProfileId);
  // "Show more / fewer like this", "Snooze", "Why am I seeing this?", "Report".
  const closePostMenu = useCallback(() => setIsPostOption(false), []);
  const report = useReport();
  const postFeed = usePostFeed(post, {
    onMenuClose: closePostMenu,
    viewerId: myProfileId,
  });
  const authorId = getProfileId(post.author);
  const postType = post.type || type || 'post';
  const commentBubbleBg = isDarkMode ? '#222e32' : '#eff4f6';
  const commentActionColor = isDarkMode ? '#a1a1aa' : '#5f6368';
  const commentTimeColor = '#8b93a1';

  const getAssetUrl = (path?: string): string => {
    if (!path) return '';
    if (path.startsWith('http://') || path.startsWith('https://')) return path;
    return `${config.SOCKET_BASE_URL}${path}`;
  };

  const isValidImageUrl = (url?: string | string[]): boolean => {
    if (!url) return false;
    const imageUrl = typeof url === 'string' ? url : url[0];
    if (
      !imageUrl ||
      imageUrl.trim() === '' ||
      imageUrl === 'null' ||
      imageUrl === 'undefined'
    )
      return false;
    // Check if it's a valid URL format
    const trimmedUrl = imageUrl.trim();
    return (
      trimmedUrl.startsWith('http://') ||
      trimmedUrl.startsWith('https://') ||
      (trimmedUrl.startsWith('/') && trimmedUrl.length > 1)
    );
  };

  const postImageUrls = [
    ...(Array.isArray(post.photos) ? post.photos : [post.photos]),
    ...(Array.isArray(post.gallery) ? post.gallery : []),
  ].filter((url): url is string => isValidImageUrl(url));
  const hasMedia = postImageUrls.length > 0;
  const gallerySize = Math.min(postImageUrls.length, 4);
  const galleryRowCount = Math.ceil(postImageUrls.length / 2);

  // Safety check for required post data
  if (!post._id || !post.author) {
    console.warn('Post component received invalid data:', post);
    return (
      <View
        style={[
          styles.postContainer,
          {
            backgroundColor: cardBg,
            borderColor,
            shadowOpacity: feed.shadowOpacity,
          },
        ]}
      >
        <Text style={[styles.caption, { color: textColor }]}>
          Invalid post data
        </Text>
      </View>
    );
  }

  // ... socket logic can be added here if needed

  useEffect(() => {
    const reacts = Array.isArray(post.reacts) ? post.reacts : [];
    setPlacedReacts(uniqueReactTypes(reacts));
    setTotalReacts(uniqueReactCount(reacts));
    const mine = reacts.find((react: any) =>
      sameId(react?.profile, myProfileId),
    );
    if (mine?.type) {
      setReactType(mine.type);
      setIsReacted(true);
    } else {
      setReactType(false);
      setIsReacted(false);
    }
  }, [post._id, post.reacts, myProfileId]);

  useEffect(() => {
    commentsFetchedRef.current = null;
    setShowAllComments(false);
    setNewCommentIds([]);
    const next = normalizeComments(post.comments);
    setComments(next);
    setTotalComments(
      Array.isArray(post.comments) ? post.comments.length : next.length,
    );
  }, [post._id]);

  useEffect(() => {
    const next = normalizeComments(post.comments);
    setTotalComments(
      Array.isArray(post.comments) ? post.comments.length : next.length,
    );
    if (next.length > 0) {
      setComments(next);
      commentsFetchedRef.current = post._id;
    }
  }, [post._id, post.comments]);

  useEffect(() => {
    if (!post._id) return;
    if (commentsFetchedRef.current === post._id) return;

    const populated = normalizeComments(post.comments);
    if (populated.length > 0) {
      setComments(populated);
      commentsFetchedRef.current = post._id;
      return;
    }

    const expected = Array.isArray(post.comments) ? post.comments.length : 0;
    if (expected === 0) {
      commentsFetchedRef.current = post._id;
      return;
    }

    let cancelled = false;
    setLoadingComments(true);
    api
      .get('/post/single', { params: { postId: post._id } })
      .then(res => {
        if (cancelled) return;
        const data = res.data?.comments || res.data?.post?.comments || [];
        setComments(normalizeComments(data));
        commentsFetchedRef.current = post._id;
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setLoadingComments(false);
      });

    return () => {
      cancelled = true;
    };
  }, [post._id, post.comments]);

  // Reset image load error when post changes
  useEffect(() => {
    setImageLoadError(false);
  }, [post._id, post.photos]);

  useEffect(() => {
    setSelectedAudience(Number(data?.audience) || 3);
  }, [data?._id, data?.audience]);

  useEffect(() => {
    setShowFullCaption(false);
    setCaptionHasMore(false);
  }, [post._id, post.caption]);

  // Like, Love, Haha, Sad, Remove React, Place React logic
  const removeReact = async () => {
    if (reactLockRef.current) return;
    reactLockRef.current = true;
    const prevType = reactType;
    const prevCount = totalReacts;
    setTotalReacts(state => Math.max(0, state - 1));
    setReactType(false);
    setIsReacted(false);
    try {
      const res = await api.post('/react/removeReact', {
        id: post._id,
        postType: 'post',
        reactor: myProfileId,
      });
      if (res.status === 200 && Array.isArray(res.data?.reacts)) {
        setTotalReacts(uniqueReactCount(res.data.reacts));
        setPlacedReacts(uniqueReactTypes(res.data.reacts));
        return true;
      }
      if (res.status !== 200) {
        setTotalReacts(prevCount);
        setReactType(prevType);
        setIsReacted(!!prevType);
      }
    } catch (e) {
      setTotalReacts(prevCount);
      setReactType(prevType);
      setIsReacted(!!prevType);
      offlineNotice(e);
    } finally {
      reactLockRef.current = false;
    }
  };

  const placeReact = async (type: string) => {
    if (reactLockRef.current) return;
    reactLockRef.current = true;
    const prevType = reactType;
    const prevCount = totalReacts;
    const alreadyReacted = isReacted;
    if (!alreadyReacted) setTotalReacts(state => state + 1);
    setPlacedReacts(prev => {
      const withoutPrev = prev.filter(item => item !== prevType);
      return withoutPrev.includes(type) ? withoutPrev : [...withoutPrev, type];
    });
    setReactType(type);
    setIsReacted(true);
    try {
      const res = await api.post('/react/addReact', {
        id: post._id,
        postType: 'post',
        reactType: type,
      });
      if (res.status === 200 && Array.isArray(res.data?.reacts)) {
        setTotalReacts(uniqueReactCount(res.data.reacts));
        setPlacedReacts(uniqueReactTypes(res.data.reacts));
        const mine = res.data.reacts.find((react: any) =>
          sameId(react?.profile, myProfileId),
        );
        if (mine?.type) setReactType(mine.type);
        return true;
      }
      setTotalReacts(prevCount);
      setReactType(prevType);
      setIsReacted(!!prevType);
    } catch (e) {
      setTotalReacts(prevCount);
      setReactType(prevType);
      setIsReacted(!!prevType);
      offlineNotice(e);
    } finally {
      reactLockRef.current = false;
    }
  };

  // Like button handler for normal press
  const handleLikePress = () => {
    if (isReacted && reactType === 'like') {
      removeReact();
    } else {
      placeReact('like');
    }
  };

  // Long press handler to show reactions
  const handleLikeLongPress = () => {
    setShowReactions(true);
  };

  // Hide reactions when a reaction is selected or user taps elsewhere
  const handleSelectReaction = (type: string) => {
    setShowReactions(false);
    handleReact(type);
  };

  // Hide reactions when clicking outside
  const handleOutsidePress = () => {
    setShowReactions(false);
  };

  // Like button handler for each type
  const handleReact = (type: string) => {
    if (isReacted && reactType === type) {
      removeReact();
    } else {
      placeReact(type);
    }
  };

  const onClickShareNow = async () => {
    if (isSharing || !post._id) return;
    setIsSharing(true);
    try {
      const res = await api.post('/post/share', {
        postId: post._id,
        caption: shareCap.trim(),
      });
      if (res.status === 200) {
        setTotalShares(state => state + 1);
        setIsShareModal(false);
        setShareCap('');
        showToast({
          type: 'success',
          title: 'Post shared',
          message: 'The post was shared to your feed.',
        });
      }
    } catch (error: any) {
      if (!offlineNotice(error)) showToast({
        type: 'error',
        title: 'Could not share post',
        message: error?.response?.data?.message || 'Please try again.',
      });
    } finally {
      setIsSharing(false);
    }
  };

  // Navigation to post details (for comments)
  const postHeaderClick = () => {
    navigation.navigate('PostDetail', { postId: post._id });
  };

  // Post option menu logic
  const postOptionClick = () => setIsPostOption(!isPostOption);

  const applyPostUpdate = (updatedPost: any) => {
    if (!updatedPost?._id) return;
    if (updatedPost.audience != null) {
      setSelectedAudience(Number(updatedPost.audience) || 3);
    }
    CacheManager.updateCachedPost(updatedPost);
    emitPostUpdated(updatedPost);
    onPostUpdated?.(updatedPost);
  };

  const openEditPost = () => {
    setIsPostOption(false);
    navigation.navigate('EditPost', { postId: post._id });
  };

  const openEditAudience = () => {
    setSelectedAudience(Number(post.audience) || 3);
    setIsPostOption(false);
    setIsEditAudienceModal(true);
  };

  const closeEditAudience = () => {
    if (isUpdatingAudience) return;
    setIsEditAudienceModal(false);
    setSelectedAudience(Number(post.audience) || 3);
  };

  const saveAudience = async () => {
    if (isUpdatingAudience) return;
    setIsUpdatingAudience(true);
    try {
      const res = await api.post('/post/update', {
        postId: post._id,
        audience: selectedAudience,
      });
      if (res.status === 200) {
        const updatedPost = res.data?.post || {
          ...post,
          audience: selectedAudience,
        };
        applyPostUpdate(updatedPost);
        setIsEditAudienceModal(false);
        showToast({
          type: 'success',
          title: 'Audience updated',
          message: `This post is now visible to ${getAudienceOption(
            selectedAudience,
          ).label.toLowerCase()}.`,
        });
      }
    } catch (error: any) {
      console.error('Error updating audience:', error);
      if (!offlineNotice(error)) showToast({
        type: 'error',
        title: 'Could not update audience',
        message: error?.response?.data?.message || 'Please try again.',
      });
    } finally {
      setIsUpdatingAudience(false);
    }
  };

  // Handle post deletion
  const handleDeletePost = async () => {
    try {
      const res = await api.post(`/post/delete`, {
        postId: post._id,
        authorId: post.author._id,
      });
      if (res.status === 200) {
        // Close the modals
        setIsPostOption(false);
        setShowDeleteConfirmation(false);
        // Notify parent component that post was deleted
        if (onPostDeleted) {
          onPostDeleted(post._id);
        }
        console.log('Post deleted successfully');
        // Optionally show success message or trigger refresh
      }
    } catch (error) {
      console.error('Error deleting post:', error);
      offlineNotice(error);
    }
  };

  // Show delete confirmation
  const showDeleteConfirm = () => {
    setIsPostOption(false);
    setShowDeleteConfirmation(true);
  };

  const handleHidePost = () => {
    if (isAuth) {
      showDeleteConfirm();
      return;
    }
    void postFeed.hide();
  };

  const openSinglePost = () => {
    navigation.navigate('SinglePost', { postId: post._id });
  };

  // Handle comment button tap
  const handleCommentPress = () => {
    commentInputRef.current?.focus();
  };

  const handleHashtagPress = (hashtag: string) => {
    DeviceEventEmitter.emit('open-hashtag-search', hashtag);
  };

  const handleCommentAttachment = async () => {
    if (isPostingComment || isUploadingCommentAttachment) return;
    try {
      const permission =
        await requestPhotoPermission();
      if (permission.status !== 'granted') {
        Alert.alert(
          'Permission needed',
          'Photo library permission is required to attach an image.',
        );
        return;
      }
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ImagePicker.MediaTypeOptions.Images,
        ...compatibleImagePickerOptions,
        allowsEditing: false,
        quality: 0.8,
      });
      if (!result.canceled && result.assets?.[0]?.uri) {
        const asset = normalizeImageAsset(result.assets[0]);
        setCommentAttachment({
          uri: asset.uri,
          fileName: asset.fileName || 'comment.jpg',
          mimeType: asset.mimeType || 'image/jpeg',
        });
      }
    } catch (error) {
      console.log('Failed to select comment attachment:', error);
      Alert.alert(
        'Attachment failed',
        'Unable to select an image. Please try again.',
      );
    }
  };

  const handlePostImageLoad = (event: any) => {
    setImageLoading(false);
    setImageLoadError(false);
    const source = event?.nativeEvent?.source;
    const width = source?.width;
    const height = source?.height;
    if (!width || !height) return;
    const scaled = (CARD_WIDTH / width) * height;
    const shown = Math.min(POST_IMAGE_MAX_HEIGHT, Math.max(180, scaled));
    const key = String(post.photos || '');
    if (key) {
      if (postImageHeights.size >= POST_IMAGE_HEIGHTS_MAX) postImageHeights.clear();
      postImageHeights.set(key, shown);
    }
    setImageHeight(shown);
  };

  const retryPostImage = () => {
    setImageLoadError(false);
    setImageLoading(true);
    setImageRetryKey(value => value + 1);
  };

  // Handle posting a comment
  const handlePostComment = async () => {
    if ((!commentText.trim() && !commentAttachment) || isPostingComment) return;
    setIsPostingComment(true);
    try {
      let attachmentUrl = '';
      if (commentAttachment) {
        setIsUploadingCommentAttachment(true);
        const formData = new FormData();
        formData.append('image', {
          uri: commentAttachment.uri,
          name: commentAttachment.fileName || 'comment.jpg',
          type: commentAttachment.mimeType || 'image/jpeg',
        } as any);
        const uploadRes = await api.post('/upload/', formData);
        attachmentUrl = uploadRes.data?.secure_url || uploadRes.data?.url || '';
        if (uploadRes.status !== 200 || !attachmentUrl) {
          throw new Error('Comment attachment upload failed');
        }
      }
      const res = await api.post('/comment/addComment', {
        body: commentText.trim(),
        post: post._id,
        attachment: attachmentUrl,
      });
      if (res.status === 200 && res.data) {
        console.log('Comment response data:', res.data);
        // Ensure the comment has proper author information
        const newComment = {
          ...res.data,
          author: {
            fullName: myProfile?.fullName || 'You',
            profilePic: myProfile?.profilePic || default_pp_src,
            _id: myProfile?._id,
          },
          text: res.data.text || res.data.body || commentText,
          attachment: res.data.attachment || attachmentUrl,
          createdAt: res.data.createdAt || new Date().toISOString(),
        };
        console.log('Processed comment:', newComment);
        setComments(prev => [...normalizeComments(prev), newComment]);
        if (newComment._id) {
          setNewCommentIds(prev =>
            prev.includes(newComment._id) ? prev : [...prev, newComment._id],
          );
        }
        setTotalComments(count => count + 1);
        setCommentText('');
        setCommentAttachment(null);
      }
    } catch (e) {
      console.log('Failed to post comment:', e);
      Alert.alert(
        'Comment failed',
        'Unable to post your comment. Please try again.',
      );
    } finally {
      setIsUploadingCommentAttachment(false);
      setIsPostingComment(false);
    }
  };

  // Handle reply button press
  const handleReplyPress = (comment: any) => {
    setReplyingTo(comment);
    const authorId = commentAuthorId(comment);
    setReplyText(
      authorId ? `@[${commentAuthorName(comment)}](${authorId}) ` : '',
    );
  };

  // Handle posting a reply
  const handlePostReply = async () => {
    if (!replyText.trim() || !replyingTo || isPostingReply || !myProfileId)
      return;
    setIsPostingReply(true);
    try {
      const res = await api.post('/comment/addReply', {
        replyMsg: replyText.trim(),
        authorId: myProfileId,
        commentId: replyingTo._id,
      });
      if (res.status === 200 && res.data?._id) {
        const newReply = {
          ...res.data,
          author: res.data.author || {
            fullName: myProfile?.fullName || 'You',
            profilePic: myProfile?.profilePic || default_pp_src,
            _id: myProfileId,
          },
          text: res.data.text || res.data.body || replyText.trim(),
          createdAt: res.data.createdAt || new Date().toISOString(),
        };

        setComments(prev =>
          prev.map(comment => {
            if (sameId(comment._id, replyingTo._id)) {
              const existing = Array.isArray(comment.replies)
                ? comment.replies
                : [];
              if (
                existing.some((reply: any) => sameId(reply?._id, newReply._id))
              ) {
                return comment;
              }
              return {
                ...comment,
                replies: [...existing, newReply],
              };
            }
            return comment;
          }),
        );

        setReplyText('');
        setReplyingTo(null);
      }
    } catch (e) {
      console.log(e);
      offlineNotice(e);
    } finally {
      setIsPostingReply(false);
    }
  };

  const handleDeleteComment = (comment: any) => {
    if (!comment?._id || deletingId) return;
    Alert.alert('Delete comment', 'Delete this comment?', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          setDeletingId(comment._id);
          try {
            const res = await api.post('/comment/deleteComment', {
              commentId: comment._id,
              postId: post._id,
            });
            if (res.status === 200) {
              setComments(prev =>
                prev.filter(item => !sameId(item._id, comment._id)),
              );
              setTotalComments(count => Math.max(0, count - 1));
              if (sameId(replyingTo?._id, comment._id)) {
                cancelReply();
              }
            }
          } catch (e) {
            console.log(e);
            offlineNotice(e);
          } finally {
            setDeletingId(null);
          }
        },
      },
    ]);
  };

  const startEditing = (comment: any) => {
    setCommentMenuId(null);
    setEditingCommentId(comment._id);
    setEditingText(
      comment.text || comment.body || comment.content || comment.message || '',
    );
  };

  const cancelEditing = () => {
    setEditingCommentId(null);
    setEditingText('');
  };

  const handleUpdateComment = async (comment: any, isReply: boolean) => {
    const text = editingText.trim();
    if (!comment?._id || !text || updatingCommentId) return;
    setUpdatingCommentId(comment._id);
    try {
      const res = await api.post(
        isReply ? '/comment/updateReply' : '/comment/updateComment',
        isReply
          ? { replyId: comment._id, body: text }
          : { commentId: comment._id, body: text },
      );
      if (res.status === 200) {
        const updated = res.data || {};
        const updatedBody = updated.body || updated.text || text;
        setComments(prev =>
          prev.map(item => {
            if (!isReply && sameId(item._id, comment._id)) {
              return {
                ...item,
                ...updated,
                author: item.author,
                body: updatedBody,
                text: updatedBody,
              };
            }
            return {
              ...item,
              replies: (item.replies || []).map((reply: any) =>
                isReply && sameId(reply._id, comment._id)
                  ? {
                      ...reply,
                      ...updated,
                      author: reply.author,
                      body: updatedBody,
                      text: updatedBody,
                    }
                  : reply,
              ),
            };
          }),
        );
        cancelEditing();
      }
    } catch (e) {
      Alert.alert('Unable to update', 'Please try again.');
    } finally {
      setUpdatingCommentId(null);
    }
  };

  const handleDeleteReply = (commentId: string, reply: any) => {
    if (!reply?._id || deletingId) return;
    Alert.alert('Delete reply', 'Delete this reply?', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          setDeletingId(reply._id);
          try {
            const res = await api.post('/comment/deleteReply', {
              replyId: reply._id,
            });
            if (res.status === 200) {
              setComments(prev =>
                prev.map(comment => {
                  if (!sameId(comment._id, commentId)) return comment;
                  return {
                    ...comment,
                    replies: (comment.replies || []).filter(
                      (item: any) => !sameId(item?._id, reply._id),
                    ),
                  };
                }),
              );
            }
          } catch (e) {
            console.log(e);
            offlineNotice(e);
          } finally {
            setDeletingId(null);
          }
        },
      },
    ]);
  };

  const handleCommentLike = async (comment: any, reactionType = 'like') => {
    if (!comment?._id || !myProfileId || likingCommentId) return;
    const previousReacts = Array.isArray(comment.reacts) ? comment.reacts : [];
    const currentReact = previousReacts.find(
      (react: any) =>
        sameId(react, myProfileId) ||
        sameId(react?._id, myProfileId) ||
        sameId(react?.profile, myProfileId),
    );
    const already = Boolean(currentReact);
    const shouldRemove =
      already && (currentReact?.type || 'like') === reactionType;
    const optimisticReacts = shouldRemove
      ? previousReacts.filter(
          (react: any) =>
            !sameId(react, myProfileId) && !sameId(react?.profile, myProfileId),
        )
      : [
          ...previousReacts.filter(
            (react: any) =>
              !sameId(react, myProfileId) &&
              !sameId(react?.profile, myProfileId),
          ),
          { profile: myProfileId, type: reactionType },
        ];

    setLikingCommentId(comment._id);
    setComments(prev =>
      updateCommentReacts(prev, comment._id, optimisticReacts),
    );

    try {
      const endpoint = shouldRemove
        ? '/comment/removeReact'
        : '/comment/addReact';
      const res = await api.post(endpoint, {
        commentId: comment._id,
        reactorId: myProfileId,
        ...(shouldRemove ? {} : { reactType: reactionType }),
      });
      if (res.status === 200) {
        const nextReacts = Array.isArray(res.data?.reacts)
          ? res.data.reacts
          : Array.isArray(res.data?.comment?.reacts)
          ? res.data.comment.reacts
          : optimisticReacts;
        setComments(prev => updateCommentReacts(prev, comment._id, nextReacts));
      } else {
        setComments(prev =>
          updateCommentReacts(prev, comment._id, previousReacts),
        );
      }
    } catch (e) {
      setComments(prev =>
        updateCommentReacts(prev, comment._id, previousReacts),
      );
      offlineNotice(e);
      Alert.alert(
        'Reaction failed',
        'Unable to update this reaction. Please try again.',
      );
    } finally {
      setLikingCommentId(null);
    }
  };

  const cancelReply = () => {
    setReplyingTo(null);
    setReplyText('');
  };

  const renderCommentThread = (c: any, isReply = false, parentId?: string) => {
    const body = c.text || c.body || c.content || c.message || '';
    const liked = commentHasMyReact(c, myProfileId);
    const reactCount = Array.isArray(c.reacts) ? c.reacts.length : 0;
    const replies = Array.isArray(c.replies)
      ? c.replies.filter(isPopulatedComment)
      : [];
    const isMine = sameId(c.author, myProfileId);
    const menuOpen = commentMenuId === c._id;
    const attachment = c.image || c.photo || c.attachment;
    const isReplyingHere = !isReply && sameId(replyingTo?._id, c._id);
    const isEditing = editingCommentId === c._id;

    return (
      <View
        key={c._id || Math.random()}
        style={[styles.fbCommentRow, isReply && styles.fbReplyRow]}
      >
        <UserPP
          image={c.author?.profilePic || default_pp_src}
          isActive={false}
          size={isReply ? 28 : 32}
        />
        <View style={styles.fbCommentInfo}>
          <View style={styles.fbCommentBox}>
            <View
              style={[
                styles.fbNameComment,
                { backgroundColor: commentBubbleBg },
              ]}
            >
              <VerifiedName
                name={commentAuthorName(c)}
                verified={Boolean(
                  c.author?.isVerified ||
                    c.author?.user?.isVerified ||
                    c.isVerified,
                )}
                verifiedColor={feed.postAccent}
                textStyle={[styles.fbAuthorName, { color: textColor }]}
                numberOfLines={1}
              />
              {isEditing ? (
                <View style={styles.commentEditContainer}>
                  <TextInput
                    value={editingText}
                    onChangeText={setEditingText}
                    autoFocus
                    multiline
                    maxLength={255}
                    editable={updatingCommentId !== c._id}
                    style={[
                      styles.commentEditInput,
                      { color: textColor, borderColor },
                    ]}
                    placeholder={
                      isReply ? 'Edit your reply' : 'Edit your comment'
                    }
                    placeholderTextColor={subTextColor}
                  />
                  <View style={styles.commentEditActions}>
                    <TouchableOpacity
                      onPress={cancelEditing}
                      disabled={updatingCommentId === c._id}
                    >
                      <Text
                        style={[
                          styles.fbReactLink,
                          { color: commentActionColor },
                        ]}
                      >
                        Cancel
                      </Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      onPress={() => handleUpdateComment(c, isReply)}
                      disabled={
                        !editingText.trim() || updatingCommentId === c._id
                      }
                    >
                      {updatingCommentId === c._id ? (
                        <ActivityIndicator size="small" color={accentColor} />
                      ) : (
                        <Text
                          style={[
                            styles.fbReactLink,
                            { color: accentColor, fontWeight: '700' },
                          ]}
                        >
                          Save
                        </Text>
                      )}
                    </TouchableOpacity>
                  </View>
                </View>
              ) : !!body.trim() ? (
                <Text style={[styles.fbCommentText, { color: textColor }]}>
                  {renderMentionBody(
                    body,
                    profileId =>
                      navigation.navigate('ConnectProfile', {
                        connectId: profileId,
                      }),
                    { color: textColor },
                    { color: accentColor, fontWeight: '600' },
                    handleHashtagPress,
                  )}
                </Text>
              ) : null}
            </View>
            {myProfileId ? (
              <View style={styles.fbOptionsWrap}>
                <TouchableOpacity
                  onPress={() => setCommentMenuId(menuOpen ? null : c._id)}
                  hitSlop={8}
                  style={styles.fbOptionsBtn}
                >
                  <FAIcon
                    name="ellipsis-h"
                    size={12}
                    color={commentActionColor}
                  />
                </TouchableOpacity>
                {menuOpen ? (
                  <View
                    style={[
                      styles.fbOptionsMenu,
                      { backgroundColor: cardBg, borderColor },
                    ]}
                  >
                    {isMine ? (
                      <TouchableOpacity
                        onPress={() => startEditing(c)}
                        disabled={!!updatingCommentId}
                      >
                        <Text
                          style={[styles.fbOptionsText, { color: textColor }]}
                        >
                          {isReply ? 'Edit Reply' : 'Edit Comment'}
                        </Text>
                      </TouchableOpacity>
                    ) : null}
                    {isMine || isAuth ? (
                      <TouchableOpacity
                        onPress={() => {
                          setCommentMenuId(null);
                          if (isReply && parentId) handleDeleteReply(parentId, c);
                          else handleDeleteComment(c);
                        }}
                        disabled={deletingId === c._id}
                      >
                        <Text
                          style={[
                            styles.fbOptionsDanger,
                            { color: themeColors.status?.error || '#FF4444' },
                          ]}
                        >
                          {deletingId === c._id
                            ? 'Deleting...'
                            : isReply
                            ? 'Delete Reply'
                            : 'Delete Comment'}
                        </Text>
                      </TouchableOpacity>
                    ) : null}
                    {!isMine ? (
                      <TouchableOpacity
                        onPress={() => {
                          setCommentMenuId(null);
                          report.open({
                            kind: 'comment',
                            contentId: c._id,
                            profileId: commentAuthorId(c),
                            name: commentAuthorName(c),
                            text: body,
                          });
                        }}
                        accessibilityRole="button"
                      >
                        <Text
                          style={[
                            styles.fbOptionsDanger,
                            { color: themeColors.status?.error || '#FF4444' },
                          ]}
                        >
                          {isReply ? 'Report Reply' : 'Report Comment'}
                        </Text>
                      </TouchableOpacity>
                    ) : null}
                  </View>
                ) : null}
              </View>
            ) : null}
          </View>
          {attachment ? (
            <Image
              source={{ uri: sizedImage(attachment, 240) }}
              style={styles.commentAttachment}
              onError={() => console.log('Failed to load comment attachment')}
            />
          ) : null}
          <View style={styles.fbCommentReact}>
            <TouchableOpacity
              onPress={() => {
                if (activeCommentReactId === c._id) return;
                handleCommentLike(c);
              }}
              onLongPress={() => setActiveCommentReactId(c._id)}
              delayLongPress={450}
              disabled={likingCommentId === c._id}
            >
              <Text
                style={[
                  styles.fbReactLink,
                  { color: liked ? accentColor : commentActionColor },
                  liked && { fontWeight: '700' },
                ]}
              >
                {likingCommentId === c._id
                  ? '…'
                  : `${getReactLabel(
                      c.reacts?.find(
                        (react: any) =>
                          sameId(react, myProfileId) ||
                          sameId(react?.profile, myProfileId),
                      )?.type,
                    )}${reactCount > 0 ? ` · ${reactCount}` : ''}`}
              </Text>
            </TouchableOpacity>
            {activeCommentReactId === c._id ? (
              <View style={styles.commentReactionPicker}>
                <ReactPicker
                  reactType={
                    c.reacts?.find((react: any) =>
                      sameId(react?.profile, myProfileId),
                    )?.type
                  }
                  onSelect={(type: string) => {
                    setActiveCommentReactId(null);
                    handleCommentLike(c, type);
                  }}
                  backgroundColor={cardBg}
                  borderColor={borderColor}
                />
              </View>
            ) : null}
            {!isReply ? (
              <TouchableOpacity onPress={() => handleReplyPress(c)}>
                <Text
                  style={[styles.fbReactLink, { color: commentActionColor }]}
                >
                  Reply
                </Text>
              </TouchableOpacity>
            ) : null}
            <Text style={[styles.fbCommentTime, { color: commentTimeColor }]}>
              {c.createdAt ? moment(c.createdAt).fromNow() : ''}
            </Text>
            {!isReply && replies.length > 0 ? (
              <Text
                style={[styles.fbReplyCount, { color: commentActionColor }]}
              >
                · {replies.length} {replies.length === 1 ? 'reply' : 'replies'}
              </Text>
            ) : null}
          </View>
          {isReplyingHere ? (
            <View style={styles.fbNewReply}>
              <View style={styles.fbReplyingToRow}>
                <Text
                  style={[styles.fbReplyingToLabel, { color: subTextColor }]}
                >
                  Replying to{' '}
                  <Text style={{ fontWeight: '700', color: textColor }}>
                    {commentAuthorName(c)}
                  </Text>
                </Text>
                <TouchableOpacity onPress={cancelReply} hitSlop={8}>
                  <Icon name="close" size={14} color={subTextColor} />
                </TouchableOpacity>
              </View>
              <View
                style={[
                  styles.fbCommentField,
                  { backgroundColor: inputBg, borderColor },
                ]}
              >
                <MentionTextInput
                  myProfileId={myProfileId}
                  style={[
                    styles.fbFieldText,
                    { color: inputText },
                    isPostingReply ? { opacity: 0.6 } : null,
                  ]}
                  placeholder={
                    isPostingReply
                      ? 'Posting reply...'
                      : `Reply to ${commentAuthorName(c)}`
                  }
                  placeholderTextColor={subTextColor}
                  value={replyText}
                  onChangeText={setReplyText}
                  editable={!isPostingReply}
                  multiline
                  returnKeyType="send"
                  onSubmitEditing={handlePostReply}
                />
                <TouchableOpacity
                  onPress={handlePostReply}
                  disabled={isPostingReply}
                  style={styles.fbFieldSend}
                >
                  {isPostingReply ? (
                    <ActivityIndicator size="small" color={accentColor} />
                  ) : (
                    <FAIcon
                      name="paper-plane"
                      size={14}
                      color={accentColor}
                      solid={false}
                    />
                  )}
                </TouchableOpacity>
              </View>
            </View>
          ) : null}
          {!isReply && replies.length > 0 ? (
            <View
              style={[
                styles.fbRepliesThread,
                {
                  borderLeftColor: isDarkMode
                    ? 'rgba(255,255,255,0.1)'
                    : 'rgba(0,0,0,0.08)',
                },
              ]}
            >
              {replies.map((reply: any) =>
                renderCommentThread(reply, true, c._id),
              )}
            </View>
          ) : null}
        </View>
      </View>
    );
  };

  // Hidden, snoozed or reported: a short note with Undo takes the card's place.
  if (postFeed.state) return <FeedHiddenCard feed={postFeed} post={post} />;

  // Render
  return (
    <View
      style={[
        styles.postContainer,
        // Content layer: "glass-lite" with the rim and a soft shadow.
        glassLiteRaised(isDarkMode, GLASS_RADIUS.feedCard),
        { backgroundColor: cardBg, borderColor },
      ]}
    >
      <View style={styles.header}>
        {postType === 'profilePic' && (
          <View
            style={[styles.reasonRow, { borderBottomColor: feed.postDivider }]}
          >
            <View
              style={[
                styles.reasonBadge,
                { backgroundColor: feed.postAccentSoft },
              ]}
            >
              <Icon name="photo-camera" size={12} color={accentColor} />
              <Text style={[styles.reasonBadgeText, { color: textColor }]}>
                Updated profile picture
              </Text>
            </View>
          </View>
        )}
        <View style={styles.authorInfo}>
          <TouchableOpacity
            onPress={() => {
              if (authorId && authorId !== String(myProfileId || '')) {
                (navigation as any).navigate('ConnectProfile', {
                  connectId: authorId,
                });
              }
            }}
          >
            <UserPP
              image={post.author?.profilePic || default_pp_src}
              isActive={post.author?.isActive}
              size={40}
            />
          </TouchableOpacity>
          <View style={styles.headerInfo}>
            <TouchableOpacity
              onPress={() => {
                if (authorId && authorId !== String(myProfileId || '')) {
                  (navigation as any).navigate('ConnectProfile', {
                    connectId: authorId,
                  });
                }
              }}
              style={styles.authorNameRow}
            >
              <VerifiedName
                style={styles.authorNameWrap}
                name={post.author?.fullName || 'Unknown User'}
                verified={post.author?.isVerified}
                verifiedColor={feed.postAccent}
                textStyle={[styles.authorName, { color: textColor }]}
                numberOfLines={2}
              />
              {post.author?.isOfficial ? (
                <View
                  style={[
                    styles.officialBadge,
                    { backgroundColor: feed.postAccentSoft },
                  ]}
                >
                  <Icon name="check" size={9} color="#9be6f6" />
                </View>
              ) : null}
              {post.feelings ? (
                <Text style={[styles.feelingsLabel, { color: subTextColor }]}>
                  is feeling{' '}
                  <Text style={[styles.feelingsValue, { color: textColor }]}>
                    {post.feelings}
                  </Text>
                </Text>
              ) : null}
              {post.location ? (
                <Text style={[styles.feelingsLabel, { color: subTextColor }]}>
                  at{' '}
                  <Text style={[styles.feelingsValue, { color: textColor }]}>
                    {post.location}
                  </Text>
                </Text>
              ) : null}
            </TouchableOpacity>
            <TouchableOpacity
              onPress={openSinglePost}
              style={styles.timeContainer}
            >
              <Text style={[styles.time, { color: subTextColor }]}>
                {post.createdAt
                  ? moment(post.createdAt).fromNow()
                  : 'Unknown time'}
              </Text>
              <Icon
                name={getAudienceOption(post.audience).icon}
                size={13}
                color={subTextColor}
                style={styles.audienceIcon}
              />
            </TouchableOpacity>
            <FeedReasonLine reason={post.feedContext?.reason} />
          </View>
          <View style={styles.headerRight}>
            <TouchableOpacity
              onPress={postOptionClick}
              style={styles.headerIconBtn}
              hitSlop={8}
            >
              <Icon name="more-horiz" size={22} color={subTextColor} />
            </TouchableOpacity>
            <TouchableOpacity
              onPress={handleHidePost}
              style={styles.headerIconBtn}
              hitSlop={8}
            >
              <Icon name="close" size={20} color={subTextColor} />
            </TouchableOpacity>
          </View>
        </View>
        <Modal visible={isPostOption} transparent animationType="slide">
          <TouchableOpacity
            style={styles.modalOverlay}
            onPress={() => setIsPostOption(false)}
            activeOpacity={1}
          >
            <View
              style={[
                styles.optionMenu,
                glassShadow(isDarkMode, 'high'),
                { backgroundColor: sheetBg, borderColor },
              ]}
            >
              <GlassSheetFill />
              <View style={styles.optionMenuHeader}>
                <View
                  style={[
                    styles.optionMenuHandle,
                    { backgroundColor: glassPalette(isDarkMode).grabber },
                  ]}
                />
              </View>

              {post.author?._id === myProfileId && (
                <>
                  <TouchableOpacity
                    style={[
                      styles.optionMenuItem,
                      { borderBottomColor: borderColor },
                    ]}
                    onPress={openEditPost}
                  >
                    <View
                      style={[
                        styles.optionMenuIcon,
                        { backgroundColor: themeColors.primary + '15' },
                      ]}
                    >
                      <Icon name="edit" size={20} color={themeColors.primary} />
                    </View>
                    <View style={styles.optionMenuContent}>
                      <Text
                        style={[styles.optionMenuTitle, { color: textColor }]}
                      >
                        Edit Post
                      </Text>
                      <Text
                        style={[
                          styles.optionMenuSubtitle,
                          { color: subTextColor },
                        ]}
                      >
                        Make changes to your post
                      </Text>
                    </View>
                    <Icon name="chevron-right" size={20} color={subTextColor} />
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={[
                      styles.optionMenuItem,
                      { borderBottomColor: borderColor },
                    ]}
                    onPress={openEditAudience}
                  >
                    <View
                      style={[
                        styles.optionMenuIcon,
                        { backgroundColor: themeColors.primary + '15' },
                      ]}
                    >
                      <Icon
                        name="people"
                        size={20}
                        color={themeColors.primary}
                      />
                    </View>
                    <View style={styles.optionMenuContent}>
                      <Text
                        style={[styles.optionMenuTitle, { color: textColor }]}
                      >
                        Edit Audience
                      </Text>
                      <Text
                        style={[
                          styles.optionMenuSubtitle,
                          { color: subTextColor },
                        ]}
                      >
                        Change who can see this post
                      </Text>
                    </View>
                    <Icon name="chevron-right" size={20} color={subTextColor} />
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={[styles.optionMenuItem, styles.optionMenuItemDanger]}
                    onPress={showDeleteConfirm}
                  >
                    <View
                      style={[
                        styles.optionMenuIcon,
                        { backgroundColor: themeColors.status.error + '15' },
                      ]}
                    >
                      <Icon
                        name="delete"
                        size={20}
                        color={themeColors.status.error}
                      />
                    </View>
                    <View style={styles.optionMenuContent}>
                      <Text
                        style={[
                          styles.optionMenuTitle,
                          { color: themeColors.status.error },
                        ]}
                      >
                        Delete Post
                      </Text>
                      <Text
                        style={[
                          styles.optionMenuSubtitle,
                          { color: themeColors.status.error + '80' },
                        ]}
                      >
                        Remove this post permanently
                      </Text>
                    </View>
                    <Icon
                      name="chevron-right"
                      size={20}
                      color={themeColors.status.error}
                    />
                  </TouchableOpacity>
                </>
              )}

              {post.author?._id !== myProfileId && (
                <FeedMenuItems feed={postFeed} post={post} />
              )}
            </View>
          </TouchableOpacity>
        </Modal>

        <FeedSheets feed={postFeed} post={post} />
        {report.sheet}

        <Modal
          visible={showDeleteConfirmation}
          transparent
          animationType="fade"
        >
          <TouchableOpacity
            style={[styles.modalOverlay, { justifyContent: 'center' }]}
            onPress={() => setShowDeleteConfirmation(false)}
            activeOpacity={1}
          >
            <View
              style={[
                styles.deleteConfirmModal,
                glassShadow(isDarkMode, 'high'),
                {
                  backgroundColor: glassPalette(isDarkMode).fallback.sheet,
                  borderColor,
                },
              ]}
            >
              <View style={styles.deleteConfirmHeader}>
                <View
                  style={[
                    styles.deleteConfirmIcon,
                    { backgroundColor: themeColors.status.error + '15' },
                  ]}
                >
                  <Icon
                    name="delete"
                    size={28}
                    color={themeColors.status.error}
                  />
                </View>
                <Text style={[styles.deleteConfirmTitle, { color: textColor }]}>
                  Delete Post
                </Text>
                <Text
                  style={[styles.deleteConfirmMessage, { color: subTextColor }]}
                >
                  Are you sure you want to delete this post? This action cannot
                  be undone and the post will be permanently removed.
                </Text>
              </View>

              <View style={styles.deleteConfirmButtons}>
                <TouchableOpacity
                  style={[
                    styles.deleteConfirmBtn,
                    styles.cancelBtn,
                    { backgroundColor: glassPalette(isDarkMode).fallback.input },
                  ]}
                  onPress={() => setShowDeleteConfirmation(false)}
                >
                  <Text
                    style={[styles.deleteConfirmBtnText, { color: textColor }]}
                  >
                    Cancel
                  </Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[styles.deleteConfirmBtn, styles.deleteBtn]}
                  onPress={handleDeletePost}
                >
                  <Icon
                    name="delete"
                    size={18}
                    color="#fff"
                    style={{ marginRight: 8 }}
                  />
                  <Text
                    style={[styles.deleteConfirmBtnText, { color: '#fff' }]}
                  >
                    Delete Post
                  </Text>
                </TouchableOpacity>
              </View>
            </View>
          </TouchableOpacity>
        </Modal>
      </View>
      <View style={styles.body}>
        {post.caption ? (
          <View style={styles.captionBlock}>
            <TouchableOpacity onPress={openSinglePost} activeOpacity={0.85}>
              <Text
                style={[styles.caption, { color: textColor }]}
                numberOfLines={showFullCaption ? undefined : CAPTION_LINES}
                onLayout={event =>
                  noteCaptionHeight('shown', event.nativeEvent.layout.height)
                }
              >
                {renderMentionBody(
                  post.caption,
                  profileId =>
                    navigation.navigate('ConnectProfile', {
                      connectId: profileId,
                    }),
                  { color: textColor },
                  { color: accentColor, fontWeight: '600' },
                  handleHashtagPress,
                )}
              </Text>
            </TouchableOpacity>
            {/* The whole caption, unseen: taller than the one above = cut off. */}
            <Text
              key={`${post._id}-${post.caption}`}
              pointerEvents="none"
              accessibilityElementsHidden
              importantForAccessibility="no-hide-descendants"
              style={[styles.caption, styles.captionMeasure]}
              onLayout={event =>
                noteCaptionHeight('full', event.nativeEvent.layout.height)
              }
            >
              {renderMentionBody(
                post.caption,
                profileId =>
                  navigation.navigate('ConnectProfile', {
                    connectId: profileId,
                  }),
                { color: textColor },
                { color: accentColor, fontWeight: '600' },
                handleHashtagPress,
              )}
            </Text>
            {captionHasMore ? (
              <TouchableOpacity
                onPress={() => setShowFullCaption(expanded => !expanded)}
                style={styles.seeMoreButton}
                hitSlop={8}
                accessibilityRole="button"
              >
                <Text style={[styles.seeMoreText, { color: accentColor }]}>
                  {showFullCaption ? 'See less' : 'See more'}
                </Text>
              </TouchableOpacity>
            ) : null}
          </View>
        ) : null}

        {postImageUrls.length > 1 ? (
          <View
            style={[
              styles.postGallery,
              gallerySize === 2
                ? styles.postGallery2
                : gallerySize === 3
                ? styles.postGallery3
                : gallerySize === 4
                ? styles.postGallery4
                : styles.postGallery5,
              showAllGallery
                ? {
                    height:
                      galleryRowCount * 180 +
                      Math.max(0, galleryRowCount - 1) * 2 +
                      44,
                  }
                : null,
            ]}
          >
            {postImageUrls
              .slice(0, showAllGallery ? postImageUrls.length : 4)
              .map((url, index) => {
                const key = `${url}-${index}`;
                const isVideo = isVideoFileUrl(url);
                const showsMore =
                  !showAllGallery && index === 3 && postImageUrls.length > 4;
                const itemStyle = [
                  styles.postGalleryItem,
                  showAllGallery ? styles.postGalleryItemExpanded : null,
                  gallerySize === 2 ? styles.postGalleryItemTwo : null,
                  gallerySize === 3 && index === 0
                    ? styles.postGalleryLead
                    : null,
                ];
                // Not inside a button: pressing play would open the post
                if (isVideo && !showsMore) {
                  return (
                    <PostVideo key={key} uri={getAssetUrl(url)} style={itemStyle} />
                  );
                }
                return (
                  <TouchableOpacity
                    key={key}
                    onPress={
                      showsMore ? () => setShowAllGallery(true) : openSinglePost
                    }
                    activeOpacity={0.9}
                    style={itemStyle}
                  >
                    {isVideo ? (
                      <PostVideo
                        uri={getAssetUrl(url)}
                        style={styles.postGalleryImage}
                        still
                      />
                    ) : (
                      <Image
                        source={{ uri: sizedImage(getAssetUrl(url), 320) }}
                        style={styles.postGalleryImage}
                        resizeMode="cover"
                      />
                    )}
                    {showsMore ? (
                      <View style={styles.postGalleryMore} pointerEvents="none">
                        <Text style={styles.postGalleryMoreText}>Show more</Text>
                        <Text style={styles.postGalleryMoreCount}>
                          +{postImageUrls.length - 4}
                        </Text>
                      </View>
                    ) : null}
                  </TouchableOpacity>
                );
              })}
            {showAllGallery ? (
              <TouchableOpacity
                onPress={() => setShowAllGallery(false)}
                style={styles.postGalleryCollapse}
                accessibilityRole="button"
                accessibilityLabel="Show fewer photos"
              >
                <Text style={styles.postGalleryCollapseText}>Show less</Text>
              </TouchableOpacity>
            ) : null}
          </View>
        ) : isVideoFileUrl(postImageUrls[0]) ? (
          <PostVideo
            key={postImageUrls[0]}
            uri={getAssetUrl(postImageUrls[0])}
          />
        ) : postImageUrls.length === 1 ? (
          <TouchableOpacity
            onPress={openSinglePost}
            activeOpacity={0.92}
            style={[
              styles.attachmentContainer,
              {
                backgroundColor: feed.mediaBg,
                ...(imageLoadError
                  ? {
                      height:
                        postType === 'profilePic'
                          ? Math.min(280, SCREEN_WIDTH - 24)
                          : imageHeight,
                    }
                  : {}),
              },
              postType === 'profilePic' && styles.attachmentProfilePic,
            ]}
          >
            {imageLoading && (
              <SkeletonBlock
                width={postType === 'profilePic' ? PROFILE_PIC_SIZE : '100%'}
                height={
                  postType === 'profilePic' ? PROFILE_PIC_SIZE : imageHeight
                }
                borderRadius={
                  postType === 'profilePic' ? PROFILE_PIC_SIZE / 2 : 0
                }
                style={
                  postType === 'profilePic'
                    ? styles.postProfilePic
                    : styles.postImage
                }
              />
            )}
            {imageLoadError ? (
              <View style={styles.imageError}>
                <TouchableOpacity
                  onPress={retryPostImage}
                  accessibilityRole="button"
                  accessibilityLabel="Reload post image"
                  style={styles.imageRetryButton}
                >
                  <Icon name="refresh" size={30} color={subTextColor} />
                </TouchableOpacity>
              </View>
            ) : (
              <Image
                key={imageRetryKey}
                source={{
                  uri: screenImage(getAssetUrl(postImageUrls[0])),
                }}
                style={[
                  postType === 'profilePic'
                    ? [styles.postProfilePic, { borderColor: feed.postBorder }]
                    : [
                        styles.postImage,
                        { height: imageHeight, backgroundColor: feed.mediaBg },
                      ],
                  imageLoading && styles.imageOverlay,
                ]}
                resizeMode="cover"
                onError={() => {
                  setImageLoading(false);
                  setImageLoadError(true);
                }}
                onLoad={handlePostImageLoad}
              />
            )}
          </TouchableOpacity>
        ) : null}
      </View>
      <View style={styles.footer}>
        {showReactions ? (
          <Pressable style={styles.reactDismiss} onPress={handleOutsidePress} />
        ) : null}
        {totalReacts > 0 || totalComments > 0 || totalShares > 0 ? (
          <View
            style={[
              styles.countsRow,
              hasMedia ? null : styles.countsRowAfterText,
              { borderBottomColor: feed.postDivider },
            ]}
          >
            <TouchableOpacity
              style={styles.reactsCountLeft}
              onPress={openSinglePost}
              activeOpacity={0.7}
              accessibilityLabel={`${totalReacts} ${totalReacts === 1 ? 'reaction' : 'reactions'}`}
            >
              {totalReacts > 0 ? (
                <>
                  <PlacedReactIcons placedReacts={placedReacts} />
                  <Text style={[styles.countText, { color: subTextColor }]}>
                    {totalReacts}
                  </Text>
                </>
              ) : null}
            </TouchableOpacity>
            <View style={styles.countsRight}>
              {totalComments > 0 ? (
                <TouchableOpacity
                  style={styles.countItem}
                  onPress={openSinglePost}
                  activeOpacity={0.7}
                >
                  <Text style={[styles.countText, { color: subTextColor }]}>
                    {totalComments} {totalComments === 1 ? 'comment' : 'comments'}
                  </Text>
                </TouchableOpacity>
              ) : null}
              {totalShares > 0 ? (
                <TouchableOpacity
                  style={styles.countItem}
                  onPress={openSinglePost}
                  activeOpacity={0.7}
                >
                  <Text style={[styles.countText, { color: subTextColor }]}>
                    {totalShares} {totalShares === 1 ? 'share' : 'shares'}
                  </Text>
                </TouchableOpacity>
              ) : null}
            </View>
          </View>
        ) : !hasMedia || postType === 'profilePic' ? (
          <View style={[styles.countsDivider, { backgroundColor: feed.postDivider }]} />
        ) : null}
        <View
          style={[styles.actionBar, { borderBottomColor: feed.postDivider }]}
        >
          <View
            style={[
              styles.reactButtonsWrap,
              isAuth && styles.actionBarItemHalf,
            ]}
          >
            <TouchableOpacity
              onPress={handleLikePress}
              onLongPress={handleLikeLongPress}
              delayLongPress={450}
              style={[
                styles.actionButton,
                styles.actionBarItemFill,
                reactType ? { backgroundColor: feed.postHover } : null,
              ]}
            >
              <View style={styles.reactLikeInner}>
                <View style={styles.reactIconSlot}>
                  <CurrentReactIcon reactType={reactType} size={18} />
                </View>
                {SHOW_ACTION_LABELS ? (
                  <Text
                    style={[
                      styles.actionLabel,
                      { color: reactType ? accentColor : subTextColor },
                    ]}
                  >
                    {getReactLabel(reactType)}
                  </Text>
                ) : null}
              </View>
            </TouchableOpacity>
            {showReactions ? (
              <View
                style={styles.reactionPopupWrapper}
                pointerEvents="box-none"
              >
                <ReactPicker
                  reactType={reactType}
                  onSelect={handleSelectReaction}
                  backgroundColor={cardBg}
                  borderColor={borderColor}
                />
              </View>
            ) : null}
          </View>
          <TouchableOpacity
            onPress={handleCommentPress}
            style={[
              styles.actionButton,
              styles.actionBarItem,
              isAuth && styles.actionBarItemHalf,
            ]}
          >
            <FAIcon
              name="comment"
              size={16}
              color={subTextColor}
              solid={false}
            />
            {SHOW_ACTION_LABELS ? (
              <Text style={[styles.actionLabel, { color: subTextColor }]}>
                Comment
              </Text>
            ) : null}
          </TouchableOpacity>
          {!isAuth ? (
            <TouchableOpacity
              onPress={() => setIsShareModal(true)}
              style={[styles.actionButton, styles.actionBarItem]}
            >
              <FAIcon
                name="share"
                size={16}
                color={subTextColor}
                solid={false}
              />
              {SHOW_ACTION_LABELS ? (
                <Text style={[styles.actionLabel, { color: subTextColor }]}>
                  Share
                </Text>
              ) : null}
            </TouchableOpacity>
          ) : null}
        </View>
        {/* Left out when empty: its padding would push the comment box down. */}
        {loadingComments || comments.length > 0 ? (
          <ScrollView
            style={styles.commentsList}
            nestedScrollEnabled
            showsVerticalScrollIndicator
          >
            {loadingComments ? (
              <Text style={[styles.noCommentsText, { color: subTextColor }]}>
                Loading comments…
              </Text>
            ) : comments.length === 0 ? null : (
              (showAllComments
                ? comments
                : [
                    ...comments.slice(0, 2),
                    ...comments.filter(
                      comment =>
                        comment?._id &&
                        newCommentIds.includes(comment._id) &&
                        !comments
                          .slice(0, 2)
                          .some(visible => visible?._id === comment?._id),
                    ),
                  ]
              ).map(c => renderCommentThread(c))
            )}
            {comments.length > 2 ? (
              <TouchableOpacity
                onPress={() => setShowAllComments(expanded => !expanded)}
                style={styles.moreCommentsBtn}
              >
                <Text style={[styles.moreCommentsText, { color: accentColor }]}>
                  {showAllComments ? 'See less comments' : 'See more comments'}
                </Text>
              </TouchableOpacity>
            ) : null}
          </ScrollView>
        ) : null}
        <View
          style={[
            styles.commentBoxContainer,
            comments.length > 0 ? styles.commentBoxAfterComments : null,
          ]}
        >
          <View style={styles.commentInputRow}>
            <UserPP
              image={myProfile?.profilePic || default_pp_src}
              isActive={false}
              size={32}
            />
            <View
              style={[
                styles.fbCommentField,
                styles.fbComposerField,
                { backgroundColor: inputBg, borderColor },
              ]}
            >
              {commentAttachment ? (
                <View
                  style={[
                    styles.commentAttachmentPreview,
                    { backgroundColor: inputBg, borderColor },
                  ]}
                >
                  <Image
                    source={{ uri: commentAttachment.uri }}
                    style={styles.commentAttachmentThumb}
                  />
                  <View style={styles.commentAttachmentBadge}>
                    <FAIcon name="image" size={10} color="#fff" solid />
                  </View>
                  <TouchableOpacity
                    onPress={() => setCommentAttachment(null)}
                    style={styles.commentAttachmentRemove}
                    disabled={isPostingComment}
                  >
                    <Icon name="close" size={14} color="#fff" />
                  </TouchableOpacity>
                  {isUploadingCommentAttachment ? (
                    <View style={styles.commentAttachmentLoading}>
                      <ActivityIndicator size="small" color="#fff" />
                    </View>
                  ) : null}
                </View>
              ) : null}
              <MentionTextInput
                myProfileId={myProfileId}
                ref={commentInputRef}
                style={[
                  styles.fbFieldText,
                  // Stay one line until the user types; a wrapped
                  // placeholder would otherwise grow the box.
                  { height: commentText ? commentInputHeight : 38 },
                  { color: inputText },
                  isPostingComment ? { opacity: 0.6 } : null,
                ]}
                placeholder={
                  isPostingComment
                    ? 'Posting comment...'
                    : 'Write a comment…'
                }
                placeholderTextColor={subTextColor}
                value={commentText}
                onChangeText={setCommentText}
                editable={!isPostingComment}
                multiline
                numberOfLines={1}
                onContentSizeChange={event => {
                  if (!commentText) {
                    setCommentInputHeight(38);
                    return;
                  }
                  const nextHeight = Math.max(
                    38,
                    Math.min(120, event.nativeEvent.contentSize.height),
                  );
                  setCommentInputHeight(nextHeight);
                }}
                returnKeyType="send"
                onSubmitEditing={handlePostComment}
              />
              <TouchableOpacity
                style={styles.fbFieldAttachment}
                onPress={handleCommentAttachment}
                disabled={isPostingComment || isUploadingCommentAttachment}
              >
                <FAIcon
                  name="image"
                  size={15}
                  color={accentColor}
                  solid={false}
                />
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.fbFieldSend}
                onPress={handlePostComment}
                disabled={isPostingComment}
              >
                {isPostingComment ? (
                  <ActivityIndicator size="small" color={accentColor} />
                ) : (
                  <FAIcon
                    name="paper-plane"
                    size={15}
                    color={accentColor}
                    solid={false}
                  />
                )}
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </View>
      <Modal
        visible={isShareModal}
        transparent
        animationType="slide"
        onRequestClose={() => {
          if (!isSharing) setIsShareModal(false);
        }}
      >
        <KeyboardSafeView force>
          <TouchableOpacity
            style={styles.shareOverlay}
            activeOpacity={1}
            onPress={() => {
              if (!isSharing) setIsShareModal(false);
            }}
          >
            <TouchableOpacity
              style={[
                styles.shareModal,
                { backgroundColor: sheetBg, borderColor },
              ]}
              activeOpacity={1}
              onPress={event => event.stopPropagation()}
            >
              <GlassSheetFill />
              <View style={styles.shareHandleWrap}>
                <View
                  style={[styles.shareHandle, { backgroundColor: borderColor }]}
                />
              </View>
              <Text style={[styles.shareTitle, { color: textColor }]}>
                Share Post
              </Text>
              <Text style={[styles.shareSubtitle, { color: subTextColor }]}>
                Add a message before sharing this post to your feed.
              </Text>
              <VoiceTextInput
                voiceEnabled={false}
                style={[
                  styles.shareInput,
                  { backgroundColor: inputBg, color: inputText, borderColor },
                ]}
                placeholder="Say something about this post…"
                placeholderTextColor={subTextColor}
                value={shareCap}
                onChangeText={setShareCap}
                editable={!isSharing}
                multiline
                maxLength={500}
              />
              <Text style={[styles.shareCounter, { color: subTextColor }]}>
                {shareCap.length}/500
              </Text>
              <View style={styles.shareActions}>
                <TouchableOpacity
                  onPress={() => setIsShareModal(false)}
                  disabled={isSharing}
                  style={[
                    styles.shareActionButton,
                    styles.shareCancelButton,
                    { borderColor },
                  ]}
                >
                  <Text style={[styles.shareActionText, { color: textColor }]}>
                    Cancel
                  </Text>
                </TouchableOpacity>
                <TouchableOpacity
                  onPress={onClickShareNow}
                  disabled={isSharing}
                  style={[
                    styles.shareActionButton,
                    styles.sharePrimaryButton,
                    {
                      backgroundColor: themeColors.primary,
                      opacity: isSharing ? 0.6 : 1,
                    },
                  ]}
                >
                  {isSharing ? (
                    <ActivityIndicator color={themeColors.onPrimary} />
                  ) : (
                    <Text style={[styles.sharePrimaryText, { color: themeColors.onPrimary }]}>Share</Text>
                  )}
                </TouchableOpacity>
              </View>
            </TouchableOpacity>
          </TouchableOpacity>
        </KeyboardSafeView>
      </Modal>
      <EditAudienceModal
        visible={isEditAudienceModal}
        selected={selectedAudience}
        saving={isUpdatingAudience}
        onSelect={setSelectedAudience}
        onClose={closeEditAudience}
        onSave={saveAudience}
      />
    </View>
  );
};

const styles = StyleSheet.create({
  postContainer: {
    marginBottom: 12,
    borderRadius: GLASS_RADIUS.feedCard,
    padding: 0,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'visible',
  },
  header: {
    paddingTop: 12,
    paddingHorizontal: CARD_PADDING,
    paddingBottom: 10,
  },
  reasonRow: {
    marginBottom: 10,
    paddingBottom: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: 'transparent',
  },
  reasonBadge: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
  },
  reasonBadgeText: {
    fontSize: 12,
    fontWeight: '500',
  },
  authorInfo: {
    flexDirection: 'row',
    alignItems: 'flex-start',
  },
  profilePic: {
    width: 42,
    height: 42,
    borderRadius: 21,
    marginRight: 10,
  },
  // Next to the 40 pt photo: one or two lines sit centred on it, more grow down.
  headerInfo: {
    flex: 1,
    marginLeft: 10,
    minWidth: 0,
    minHeight: 40,
    justifyContent: 'center',
  },
  authorNameRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    columnGap: 5,
  },
  authorNameWrap: {
    maxWidth: '100%',
  },
  authorName: {
    fontWeight: '600',
    fontSize: 15,
    lineHeight: 20,
  },
  officialBadge: {
    width: 16,
    height: 16,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  feelingsLabel: {
    fontSize: 14,
    lineHeight: 20,
    fontWeight: '400',
  },
  feelingsValue: {
    fontSize: 14,
    fontWeight: '600',
    textTransform: 'capitalize',
  },
  metaInline: {
    fontWeight: '400',
  },
  time: {
    fontSize: 12.5,
    lineHeight: 16,
  },
  timeContainer: {
    marginTop: 2,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  audienceIcon: {
    marginTop: 1,
  },
  // As tall as the photo, so the icons are level with its middle. The buttons
  // are wider than their icons: pull them out until the cross ends on the line.
  headerRight: {
    flexDirection: 'row',
    alignItems: 'center',
    height: 40,
    marginLeft: 4,
    marginRight: -9,
  },
  headerIconBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
  },
  body: {
    paddingTop: 0,
  },
  captionBlock: {
    paddingHorizontal: CARD_PADDING,
    paddingBottom: 10,
  },
  caption: {
    fontSize: 15,
    lineHeight: 21.5,
  },
  captionMeasure: {
    position: 'absolute',
    top: 0,
    left: CARD_PADDING,
    right: CARD_PADDING,
    opacity: 0,
  },
  seeMoreButton: {
    alignSelf: 'flex-start',
    marginTop: 2,
  },
  seeMoreText: {
    fontSize: 14,
    lineHeight: 20,
    fontWeight: '600',
  },
  attachmentContainer: {
    width: '100%',
  },
  postGallery: {
    width: '100%',
    display: 'flex',
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 2,
    overflow: 'hidden',
    backgroundColor: '#111',
  },
  postGallery1: {
    height: POST_IMAGE_MAX_HEIGHT,
  },
  postGallery2: {
    height: 300,
  },
  postGallery3: {
    height: 360,
  },
  postGallery4: {
    height: 360,
  },
  postGallery5: {
    height: 360,
  },
  postGalleryItem: {
    width: '49.7%',
    height: '49.7%',
    position: 'relative',
    overflow: 'hidden',
  },
  postGalleryItemTwo: {
    height: '100%',
  },
  postGalleryItemExpanded: {
    height: 180,
  },
  postGalleryLead: {
    height: '100%',
  },
  postGalleryImage: {
    width: '100%',
    height: '100%',
  },
  postGalleryMore: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(0, 0, 0, 0.48)',
  },
  postGalleryMoreText: {
    color: '#fff',
    fontSize: 18,
    fontWeight: '700',
  },
  postGalleryMoreCount: {
    color: '#fff',
    fontSize: 15,
    fontWeight: '600',
    marginTop: 4,
  },
  postGalleryCollapse: {
    width: '100%',
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#182124',
  },
  postGalleryCollapseText: {
    color: '#fff',
    fontSize: 14,
    fontWeight: '700',
  },
  attachmentProfilePic: {
    backgroundColor: 'transparent',
    width: PROFILE_PIC_SIZE,
    height: PROFILE_PIC_SIZE,
    alignItems: 'center',
    alignSelf: 'center',
    borderRadius: PROFILE_PIC_SIZE / 2,
    overflow: 'hidden',
    marginBottom: 14,
  },
  postImage: {
    width: '100%',
    maxHeight: POST_IMAGE_MAX_HEIGHT,
  },
  imageOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
  },
  imageError: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 16,
  },
  imageRetryButton: {
    alignItems: 'center',
    justifyContent: 'center',
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: 'rgba(0, 0, 0, 0.18)',
  },
  postProfilePic: {
    width: PROFILE_PIC_SIZE,
    height: PROFILE_PIC_SIZE,
    maxWidth: '100%',
    borderRadius: PROFILE_PIC_SIZE / 2,
    borderWidth: 2,
    borderColor: 'transparent',
    marginVertical: 0,
  },
  footer: {
    paddingHorizontal: CARD_PADDING,
    paddingBottom: 12,
    overflow: 'visible',
    position: 'relative',
  },

  reactText: {
    fontWeight: 'bold',
    color: '#0790b0',
  },
  selectedReact: {
    fontWeight: 'bold',
    color: '#0790b0',
  },
  actionsRow: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    marginTop: 8,
    gap: 5,
  },
  actionBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 4,
    borderBottomWidth: 1,
    overflow: 'visible',
    gap: 8,
  },
  actionBarItem: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 9,
    paddingHorizontal: 10,
    borderRadius: 10,
  },
  actionBarItemHalf: {
    flex: 1,
  },
  reactButtonsWrap: {
    flex: 1,
    position: 'relative',
    zIndex: 20,
    overflow: 'visible',
  },
  actionBarItemFill: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 9,
    paddingHorizontal: 10,
    borderRadius: 10,
  },
  reactLikeInner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
  },
  reactIconSlot: {
    width: 18,
    height: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  reactDismiss: {
    ...StyleSheet.absoluteFill,
    zIndex: 10,
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.4)',
    justifyContent: 'flex-end',
    alignItems: 'center',
  },
  optionMenu: {
    // iOS 26 sheet: floats 8 from the sides and the bottom, all corners 34.
    backgroundColor: '#FFFFFF',
    borderRadius: GLASS_RADIUS.sheet,
    paddingTop: 7,
    paddingBottom: 14,
    paddingHorizontal: 0,
    alignSelf: 'stretch',
    marginHorizontal: 8,
    marginBottom: 8,
    maxHeight: '70%',
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
  },
  optionMenuHeader: {
    alignItems: 'center',
    paddingTop: 0,
    paddingBottom: 12,
  },
  optionMenuHandle: {
    width: 36,
    height: 5,
    borderRadius: 3,
    borderColor: '#EFF4F6',
  },
  optionMenuItem: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 60,
    paddingVertical: 10,
    paddingHorizontal: 20,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: '#EFF4F6',
    backgroundColor: 'transparent',
  },
  optionMenuItemDanger: {
    borderBottomWidth: 0,
  },
  optionMenuIcon: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 16,
  },
  optionMenuContent: {
    flex: 1,
    justifyContent: 'center',
  },
  optionMenuTitle: {
    fontSize: 16,
    fontWeight: '600',
    lineHeight: 20,
    marginBottom: 2,
  },
  optionMenuSubtitle: {
    fontSize: 13,
    fontWeight: '400',
    lineHeight: 16,
    opacity: 0.8,
  },
  shareModal: {
    width: '100%',
    maxHeight: '90%',
    paddingHorizontal: 20,
    paddingBottom: 28,
    borderTopLeftRadius: GLASS_RADIUS.sheet,
    borderTopRightRadius: GLASS_RADIUS.sheet,
    borderWidth: 1,
    borderBottomWidth: 0,
  },
  shareOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.4)',
    justifyContent: 'flex-end',
  },
  shareHandleWrap: {
    alignItems: 'center',
    paddingVertical: 12,
  },
  shareHandle: {
    width: 40,
    height: 4,
    borderRadius: 2,
  },
  shareTitle: {
    fontSize: 20,
    fontWeight: '700',
    marginBottom: 4,
    lineHeight: 26,
  },
  shareSubtitle: {
    fontSize: 14,
    lineHeight: 20,
    marginBottom: 16,
  },
  shareInput: {
    borderWidth: 1,
    borderRadius: 12,
    minHeight: 112,
    maxHeight: 160,
    paddingHorizontal: 14,
    paddingVertical: 13,
    textAlignVertical: 'top',
    fontSize: 15,
    lineHeight: 21,
  },
  shareCounter: {
    alignSelf: 'flex-end',
    fontSize: 12,
    marginTop: 6,
  },
  shareActions: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 18,
  },
  shareActionButton: {
    flex: 1,
    height: 46,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sharePrimaryButton: {},
  sharePrimaryText: {
    color: '#FFFFFF',
    fontSize: 16,
    fontWeight: '600',
  },
  shareCancelButton: {
    borderWidth: 1,
  },
  shareActionText: {
    fontSize: 16,
    fontWeight: '600',
  },
  reactionPopup: {
    flexDirection: 'row',
    backgroundColor: '#FFFFFF',
    borderRadius: 24,
    paddingHorizontal: 10,
    paddingVertical: 6,
    elevation: 8,
    zIndex: 20,
    borderWidth: 1,
    borderColor: '#EFF4F6',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.15,
    shadowRadius: 12,
  },
  reactionOverlayModal: {
    flex: 1,
    backgroundColor: 'transparent',
    justifyContent: 'flex-end',
    alignItems: 'center',
    paddingBottom: 60,
  },
  reactionPopupWrapper: {
    position: 'absolute',
    bottom: '100%',
    left: 0,
    zIndex: 40,
    marginBottom: 4,
  },
  reactionCaret: {
    width: 16,
    height: 16,
    borderLeftWidth: 1,
    borderBottomWidth: 1,
    transform: [{ rotate: '45deg' }],
    marginTop: -8,
    backgroundColor: '#FFFFFF',
    borderColor: '#EFF4F6',
  },
  reactionButton: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    marginHorizontal: 2,
  },
  countsDivider: {
    height: 1,
  },
  countsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 5,
    borderBottomWidth: 1,
    minHeight: 41,
  },
  // The text above already leaves room; a photo ends right at the row.
  countsRowAfterText: {
    paddingTop: 0,
    minHeight: 36,
  },
  countsRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
  },
  countItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  reactsCountLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flex: 1,
    minWidth: 0,
  },
  countText: {
    fontSize: 13,
    fontWeight: '500',
  },
  reactionIconsStack: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  reactionSmallIcon: {
    fontSize: 16,
  },
  commentBoxContainer: {
    paddingTop: 12,
  },
  // Every comment already has 12 under it.
  commentBoxAfterComments: {
    paddingTop: 4,
  },
  // Same photo and gap as a comment, so the field starts where bubbles do.
  commentInputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  commentInput: {
    flex: 1,
    borderRadius: 22,
    paddingHorizontal: 14,
    paddingVertical: 8,
    minHeight: 40,
    fontSize: 14.5,
    borderWidth: 1,
  },
  commentPostBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
  },
  commentPostBtnText: {
    color: '#fff',
    fontWeight: 'bold',
    fontSize: 15,
  },
  btnContentRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
  },
  commentItem: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    marginBottom: 10,
  },
  commentProfilePic: {
    width: 36,
    height: 36,
    borderRadius: 18,
    marginRight: 10,
    borderWidth: 1,
  },
  commentBody: {
    flex: 1,
    backgroundColor: '#F7FAFB',
    borderRadius: 12,
    padding: 12,
    borderWidth: 1,
    borderColor: '#EFF4F6',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.05,
    shadowRadius: 2,
    elevation: 1,
  },
  commentAuthor: {
    fontWeight: '600',
    fontSize: 14,
    marginBottom: 6,
  },
  commentText: {
    fontSize: 14,
    lineHeight: 20,
    marginBottom: 8,
  },
  commentTime: {
    fontSize: 12,
    fontWeight: '500',
  },
  noCommentsText: {
    color: '#888',
    fontSize: 14,
    textAlign: 'center',
    marginVertical: 8,
  },
  actionLabel: {
    fontSize: SHOW_ACTION_LABELS ? 14.4 : 13.1,
    fontWeight: '600',
    marginLeft: 5,
  },
  actionEmoji: {
    fontSize: 18,
    marginRight: 6,
  },
  actionButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 10,
    minHeight: 36,
  },
  reactionIcon: {
    width: 28,
    height: 28,
    marginHorizontal: 0,
    resizeMode: 'contain',
  },
  likeEmoji: {
    fontSize: 22,
    marginRight: 4,
  },
  commentAttachment: {
    width: 120,
    height: 120,
    borderRadius: 8,
    marginTop: 6,
    backgroundColor: '#eee',
  },
  commentAttachmentPreview: {
    position: 'absolute',
    left: 10,
    bottom: 44,
    width: 76,
    height: 76,
    padding: 4,
    borderRadius: 12,
    borderWidth: 1,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.25,
    shadowRadius: 4,
    elevation: 4,
    zIndex: 2,
  },
  commentAttachmentThumb: {
    width: '100%',
    height: '100%',
    borderRadius: 8,
  },
  commentAttachmentBadge: {
    position: 'absolute',
    left: 8,
    bottom: 8,
    width: 20,
    height: 20,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#057a97',
  },
  commentAttachmentRemove: {
    position: 'absolute',
    top: -8,
    right: -8,
    width: 24,
    height: 24,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#ef4444',
    borderWidth: 2,
    borderColor: '#fff',
  },
  commentAttachmentLoading: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(0,0,0,0.45)',
  },
  // Delete confirmation modal styles
  // Liquid Glass alert: radius 32, capsule buttons (DESIGN.md §4 Alert).
  deleteConfirmModal: {
    backgroundColor: '#FFFFFF',
    borderRadius: GLASS_RADIUS.alert,
    width: '85%',
    maxWidth: 380,
    paddingBottom: 22,
    borderWidth: StyleSheet.hairlineWidth,
  },
  deleteConfirmHeader: {
    alignItems: 'center',
    paddingTop: 26,
    paddingHorizontal: 22,
    paddingBottom: 20,
  },
  deleteConfirmIcon: {
    width: 64,
    height: 64,
    borderRadius: 32,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 20,
  },
  deleteConfirmTitle: {
    fontSize: 17,
    fontWeight: '700',
    marginBottom: 12,
    textAlign: 'center',
  },
  deleteConfirmMessage: {
    fontSize: 15,
    textAlign: 'center',
    lineHeight: 22,
    opacity: 0.8,
  },
  deleteConfirmButtons: {
    flexDirection: 'row',
    paddingHorizontal: 22,
    gap: 10,
  },
  deleteConfirmBtn: {
    flex: 1,
    minHeight: 52,
    paddingHorizontal: 16,
    borderRadius: 999,
    alignItems: 'center',
    justifyContent: 'center',
    flexDirection: 'row',
  },
  cancelBtn: {
    backgroundColor: 'transparent',
  },
  deleteBtn: {
    backgroundColor: '#FF3B30',
  },
  deleteConfirmBtnText: {
    fontSize: 16,
    fontWeight: '600',
  },
  // Comment reply styles
  commentActions: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 12,
    paddingHorizontal: 4,
  },
  commentMeta: {
    flex: 1,
  },
  commentActionButtons: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  replyButton: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 16,
    borderWidth: 1,
  },
  replyButtonText: {
    fontSize: 12,
    fontWeight: '600',
  },
  deleteButton: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 16,
    borderWidth: 1,
  },
  deleteButtonText: {
    fontSize: 12,
    fontWeight: '600',
  },
  repliesContainer: {
    marginLeft: 48,
    marginTop: 12,
    paddingLeft: 12,
    borderLeftWidth: 2,
    borderLeftColor: 'rgba(6, 172, 206, 0.2)',
  },
  replyItem: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    marginBottom: 12,
    paddingLeft: 12,
  },
  replyProfilePic: {
    width: 28,
    height: 28,
    borderRadius: 14,
    marginRight: 10,
    borderWidth: 1,
  },
  replyBody: {
    flex: 1,
    borderRadius: 12,
    padding: 10,
    borderWidth: 1,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.05,
    shadowRadius: 2,
    elevation: 1,
  },
  replyAuthor: {
    fontWeight: '600',
    fontSize: 13,
    marginBottom: 4,
  },
  replyText: {
    fontSize: 13,
    lineHeight: 18,
    marginBottom: 6,
  },
  replyTime: {
    fontSize: 11,
    fontWeight: '500',
  },
  replyActions: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  // Reply input styles
  replyInputContainer: {
    borderTopWidth: 1,
    padding: 16,
    marginTop: 8,
  },
  replyInputHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
    paddingHorizontal: 4,
  },
  replyingToText: {
    fontSize: 13,
    fontWeight: '500',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 12,
    borderWidth: 1,
  },
  cancelReplyBtn: {
    padding: 6,
    borderRadius: 16,
    borderWidth: 1,
  },
  replyInputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  replyInput: {
    flex: 1,
    borderRadius: 20,
    paddingHorizontal: 16,
    paddingVertical: 10,
    fontSize: 14,
    borderWidth: 1,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.05,
    shadowRadius: 2,
    elevation: 1,
  },
  replyPostBtn: {
    borderRadius: 20,
    paddingVertical: 10,
    paddingHorizontal: 20,
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.3,
    shadowRadius: 4,
    elevation: 3,
  },
  replyPostBtnText: {
    color: '#ffffff',
    fontWeight: '600',
    fontSize: 14,
  },
  inlineStatusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 4,
    paddingVertical: 6,
  },
  inlineStatusText: {
    fontSize: 12,
  },
  viewPostButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 8,
    paddingHorizontal: 16,
    borderRadius: 20,
    borderWidth: 1,
    marginVertical: 8,
    gap: 8,
  },
  viewPostButtonText: {
    fontSize: 14,
    fontWeight: '600',
  },
  commentsList: {
    paddingTop: 12,
    maxHeight: SCREEN_HEIGHT,
  },
  moreCommentsBtn: {
    marginLeft: 40,
    alignSelf: 'flex-start',
    marginTop: 2,
    marginBottom: 4,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: 'rgba(18, 200, 234, 0.35)',
    backgroundColor: 'rgba(18, 200, 234, 0.10)',
  },
  moreCommentsText: {
    fontSize: 12,
    lineHeight: 16,
    fontWeight: '700',
    letterSpacing: 0.1,
  },
  fbCommentRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    marginBottom: 12,
  },
  fbReplyRow: {
    marginBottom: 8,
  },
  fbCommentInfo: {
    flex: 1,
    minWidth: 0,
  },
  fbCommentBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    maxWidth: '100%',
  },
  fbNameComment: {
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderRadius: 18,
    maxWidth: '90%',
  },
  fbAuthorName: {
    fontWeight: '600',
    fontSize: 13,
    marginBottom: 2,
    lineHeight: 17,
  },
  fbCommentText: {
    fontSize: 15,
    lineHeight: 20,
  },
  fbOptionsWrap: {
    marginLeft: 4,
    position: 'relative',
    alignSelf: 'center',
  },
  fbOptionsBtn: {
    width: 24,
    height: 24,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  fbOptionsMenu: {
    position: 'absolute',
    top: 24,
    right: 0,
    zIndex: 8,
    minWidth: 150,
    borderRadius: 8,
    borderWidth: 1,
    paddingVertical: 6,
    paddingHorizontal: 10,
    elevation: 6,
    shadowColor: '#000',
    shadowOpacity: 0.15,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 4 },
  },
  fbOptionsDanger: {
    fontSize: 13,
    fontWeight: '600',
    paddingVertical: 6,
  },
  fbOptionsText: {
    fontSize: 13,
    fontWeight: '600',
    paddingVertical: 6,
  },
  commentEditContainer: {
    marginTop: 6,
  },
  commentEditInput: {
    minHeight: 42,
    maxHeight: 100,
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 8,
    fontSize: 14,
  },
  commentEditActions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    alignItems: 'center',
    gap: 16,
    paddingTop: 8,
  },
  fbCommentReact: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'nowrap',
    gap: 10,
    marginTop: 4,
    paddingHorizontal: 2,
  },
  commentReactionPicker: {
    position: 'absolute',
    left: 0,
    bottom: 24,
    zIndex: 20,
  },
  fbReactLink: {
    fontSize: 12,
    fontWeight: '600',
  },
  fbCommentTime: {
    fontSize: 11,
    fontWeight: '400',
  },
  fbReplyCount: {
    fontSize: 12,
    fontWeight: '600',
  },
  fbRepliesThread: {
    marginTop: 8,
    paddingLeft: 10,
    borderLeftWidth: 2,
    gap: 8,
  },
  fbNewReply: {
    marginTop: 8,
  },
  fbReplyingToRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 6,
    paddingHorizontal: 2,
  },
  fbReplyingToLabel: {
    fontSize: 12,
    flex: 1,
    marginRight: 8,
  },
  fbCommentField: {
    position: 'relative',
    flexDirection: 'row',
    alignItems: 'flex-end',
    minHeight: 40,
    borderRadius: 22,
    borderWidth: 1,
    paddingLeft: 14,
    paddingRight: 6,
  },
  fbComposerField: {
    flex: 1,
  },
  fbFieldText: {
    flex: 1,
    fontSize: 14.5,
    minHeight: 38,
    paddingTop: Platform.OS === 'ios' ? 10 : 8,
    paddingBottom: 8,
    textAlignVertical: 'top',
  },
  // As tall as one line of the field (40 less its borders), level with the mic.
  fbFieldAttachment: {
    width: 30,
    height: 38,
    alignItems: 'center',
    justifyContent: 'center',
  },
  fbFieldSend: {
    width: 34,
    height: 38,
    alignItems: 'center',
    justifyContent: 'center',
  },
});

export default memo(Post);
