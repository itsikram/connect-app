import React, { useState, useContext, useCallback, useEffect, useRef } from 'react';
import { View, Text, TextInput, TouchableOpacity, Pressable, Image, StyleSheet, ActivityIndicator, FlatList, ScrollView } from 'react-native';
import Modal from './SystemBarsModal';
import { AuthContext } from '../contexts/AuthContext';
import { useTheme } from '../contexts/ThemeContext';
import Icon from 'react-native-vector-icons/MaterialIcons';
import * as ImagePicker from 'expo-image-picker';
import api from '../lib/api';
import { ModernButton } from './modern';
import { useModernToast } from '../contexts/ModernToastContext';
import ProfileImage from './ProfileImage';
import { useFeedTokens } from '../theme/feedTokens';
import KeyboardSafeView from './KeyboardSafeView';
import VoiceTextInput from './VoiceTextInput';
import MentionTextInput from './MentionTextInput';
import { generatePostCaption, helpMeWritePost } from '../services/aiAgentService';
import { WRITE_MODES } from '../services/postWriter';
import { CAPTION_FAILED, captionPhotos } from '../services/photoCaption';
import { useSettings } from '../contexts/SettingsContext';
import {
  compatibleImagePickerOptions,
  normalizeImageAsset,
} from '../utils/imageUpload';
import { GLASS_RADIUS, glassHairline } from '../theme/glass';
import { FEELINGS } from '../constants/feelings';
import { UPLOAD_TIMEOUT_MS } from '../lib/chatUpload';

// Making a Watch thumbnail reads the video on the server first.
const PUBLISH_TIMEOUT_MS = 90000;
// Same limit as the server's video upload (100 MB).
const MAX_VIDEO_BYTES = 100 * 1024 * 1024;

type CreatePostProps = {
  onPostCreated?: (post: any) => void;
  seedCaption?: string;
  seedNonce?: number;
  /**
   * Opens right away, without the card on the feed, holding what another app
   * shared to Connect (ShareTargetSheet.tsx).
   */
  shared?: SharedPost;
  /** The shared composer was closed; `posted` when something was published. */
  onClosed?: (posted: boolean) => void;
};
export type SharedPost = {
  text: string;
  /** Photos, or one video. */
  files: Array<{ uri: string; name: string; mimeType: string }>;
  asWatch?: boolean;
};
type PostData = {
  caption: string;
  urls: string | null;
  gallery: string[];
  type: 'image' | 'video' | null;
  uploadAsWatch: boolean;
  mediaMimeType?: string;
  mediaFileName?: string;
  imageAssets?: Array<{
    uri: string;
    fileName?: string;
    mimeType?: string;
  }>;
  location: string;
  feelings: string;
  audience: number;
};

type TagProfile = {
  _id: string;
  fullName?: string;
  displayName?: string;
  username?: string;
  profilePic?: string;
};

const EMPTY_POST: PostData = {
  caption: '',
  urls: null,
  gallery: [],
  type: null,
  uploadAsWatch: false,
  mediaMimeType: undefined,
  mediaFileName: undefined,
  imageAssets: undefined,
  location: '',
  feelings: '',
  audience: 3, // Default: Only Me
};

const sharedPostData = ({ text, files, asWatch }: SharedPost): PostData => {
  const first = files[0];
  if (!first) return { ...EMPTY_POST, caption: text };
  const isVideo = first.mimeType.startsWith('video/');
  return {
    ...EMPTY_POST,
    caption: text,
    urls: first.uri,
    type: isVideo ? 'video' : 'image',
    uploadAsWatch: isVideo && Boolean(asWatch),
    mediaMimeType: first.mimeType,
    mediaFileName: first.name,
    imageAssets: isVideo
      ? undefined
      : files.map(file => ({ uri: file.uri, fileName: file.name, mimeType: file.mimeType })),
  };
};

const CreatePost = ({ onPostCreated, seedCaption, seedNonce, shared, onClosed }: CreatePostProps) => {
  const { user } = useContext(AuthContext);
  const { colors: themeColors, isDarkMode } = useTheme();
  const { settings } = useSettings();
  const { showToast } = useModernToast();
  
  const [isModalVisible, setModalVisible] = useState(Boolean(shared));
  const [isUploading, setIsUploading] = useState(false);
  const [isWritingCaption, setIsWritingCaption] = useState(false);
  // "Help me write": rewrite the draft in a chosen style, with one-step undo.
  const [showWriteModes, setShowWriteModes] = useState(false);
  const [writingMode, setWritingMode] = useState<string | null>(null);
  const [captionBeforeRewrite, setCaptionBeforeRewrite] = useState<string | null>(null);
  const writeAbortRef = useRef<AbortController | null>(null);
  const captionAbortRef = useRef<AbortController | null>(null);
  // Shown under the caption: a toast would be hidden behind the composer.
  const [writeError, setWriteError] = useState('');
  const latestCaptionRef = useRef('');
  const isRewriting = writingMode !== null;
  // uploadProgress is a number between 0 and 1 while uploading, null otherwise
  const [uploadProgress, setUploadProgress] = useState<number | null>(null);
  const [isFeelingsPickerVisible, setIsFeelingsPickerVisible] = useState(false);
  const [isAudiencePickerVisible, setIsAudiencePickerVisible] = useState(false);
  const [isTagPickerVisible, setIsTagPickerVisible] = useState(false);
  const [tagProfiles, setTagProfiles] = useState<TagProfile[]>([]);
  const [isLoadingTagProfiles, setIsLoadingTagProfiles] = useState(false);
  const [postData, setPostData] = useState<PostData>(() => (shared ? sharedPostData(shared) : EMPTY_POST));
  // Shown in the composer itself: a toast would be hidden behind it.
  const [submitError, setSubmitError] = useState('');
  // Uploads already done, so that trying again does not send them twice.
  const uploadedRef = useRef(new Map<string, string>());
  const uploadAbortRef = useRef<AbortController | null>(null);

  const defaultFeelings = FEELINGS;

  const audienceOptions: { label: string; value: number; icon: string }[] = [
    { label: 'Public', value: 1, icon: 'public' },
    { label: 'Connects', value: 2, icon: 'people' },
    { label: 'Only Me', value: 3, icon: 'lock' },
  ];

  const openModal = (prefill?: string) => {
    if (typeof prefill === 'string') {
      setPostData((prev) => ({ ...prev, caption: prefill }));
    }
    setModalVisible(true);
  };
  const closeModal = (posted = false) => {
    if (isUploading) {
      // Shared files can be big: closing stops the upload and keeps the draft.
      if (shared) uploadAbortRef.current?.abort();
      return;
    }
    setModalVisible(false);
    setPostData(EMPTY_POST);
    setSubmitError('');
    uploadedRef.current.clear();
    onClosed?.(posted);
  };

  const handleCaptionChange = (text: string) => {
    setCaptionBeforeRewrite(null);
    setWriteError('');
    setPostData((prev) => ({ ...prev, caption: text }));
  };
  latestCaptionRef.current = postData.caption;

  const resetHelpMeWrite = useCallback(() => {
    writeAbortRef.current?.abort();
    writeAbortRef.current = null;
    captionAbortRef.current?.abort();
    captionAbortRef.current = null;
    setIsWritingCaption(false);
    setShowWriteModes(false);
    setWritingMode(null);
    setCaptionBeforeRewrite(null);
    setWriteError('');
  }, []);

  // A caption still being written would describe the photos from before.
  const photosChanged = () => {
    const writing = captionAbortRef.current;
    captionAbortRef.current = null;
    writing?.abort();
    setIsWritingCaption(false);
    setWriteError(writing ? 'Your photos changed. Ask AI for a caption again.' : '');
  };

  // Every way the composer closes (cancel or a successful post) starts the
  // next draft clean and cancels a rewrite still in flight.
  useEffect(() => {
    if (!isModalVisible) resetHelpMeWrite();
  }, [isModalVisible, resetHelpMeWrite]);
  useEffect(() => () => {
    writeAbortRef.current?.abort();
    captionAbortRef.current?.abort();
  }, []);

  const handleHelpMeWrite = useCallback(async (modeId: string) => {
    if (isRewriting || isWritingCaption) return;
    const draft = postData.caption;
    if (!draft.trim()) {
      setWriteError('Write a few words first, then pick a style.');
      return;
    }
    const controller = new AbortController();
    writeAbortRef.current = controller;
    setWritingMode(modeId);
    setWriteError('');
    try {
      const rewritten = await helpMeWritePost(
        draft,
        modeId,
        settings.language === 'bn' ? 'bn' : 'eng',
        controller.signal,
      );
      if (controller.signal.aborted) return;
      // Never overwrite words typed (or dictated) while AI was working.
      if (latestCaptionRef.current !== draft) {
        setWriteError('Your draft changed while AI was writing. Try again.');
        return;
      }
      if (rewritten !== draft) {
        setCaptionBeforeRewrite(draft);
        setPostData((prev) => ({ ...prev, caption: rewritten }));
      }
      setShowWriteModes(false);
    } catch (error: any) {
      if (controller.signal.aborted) return;
      console.warn('Help me write failed:', error);
      setWriteError(error?.message || 'AI could not rewrite your post right now.');
    } finally {
      if (writeAbortRef.current === controller) {
        writeAbortRef.current = null;
        setWritingMode(null);
      }
    }
  }, [isRewriting, isWritingCaption, postData.caption, settings.language]);

  const undoHelpMeWrite = () => {
    if (captionBeforeRewrite === null) return;
    const previous = captionBeforeRewrite;
    setPostData((prev) => ({ ...prev, caption: previous }));
    setCaptionBeforeRewrite(null);
  };
  const handleLocationChange = (text: string) => setPostData((prev) => ({ ...prev, location: text }));
  const handleFeelingsChange = (value: string) => setPostData((prev) => ({ ...prev, feelings: value }));
  const handleAudienceChange = (value: number) => setPostData((prev) => ({ ...prev, audience: value }));

  const removeSelectedImage = (index: number) => {
    photosChanged();
    setPostData((prev) => {
      const remaining = (prev.imageAssets || []).filter((_, assetIndex) => assetIndex !== index);
      return {
        ...prev,
        urls: remaining[0]?.uri || null,
        imageAssets: remaining,
        gallery: [],
        type: remaining.length ? 'image' : null,
      };
    });
  };

  const photos = postData.type === 'image'
    ? postData.imageAssets?.length
      ? postData.imageAssets
      : postData.urls
        ? [{ uri: postData.urls, fileName: postData.mediaFileName, mimeType: postData.mediaMimeType }]
        : []
    : [];

  const handleWriteCaption = async () => {
    if (isWritingCaption || isUploading || isRewriting) return;
    const draft = postData.caption;
    const language = settings.language === 'bn' ? 'bn' : 'eng';
    const controller = new AbortController();
    captionAbortRef.current = controller;
    setIsWritingCaption(true);
    setWriteError('');
    try {
      const caption = photos.length
        ? await captionPhotos({
            photos,
            draft,
            language,
            feeling: postData.feelings,
            location: postData.location,
            signal: controller.signal,
          })
        : await generatePostCaption(
            draft.trim()
              ? `Improve this current caption while preserving its meaning, tone, and key details. Current caption draft: "${draft.trim()}"`
              : postData.type === 'video'
                ? 'Write a short caption for a video I just uploaded.'
                : 'Write a short natural caption for Connect.',
            controller.signal,
            undefined,
            language,
          ).catch((error) => {
            console.warn('Caption generation failed:', error);
            throw new Error(CAPTION_FAILED);
          });
      if (controller.signal.aborted) return;
      // Never overwrite words typed (or dictated) while AI was working.
      if (latestCaptionRef.current !== draft) {
        setWriteError('Your draft changed while AI was writing. Try again.');
        return;
      }
      setCaptionBeforeRewrite(draft.trim() && caption !== draft ? draft : null);
      setPostData((prev) => ({ ...prev, caption }));
    } catch (error: any) {
      if (!controller.signal.aborted) setWriteError(error?.message || CAPTION_FAILED);
    } finally {
      if (captionAbortRef.current === controller) {
        captionAbortRef.current = null;
        setIsWritingCaption(false);
      }
    }
  };
  const openFeelingsPicker = () => setIsFeelingsPickerVisible(true);
  const closeFeelingsPicker = () => setIsFeelingsPickerVisible(false);
  const openAudiencePicker = () => setIsAudiencePickerVisible(true);
  const closeAudiencePicker = () => setIsAudiencePickerVisible(false);
  const openTagPicker = async () => {
    setIsTagPickerVisible(true);
    if (tagProfiles.length || isLoadingTagProfiles) return;

    const profileId = user?.profile?._id || user?._id;
    if (!profileId) return;

    setIsLoadingTagProfiles(true);
    try {
      const response = await api.get('/connects/getConnects', { params: { profile: profileId } });
      setTagProfiles(
        Array.isArray(response.data)
          ? response.data.filter((profile): profile is TagProfile => Boolean(profile?._id))
          : [],
      );
    } catch (error) {
      console.error('Unable to load profiles for post tags:', error);
      showToast({
        type: 'error',
        title: 'Profiles unavailable',
        message: 'We could not load your connected profiles right now.',
      });
    } finally {
      setIsLoadingTagProfiles(false);
    }
  };
  const closeTagPicker = () => setIsTagPickerVisible(false);
  const selectTagProfile = (profile: TagProfile) => {
    const displayName = profile.fullName || profile.displayName || profile.username || 'User';
    const mention = `@[${displayName}](${profile._id})`;
    setPostData((prev) => ({
      ...prev,
      caption: `${prev.caption}${prev.caption ? ' ' : ''}${mention} `,
    }));
    closeTagPicker();
  };
  const selectFeeling = (value: string) => {
    handleFeelingsChange(value);
    closeFeelingsPicker();
  };
  const selectAudience = (value: number) => {
    handleAudienceChange(value);
    closeAudiencePicker();
  };

  useEffect(() => {
    if (!seedNonce) return;
    openModal(seedCaption || '');
  }, [seedNonce]);

  const pickMedia = async (mediaType: 'image' | 'video') => {
    // Prevent starting another pick while uploading
    if (isUploading) {
      showToast({ type: 'info', title: 'Please wait', message: 'Upload in progress' });
      return;
    }

    // If a video is already selected, don't allow adding images
    if (mediaType === 'image' && postData.type === 'video') {
      showToast({ type: 'error', title: 'Cannot add image', message: 'Video already selected. A video post is treated as a watch item.' });
      return;
    }

    try {
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: mediaType === 'image' 
          ? ImagePicker.MediaTypeOptions.Images 
          : ImagePicker.MediaTypeOptions.Videos,
        ...(mediaType === 'image' ? compatibleImagePickerOptions : {}),
        quality: 0.7,
        allowsEditing: mediaType === 'video',
        allowsMultipleSelection: mediaType === 'image',
      });
      
      if (!result.canceled && result.assets && result.assets[0]) {
        const assets = result.assets;
        const asset = mediaType === 'image' ? normalizeImageAsset(assets[0]) : assets[0];
        // The server takes videos up to 100 MB. Say so now, not after a long upload.
        if (mediaType === 'video' && typeof assets[0].fileSize === 'number' && assets[0].fileSize > MAX_VIDEO_BYTES) {
          const tooBig = 'This video is too big. Please choose one under 100 MB.';
          setSubmitError(tooBig);
          showToast({ type: 'error', title: 'Video too big', message: tooBig });
          return;
        }
        if (asset.uri) {
          setSubmitError('');
          photosChanged();
          setPostData((prev) => ({
            ...prev,
            urls: mediaType === 'image' && prev.type === 'image'
              ? (prev.imageAssets?.[0]?.uri || prev.urls || asset.uri)
              : asset.uri,
            gallery: [],
            type: mediaType,
            uploadAsWatch: mediaType === 'video' ? prev.uploadAsWatch : false,
            mediaMimeType: asset.mimeType || (mediaType === 'image' ? 'image/jpeg' : 'video/mp4'),
            mediaFileName: asset.fileName || `upload.${mediaType === 'image' ? 'jpg' : 'mp4'}`,
            imageAssets: mediaType === 'image'
              ? [
                  ...(prev.type === 'image' ? prev.imageAssets || [] : []),
                  ...assets.map((selectedAsset) => ({
                  ...normalizeImageAsset(selectedAsset),
                  uri: selectedAsset.uri,
                  })),
                ]
              : undefined,
          }));
        }
      }
    } catch (error) {
      console.log('ImagePicker Error: ', error);
      showToast({
        type: 'error',
        title: 'Failed to Select Media',
        message: error.message || 'Please try selecting a different file.',
      });
    }
  };

  const handlePostSubmit = useCallback(async () => {
    if (!postData.caption.trim() && !postData.urls && !postData.feelings && !postData.location.trim()) {
      setSubmitError('Write something or add a photo or video first.');
      return;
    }
    setIsUploading(true);
    setSubmitError('');
    const controller = new AbortController();
    uploadAbortRef.current = controller;
    try {
      let uploadedUrl = postData.urls;
      let uploadedImageUrls: string[] = [];
      const imageAssets = postData.type === 'image' && postData.imageAssets?.length
        ? postData.imageAssets
        : postData.urls && postData.type === 'image'
          ? [{ uri: postData.urls, fileName: postData.mediaFileName, mimeType: postData.mediaMimeType }]
          : [];
      if (postData.type === 'image' && imageAssets.length) {
        for (const imageAsset of imageAssets) {
          if (!imageAsset.uri || /^https?:\/\//i.test(imageAsset.uri)) {
            uploadedImageUrls.push(imageAsset.uri);
            continue;
          }
          const done = uploadedRef.current.get(imageAsset.uri);
          if (done) {
            uploadedImageUrls.push(done);
            continue;
          }
          const formData = new FormData();
          const normalizedAsset = normalizeImageAsset(imageAsset);
          const fileData = {
            uri: normalizedAsset.uri,
            name: normalizedAsset.fileName,
            type: normalizedAsset.mimeType,
          } as any;
          formData.append('image', fileData);
          const uploadRes = await api.post('/upload/', formData, {
            timeout: UPLOAD_TIMEOUT_MS,
            signal: controller.signal,
            onUploadProgress: (progressEvent: any) => {
              if (progressEvent?.total) setUploadProgress(progressEvent.loaded / progressEvent.total);
            },
          });
          const imageUrl = uploadRes.data.secure_url || uploadRes.data.url;
          if (uploadRes.status !== 200 || !imageUrl) throw new Error('Image upload successful but no URL returned');
          uploadedRef.current.set(imageAsset.uri, imageUrl);
          uploadedImageUrls.push(imageUrl);
        }
        uploadedUrl = uploadedImageUrls[0] || '';
      } else if (postData.urls && uploadedRef.current.has(postData.urls)) {
        uploadedUrl = uploadedRef.current.get(postData.urls) as string;
      } else if (postData.urls && typeof postData.urls === 'string' && !/^https?:\/\//i.test(postData.urls)) {
        // Validate file URI
        if (!postData.urls || postData.urls.trim() === '') {
          throw new Error('Invalid file URI');
        }
        // Upload file
        const formData = new FormData();
        const fileData = {
          uri: postData.urls,
          name: postData.type === 'image'
            ? normalizeImageAsset({
                uri: postData.urls,
                fileName: postData.mediaFileName,
                mimeType: postData.mediaMimeType,
              }).fileName
            : postData.mediaFileName || 'upload.mp4',
          type: postData.type === 'image'
            ? normalizeImageAsset({
                uri: postData.urls,
                fileName: postData.mediaFileName,
                mimeType: postData.mediaMimeType,
              }).mimeType
            : postData.mediaMimeType || 'video/mp4',
        } as any;
        
        // Validate file type
        if (!postData.type || (postData.type !== 'image' && postData.type !== 'video')) {
          throw new Error('Invalid file type');
        }
        
        // Validate MIME type while allowing formats returned by the device picker.
        const expectedMimePrefix = postData.type === 'image' ? 'image/' : 'video/';
        if (!fileData.type.startsWith(expectedMimePrefix)) {
          throw new Error(`Invalid MIME type: expected ${expectedMimePrefix}*, got ${fileData.type}`);
        }
        
        let uploadEndpoint = '/upload/';
        let fieldName = 'image';
        
        if (postData.type === 'video') {
          uploadEndpoint = '/upload/video';
          fieldName = 'attachment';
        } else if (postData.type === 'image') {
          uploadEndpoint = '/upload/';
          fieldName = 'image';
        }
        
        formData.append(fieldName, fileData);
        
        console.log('Uploading to:', uploadEndpoint);
        console.log('Field name:', fieldName);
        console.log('File data:', fileData);
        
        setUploadProgress(0);
        const uploadRes = await api.post(uploadEndpoint, formData, {
          timeout: UPLOAD_TIMEOUT_MS,
          signal: controller.signal,
          onUploadProgress: (progressEvent: any) => {
            try {
              if (progressEvent && progressEvent.total) {
                setUploadProgress(progressEvent.loaded / progressEvent.total);
              }
            } catch (err) {
              // ignore progress errors
            }
          },
        });
        if (uploadRes.status === 200) {
          uploadedUrl = uploadRes.data.secure_url || uploadRes.data.url;
          if (!uploadedUrl) {
            throw new Error('Upload successful but no URL returned');
          }
          uploadedRef.current.set(postData.urls, uploadedUrl);
          console.log('Upload successful:', uploadRes.data);
        } else {
          console.log('Upload failed with status:', uploadRes.status);
          throw new Error(`Upload failed with status: ${uploadRes.status}`);
        }
      }
      if (controller.signal.aborted) return;
      // From here on it is being published: closing no longer stops it.
      uploadAbortRef.current = null;
      const isWatchPost = postData.type === 'video' && postData.uploadAsWatch;
      let res;

      if (isWatchPost) {
        res = await api.post('/watch/create', {
          caption: postData.caption,
          videoUrl: uploadedUrl || '',
          feeling: postData.feelings,
          audience: postData.audience,
        }, { timeout: PUBLISH_TIMEOUT_MS });
      } else {
        const postFormData = new FormData();
        postFormData.append('caption', postData.caption);
        postFormData.append('photos', uploadedUrl || '');
        postFormData.append('gallery', JSON.stringify(postData.type === 'image' ? uploadedImageUrls.slice(1) : []));
        postFormData.append('type', postData.type || 'post');
        postFormData.append('feelings', postData.feelings);
        postFormData.append('location', postData.location);
        postFormData.append('audience', String(postData.audience || 3));
        res = await api.post('/post/create', postFormData, { timeout: PUBLISH_TIMEOUT_MS });
      }

      if (res.status === 200) {
        if (!isWatchPost && onPostCreated) onPostCreated(res.data.post);
        closeModal(true);
        showToast({
          type: 'success',
          title: isWatchPost ? 'Added to Watch!' : 'Post Created!',
          message: isWatchPost
            ? 'Your video is on Watch now.'
            : 'Your post has been shared successfully.',
        });
      }
    } catch (e: any) {
      if (controller.signal.aborted) return;
      console.log('Error creating post:', e);
      const providerBlocked = e?.response?.data?.code === 'MEDIA_PROVIDER_BLOCKED';
      const message = providerBlocked
        ? 'Media uploads are temporarily unavailable. Please try again after the storage provider review is resolved.'
        : e?.response?.status === 413
          ? 'This file is too big to upload.'
          : e?.response?.data?.message ||
            e?.response?.data?.error ||
            (!e?.response && e?.message === 'Network Error'
              ? 'No internet connection. Nothing is lost: try again when you are online.'
              : 'Something went wrong. Please try again.');
      setSubmitError(message);
      showToast({ type: 'error', title: 'Failed to Create Post', message });
    } finally {
      // clear progress UI
      uploadAbortRef.current = null;
      setUploadProgress(null);
      setIsUploading(false);
    }
  }, [postData, onPostCreated]);

  const profileName = user ? `${user.firstName || ''} ${user.surname || ''}` : '';
  const textInputPlaceholder = user?.firstName ? `What's on your mind, ${user.firstName}?` : "What's on your mind?";

  // Theme colors
  const feed = useFeedTokens();
  const cardBg = themeColors.surface.primary;
  const modalBg = themeColors.surface.primary;
  const textColor = themeColors.text.primary;
  const inputBg = themeColors.surface.secondary;
  const inputText = themeColors.text.primary;
  const borderColor = glassHairline(themeColors);

  const composer = (
    <Modal
      visible={isModalVisible}
      animationType="slide"
      transparent={true}
      onRequestClose={() => closeModal()}
    >
      <KeyboardSafeView force>
      <View style={styles.modalOverlay}>
        <Pressable style={[StyleSheet.absoluteFill, styles.pickerBackdrop]} onPress={() => closeModal()} />
        <View style={[styles.modalContent, { backgroundColor: modalBg }]}>
          <ScrollView keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag">
          <View style={[styles.modalHeader, { borderBottomColor: borderColor }]}>
            <Text style={[styles.modalTitle, { color: textColor }]} numberOfLines={1}>{shared && postData.uploadAsWatch ? 'Add to Watch' : 'Create a Post'}</Text>
            <TouchableOpacity
              onPress={() => closeModal()}
              style={[styles.closeButton, { backgroundColor: feed.chipBg, borderColor: feed.postBorder }]}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel={shared && isUploading ? 'Cancel upload' : 'Close'}
            >
              <Icon name="close" size={22} color={textColor} />
            </TouchableOpacity>
          </View>
          <View style={styles.modalBody}>
            <View style={styles.cpmHeader}>
              {user?.profile?.profilePic ? (
                <ProfileImage uri={user.profile.profilePic} pixelSize={80} style={styles.profilePic} />
              ) : (
                <Image source={require('../assets/images/logo.png')} style={styles.profilePic} />
              )}
              <Text style={[styles.profileName, { color: textColor }]}>{profileName}</Text>
            </View>
            <View style={styles.feelingsLocationRow}>
              <View style={styles.feelingsContainer}>
                <Text style={[styles.label, { color: textColor }]}>Feelings:</Text>
                <TouchableOpacity
                  onPress={openFeelingsPicker}
                  style={[styles.input, { backgroundColor: inputBg, borderColor, flexDirection: 'row', alignItems: 'center' }]}
                >
                  <Icon name="mood" size={18} color={themeColors.primary} />
                  <Text style={{ marginLeft: 8, color: inputText }}>
                    {postData.feelings
                      ? defaultFeelings.find(f => f.value === postData.feelings)?.label || postData.feelings
                      : 'Select feeling'}
                  </Text>
                </TouchableOpacity>
              </View>
              <View style={styles.locationContainer}>
                <Text style={[styles.label, { color: textColor }]}>Location:</Text>
                <VoiceTextInput
                  style={[styles.input, { backgroundColor: inputBg, color: inputText, borderColor }]}
                  placeholder="Location..."
                  placeholderTextColor={isDarkMode ? themeColors.gray[400] : themeColors.gray[600]}
                  value={postData.location}
                  onChangeText={handleLocationChange}
                />
              </View>
            </View>
            <View style={styles.tagAudienceRow}>
              <View style={styles.tagContainer}>
                <Text style={[styles.label, { color: textColor }]}>Tag:</Text>
                <TouchableOpacity
                  onPress={openTagPicker}
                  style={[
                    styles.metaPill,
                    {
                      backgroundColor: postData.caption.includes('@[')
                        ? `${themeColors.primary}22`
                        : inputBg,
                      borderColor: postData.caption.includes('@[')
                        ? themeColors.primary
                        : borderColor,
                    },
                  ]}
                  activeOpacity={0.75}
                  accessibilityRole="button"
                  accessibilityLabel="Tag profiles"
                >
                  <Icon name="person-add" size={17} color={themeColors.primary} />
                  <Text numberOfLines={1} style={[styles.metaPillText, { color: inputText }]}>
                    {postData.caption.includes('@[') ? 'Profiles tagged' : 'Tag profiles'}
                  </Text>
                </TouchableOpacity>
              </View>
              <View style={styles.audienceContainer}>
                <Text style={[styles.label, { color: textColor }]}>Audience:</Text>
                <TouchableOpacity
                  onPress={openAudiencePicker}
                  style={[styles.input, { backgroundColor: inputBg, borderColor, flexDirection: 'row', alignItems: 'center' }]}
                >
                  <Icon name={audienceOptions.find(a => a.value === postData.audience)?.icon || 'public'} size={18} color={themeColors.primary} />
                  <Text numberOfLines={1} style={{ marginLeft: 8, color: inputText }}>
                    {audienceOptions.find(a => a.value === postData.audience)?.label || 'Public'}
                  </Text>
                </TouchableOpacity>
              </View>
            </View>
            <View style={styles.captionActionRow}>
              <Text style={[styles.label, { color: textColor }]}>Caption:</Text>
            </View>
            <MentionTextInput
              myProfileId={user?.profile?._id || user?._id}
              style={[styles.captionInput, { backgroundColor: inputBg, color: inputText, borderColor }]}
              placeholder={textInputPlaceholder}
              placeholderTextColor={isDarkMode ? themeColors.gray[400] : themeColors.gray[600]}
              value={postData.caption}
              onChangeText={handleCaptionChange}
              multiline
              rightAccessory={
                <TouchableOpacity
                  onPress={handleWriteCaption}
                  disabled={isWritingCaption || isUploading || isRewriting}
                  accessibilityRole="button"
                  accessibilityLabel={isWritingCaption ? 'Writing caption with AI' : 'Write caption with AI'}
                  hitSlop={8}
                  style={{ paddingHorizontal: 8 }}
                >
                  {isWritingCaption ? (
                    <ActivityIndicator size="small" color={themeColors.primary} />
                  ) : (
                    <Icon name="auto-awesome" size={20} color={themeColors.primary} />
                  )}
                </TouchableOpacity>
              }
            />
            <View style={styles.writeAssist}>
            <View style={styles.writeAssistRow}>
              {photos.length > 0 && (
                <TouchableOpacity
                  onPress={handleWriteCaption}
                  disabled={isWritingCaption || isUploading || isRewriting}
                  accessibilityRole="button"
                  accessibilityLabel={photos.length > 1 ? 'Write a caption from your photos' : 'Write a caption from your photo'}
                  accessibilityState={{ busy: isWritingCaption }}
                  style={[styles.writeChip, { borderColor: themeColors.primary, backgroundColor: `${themeColors.primary}22` }]}
                >
                  {isWritingCaption ? (
                    <ActivityIndicator size="small" color={themeColors.primary} />
                  ) : (
                    <Icon name="auto-awesome" size={18} color={themeColors.primary} />
                  )}
                  <Text style={[styles.writeChipText, { color: inputText }]}>
                    {isWritingCaption ? 'Writing…' : 'AI caption'}
                  </Text>
                </TouchableOpacity>
              )}
              <TouchableOpacity
                onPress={() => setShowWriteModes((open) => !open)}
                disabled={isRewriting || isWritingCaption}
                accessibilityRole="button"
                accessibilityLabel="Help me write"
                accessibilityState={{ expanded: showWriteModes, busy: isRewriting }}
                style={[styles.writeChip, { borderColor, backgroundColor: inputBg }]}
              >
                {isRewriting ? (
                  <ActivityIndicator size="small" color={themeColors.primary} />
                ) : (
                  <Icon name="edit-note" size={18} color={themeColors.primary} />
                )}
                <Text style={[styles.writeChipText, { color: inputText }]}>
                  {isRewriting ? 'Rewriting…' : 'Help me write'}
                </Text>
              </TouchableOpacity>
              {captionBeforeRewrite !== null && !isRewriting && (
                <TouchableOpacity
                  onPress={undoHelpMeWrite}
                  accessibilityRole="button"
                  accessibilityLabel="Undo AI rewrite"
                  style={[styles.writeChip, { borderColor, backgroundColor: inputBg }]}
                >
                  <Icon name="undo" size={18} color={themeColors.primary} />
                  <Text style={[styles.writeChipText, { color: inputText }]}>Undo</Text>
                </TouchableOpacity>
              )}
            </View>
            {showWriteModes && (
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                keyboardShouldPersistTaps="handled"
                contentContainerStyle={styles.writeModesRow}
              >
                {WRITE_MODES.map((mode) => {
                  const disabled = isRewriting || !postData.caption.trim();
                  return (
                    <TouchableOpacity
                      key={mode.id}
                      onPress={() => handleHelpMeWrite(mode.id)}
                      disabled={disabled}
                      accessibilityRole="button"
                      accessibilityLabel={mode.label}
                      style={[
                        styles.writeChip,
                        { borderColor, backgroundColor: inputBg, opacity: disabled && writingMode !== mode.id ? 0.5 : 1 },
                      ]}
                    >
                      {writingMode === mode.id ? (
                        <ActivityIndicator size="small" color={themeColors.primary} />
                      ) : (
                        <Icon name={mode.icon} size={16} color={themeColors.primary} />
                      )}
                      <Text style={[styles.writeChipText, { color: inputText }]}>{mode.label}</Text>
                    </TouchableOpacity>
                  );
                })}
              </ScrollView>
            )}
            {showWriteModes && !postData.caption.trim() && (
              <Text style={[styles.writeHint, { color: themeColors.text.secondary }]}>
                {photos.length
                  ? 'Write a few words or tap AI caption first, then pick a style.'
                  : 'Write a few words first, then pick a style.'}
              </Text>
            )}
            {writeError ? (
              <Text
                accessibilityLiveRegion="polite"
                style={[styles.writeHint, { color: themeColors.status?.error || '#DC2626' }]}
              >
                {writeError}
              </Text>
            ) : null}
            </View>
            {postData.type === 'image' && postData.urls && (
              <View style={styles.attachmentGalleryPreview}>
                {(postData.imageAssets?.length
                  ? postData.imageAssets
                  : [{ uri: postData.urls }]
                ).map((asset, index) => (
                  <View
                    key={`${asset.uri}-${index}`}
                    style={[
                      styles.attachmentGalleryItem,
                      (postData.imageAssets?.length || 1) === 1 &&
                        styles.attachmentGallerySingleItem,
                    ]}
                  >
                    <Image
                      source={{ uri: asset.uri }}
                      style={[
                        styles.attachmentGalleryImage,
                        (postData.imageAssets?.length || 1) === 1 &&
                          styles.attachmentGallerySingleImage,
                      ]}
                    />
                    <TouchableOpacity
                      style={styles.removePreviewButton}
                      onPress={() => removeSelectedImage(index)}
                      accessibilityRole="button"
                      accessibilityLabel={`Remove image ${index + 1}`}
                      disabled={isUploading}
                    >
                      <Icon name="close" size={18} color="#fff" />
                    </TouchableOpacity>
                  </View>
                ))}
              </View>
            )}
            {postData.type === 'image' && postData.urls && (
              <TouchableOpacity
                style={[styles.addMoreImagesButton, { borderColor, backgroundColor: inputBg }]}
                onPress={() => pickMedia('image')}
                disabled={isUploading}
                accessibilityRole="button"
                accessibilityLabel="Add more images"
              >
                <Icon name="add-photo-alternate" size={20} color={themeColors.primary} />
                <Text style={[styles.addMoreImagesText, { color: textColor }]}>Add more images</Text>
              </TouchableOpacity>
            )}
            {postData.urls && postData.type === 'video' && (
              <View style={{ marginBottom: 12 }}>
                {isUploading ? (
                  <>
                    <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 6 }}>
                      <ActivityIndicator size="small" color={themeColors.primary} />
                      <Text style={{ color: themeColors.primary, marginLeft: 8, fontWeight: '600' }}>
                        {uploadProgress === null ? 'Uploading video...' : 'Uploading video'}
                      </Text>
                    </View>
                    <View style={{ height: 8, backgroundColor: themeColors.gray?.[300] || '#eee', borderRadius: 6, overflow: 'hidden' }}>
                      <View
                        style={{
                          width: `${Math.min(100, Math.max(0, Math.round((uploadProgress || 0) * 100)))}%`,
                          height: '100%',
                          backgroundColor: themeColors.primary,
                        }}
                      />
                    </View>
                    <Text style={{ color: themeColors.primary, marginTop: 6 }}>
                      {uploadProgress === null ? 'Preparing upload...' : `${Math.round(uploadProgress * 100)}% uploaded`}
                    </Text>
                  </>
                ) : (
                  <Text style={{ color: themeColors.primary }} numberOfLines={1}>
                    {shared && postData.mediaFileName ? postData.mediaFileName : 'Video selected'}
                  </Text>
                )}
              </View>
            )}
            {postData.type === 'video' && (
              <TouchableOpacity
                onPress={() => setPostData((prev) => ({ ...prev, uploadAsWatch: !prev.uploadAsWatch }))}
                disabled={isUploading}
                style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 12 }}
                accessibilityRole="checkbox"
                accessibilityState={{ checked: postData.uploadAsWatch, disabled: isUploading }}
              >
                <Icon
                  name={postData.uploadAsWatch ? 'check-box' : 'check-box-outline-blank'}
                  size={24}
                  color={postData.uploadAsWatch ? themeColors.primary : themeColors.text.secondary}
                />
                <View style={{ marginLeft: 8, flex: 1 }}>
                  <Text style={{ color: textColor, fontWeight: '600' }}>Upload as Watch</Text>
                  <Text style={{ color: themeColors.text.secondary, fontSize: 12 }}>
                    Share this video in Watch
                  </Text>
                </View>
              </TouchableOpacity>
            )}
            <View style={styles.attachmentRow}>
              <ModernButton
                title="Add Photo"
                onPress={() => pickMedia('image')}
                variant="glass"
                size="small"
                icon={<Icon name="photo-camera" size={18} color={themeColors.primary} />}
                style={{ flex: 1 }}
                disabled={isUploading || postData.type === 'video'}
              />
              <ModernButton
                title="Add Video"
                onPress={() => pickMedia('video')}
                variant="glass"
                size="small"
                icon={<Icon name="videocam" size={18} color={themeColors.primary} />}
                style={{ flex: 1 }}
                disabled={isUploading}
              />
            </View>
            {submitError ? (
              <Text
                accessibilityLiveRegion="polite"
                style={{ color: themeColors.status?.error || '#DC2626', marginTop: 12 }}
              >
                {submitError}
              </Text>
            ) : null}
            <ModernButton
              title={isUploading ? "Posting..." : "Post Now"}
              onPress={handlePostSubmit}
              disabled={isUploading}
              loading={isUploading}
              variant="primary"
              fullWidth
              icon={!isUploading ? <Icon name="send" size={20} color="#FFFFFF" /> : undefined}
              style={{ marginTop: 16 }}
            />
          </View>
          </ScrollView>
        </View>
        {isAudiencePickerVisible ? (
          <View style={[StyleSheet.absoluteFill, styles.pickerOverlay]}>
            <Pressable style={[StyleSheet.absoluteFill, styles.pickerBackdrop]} onPress={closeAudiencePicker} />
            <View style={[styles.modalContent, styles.pickerContent, { backgroundColor: modalBg }]}>
              <Text style={[styles.modalTitle, { color: textColor }]}>Select Audience</Text>
              <FlatList
                data={audienceOptions}
                keyExtractor={(item) => item.value.toString()}
                renderItem={({ item }) => (
                  <TouchableOpacity
                    onPress={() => selectAudience(item.value)}
                    style={{ paddingVertical: 14, flexDirection: 'row', alignItems: 'center' }}
                    activeOpacity={0.7}
                  >
                    <Icon name={item.icon} size={20} color={themeColors.primary} style={{ marginRight: 12 }} />
                    <Text style={{ color: textColor, fontSize: 16 }}>{item.label}</Text>
                    {postData.audience === item.value && (
                      <Icon name="check" size={20} color={themeColors.primary} style={{ marginLeft: 'auto' }} />
                    )}
                  </TouchableOpacity>
                )}
                ItemSeparatorComponent={() => <View style={{ height: 1, backgroundColor: borderColor }} />}
              />
            </View>
          </View>
        ) : null}
        {isFeelingsPickerVisible ? (
          <View style={[StyleSheet.absoluteFill, styles.pickerOverlay]}>
            <Pressable style={[StyleSheet.absoluteFill, styles.pickerBackdrop]} onPress={closeFeelingsPicker} />
            <View style={[styles.modalContent, styles.pickerContent, { backgroundColor: modalBg }]}>
              <Text style={[styles.modalTitle, { color: textColor }]}>Select Feeling</Text>
              <FlatList
                data={defaultFeelings}
                keyExtractor={(item) => item.value}
                renderItem={({ item }) => (
                  <TouchableOpacity
                    onPress={() => selectFeeling(item.value)}
                    style={{ paddingVertical: 10, flexDirection: 'row', alignItems: 'center' }}
                    activeOpacity={0.7}
                  >
                    {item.emoji ? <Text style={{ fontSize: 18, marginRight: 8 }}>{item.emoji}</Text> : null}
                    <Text style={{ color: textColor, fontSize: 16 }}>{item.label}</Text>
                  </TouchableOpacity>
                )}
                ItemSeparatorComponent={() => <View style={{ height: 1, backgroundColor: borderColor }} />}
              />
            </View>
          </View>
        ) : null}
        {isTagPickerVisible ? (
          <View style={[StyleSheet.absoluteFill, styles.pickerOverlay]}>
            <Pressable style={[StyleSheet.absoluteFill, styles.pickerBackdrop]} onPress={closeTagPicker} />
            <View style={[styles.modalContent, styles.pickerContent, { backgroundColor: modalBg }]}>
              <Text style={[styles.modalTitle, { color: textColor }]}>Tag profiles</Text>
              {isLoadingTagProfiles ? (
                <ActivityIndicator color={themeColors.primary} />
              ) : (
                <FlatList
                  data={tagProfiles}
                  keyExtractor={(item) => item._id}
                  ListEmptyComponent={
                    <Text style={[styles.emptyPickerText, { color: themeColors.gray[500] }]}>
                      No connected profiles to tag yet.
                    </Text>
                  }
                  renderItem={({ item }) => {
                    const displayName = item.fullName || item.displayName || item.username || 'User';
                    return (
                      <TouchableOpacity
                        onPress={() => selectTagProfile(item)}
                        style={styles.tagProfileOption}
                        activeOpacity={0.7}
                      >
                        {item.profilePic ? (
                          <ProfileImage uri={item.profilePic} pixelSize={64} style={styles.tagProfileImage} />
                        ) : (
                          <View style={[styles.tagProfileFallback, { backgroundColor: `${themeColors.primary}22` }]}>
                            <Icon name="person" size={20} color={themeColors.primary} />
                          </View>
                        )}
                        <View style={styles.tagProfileCopy}>
                          <Text style={{ color: textColor, fontSize: 16, fontWeight: '600' }}>{displayName}</Text>
                          {item.username ? (
                            <Text style={{ color: themeColors.gray[500], marginTop: 2 }}>@{item.username}</Text>
                          ) : null}
                        </View>
                      </TouchableOpacity>
                    );
                  }}
                  ItemSeparatorComponent={() => <View style={{ height: 1, backgroundColor: borderColor }} />}
                />
              )}
            </View>
          </View>
        ) : null}
      </View>
      </KeyboardSafeView>
    </Modal>
  );
  if (shared) return composer;

  return (
    <View style={[styles.composerCard, { backgroundColor: feed.composerBg, borderColor: feed.cardBorder }]}>
      <View style={[styles.topRow, { borderBottomColor: feed.postDivider }]}>
        <View style={styles.profilePicWrapper}>
          {user?.profile?.profilePic ? (
            <ProfileImage uri={user.profile.profilePic} pixelSize={80} style={[styles.profilePic, { backgroundColor: feed.composerField }]} />
          ) : (
            <Image source={require('../assets/images/logo.png')} style={[styles.profilePic, { backgroundColor: feed.composerField }]} />
          )}
        </View>
        <TouchableOpacity
          style={[styles.inputWrapper, { backgroundColor: feed.composerField, borderColor: feed.postBorder }]}
          onPress={() => openModal()}
          activeOpacity={0.7}
        >
          <Text style={[styles.inputPlaceholder, { color: feed.postTextMuted }]} numberOfLines={1}>{textInputPlaceholder}</Text>
        </TouchableOpacity>
      </View>
      <View style={styles.bottomRow}>
        <TouchableOpacity
          style={styles.composerAction}
          onPress={() => { openModal(); pickMedia('image'); }}
          activeOpacity={0.75}
        >
          <Icon name="photo-library" size={22} color={themeColors.primary} />
          <Text style={[styles.composerActionText, { color: feed.postText }]}>Photo/video</Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={styles.composerAction}
          onPress={() => { openModal(); pickMedia('video'); }}
          activeOpacity={0.75}
        >
          <Icon name="videocam" size={22} color={themeColors.primary} />
          <Text style={[styles.composerActionText, { color: feed.postText }]}>Video</Text>
        </TouchableOpacity>
      </View>

      {composer}

    </View>
  );
};

const styles = StyleSheet.create({
  composerCard: {
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderRadius: GLASS_RADIUS.feedCard,
    marginTop: 12,
    marginBottom: 12,
    borderWidth: StyleSheet.hairlineWidth,
  },
  container: {
    backgroundColor: '#fff',
    padding: 16,
    borderRadius: 16,
    margin: 12,
    elevation: 3,
    shadowColor: '#000',
    shadowOpacity: 0.08,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 4 },
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingBottom: 10,
    borderBottomWidth: 1,
  },
  profilePicWrapper: {
    marginRight: 12,
  },
  profilePic: {
    width: 40,
    height: 40,
    borderRadius: 20,
  },
  inputWrapper: {
    flex: 1,
    borderRadius: 25,
    paddingVertical: 8,
    paddingHorizontal: 14,
    justifyContent: 'center',
    borderWidth: 1,
    minHeight: 40,
  },
  inputPlaceholder: {
    fontSize: 14,
    fontWeight: '400',
  },
  bottomRow: {
    flexDirection: 'row',
    justifyContent: 'center',
    marginTop: 10,
    gap: 8,
  },
  composerAction: {
    width: '48%',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 8,
    paddingHorizontal: 10,
    borderRadius: 10,
  },
  composerActionText: {
    marginTop: 4,
    fontWeight: '600',
    fontSize: 12,
  },
  button: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F7FAFB',
    borderRadius: 24,
    paddingVertical: 10,
    paddingHorizontal: 18,
    flex: 1,
    justifyContent: 'center',
  },
  buttonText: {
    marginLeft: 8,
    color: '#06acce',
    fontWeight: '600',
    fontSize: 14,
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  pickerOverlay: {
    zIndex: 20,
    elevation: 20,
    justifyContent: 'center',
    alignItems: 'center',
  },
  pickerBackdrop: {
    zIndex: 0,
  },
  modalContent: {
    width: '95%',
    backgroundColor: '#fff',
    borderRadius: 20,
    padding: 20,
    maxHeight: '90%',
    elevation: 5,
    shadowColor: '#000',
    shadowOpacity: 0.15,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 6 },
    zIndex: 1,
  },
  pickerContent: {
    zIndex: 1,
    elevation: 21,
  },
  tagProfileOption: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 10,
  },
  tagProfileImage: {
    width: 42,
    height: 42,
    borderRadius: 21,
  },
  tagProfileFallback: {
    width: 42,
    height: 42,
    borderRadius: 21,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tagProfileCopy: {
    flex: 1,
    marginLeft: 12,
  },
  emptyPickerText: {
    paddingVertical: 18,
    textAlign: 'center',
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 16,
    paddingBottom: 12,
    borderBottomWidth: 1,
    gap: 12,
  },
  modalTitle: {
    flex: 1,
    fontSize: 20,
    fontWeight: '700',
  },
  modalBody: {},
  cpmHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 8,
  },
  profileName: {
    marginLeft: 10,
    fontWeight: 'bold',
    fontSize: 16,
  },
  feelingsLocationRow: {
    flexDirection: 'row',
    marginBottom: 8,
  },
  tagAudienceRow: {
    flexDirection: 'row',
    marginBottom: 8,
    gap: 8,
  },
  tagContainer: {
    flex: 1,
  },
  metaPill: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 44,
    borderWidth: 1,
    borderRadius: 12,
    paddingVertical: 12,
    paddingHorizontal: 12,
  },
  metaPillText: {
    marginLeft: 6,
    flexShrink: 1,
    fontSize: 14,
  },
  // Everything that helps with the caption, close to the caption and clearly
  // apart from the photo and video buttons.
  writeAssist: {
    gap: 8,
    marginTop: 10,
    marginBottom: 16,
  },
  writeAssistRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  writeModesRow: {
    gap: 8,
  },
  writeChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingVertical: 7,
    paddingHorizontal: 12,
    borderRadius: 999,
    borderWidth: 1,
  },
  writeChipText: {
    fontSize: 13,
    fontWeight: '600',
  },
  writeHint: {
    fontSize: 12,
  },
  captionActionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 8,
  },
  feelingsContainer: {
    flex: 1,
    marginRight: 8,
  },
  locationContainer: {
    flex: 1,
  },
  audienceContainer: {
    flex: 1,
  },
  label: {
    fontSize: 12,
    color: '#83969E',
    marginBottom: 2,
  },
  pickerWrapper: {
    borderWidth: 1,
    borderColor: '#E1EAEE',
    borderRadius: 8,
    backgroundColor: '#EEF4F6',
  },
  input: {
    padding: 12,
    borderRadius: 12,
    backgroundColor: '#F7FAFB',
    borderWidth: 1,
    borderColor: '#EFF4F6',
    fontSize: 14,
  },
  captionInput: {
    minHeight: 80,
    borderWidth: 1,
    borderColor: '#EFF4F6',
    borderRadius: 12,
    backgroundColor: '#F7FAFB',
    padding: 16,
    fontSize: 16,
    textAlignVertical: 'top',
  },
  attachmentPreview: {
    width: '100%',
    height: 200,
    borderRadius: 12,
    marginBottom: 16,
    resizeMode: 'cover',
  },
  attachmentGalleryPreview: {
    width: '100%',
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 4,
    marginBottom: 16,
    borderRadius: 12,
    overflow: 'hidden',
  },
  attachmentGalleryImage: {
    width: '100%',
    height: '100%',
    resizeMode: 'cover',
  },
  attachmentGalleryItem: {
    width: '49%',
    height: 150,
    borderRadius: 8,
    overflow: 'hidden',
    position: 'relative',
  },
  attachmentGallerySingleImage: {
    borderRadius: 8,
  },
  attachmentGallerySingleItem: {
    width: '100%',
    height: 200,
  },
  removePreviewButton: {
    position: 'absolute',
    top: 6,
    right: 6,
    width: 30,
    height: 30,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(0, 0, 0, 0.7)',
  },
  addMoreImagesButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    alignSelf: 'stretch',
    minHeight: 42,
    marginBottom: 12,
    paddingHorizontal: 14,
    borderWidth: 1,
    borderRadius: 10,
  },
  addMoreImagesText: {
    marginLeft: 8,
    fontSize: 14,
    fontWeight: '600',
  },
  attachmentRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 16,
    gap: 8,
  },
  attachmentButton: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F7FAFB',
    borderRadius: 24,
    paddingVertical: 10,
    paddingHorizontal: 18,
    flex: 1,
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: '#EFF4F6',
  },
  attachmentButtonText: {
    marginLeft: 8,
    color: '#06acce',
    fontWeight: '600',
    fontSize: 14,
  },
  submitButton: {
    backgroundColor: '#057a97',
    borderRadius: 24,
    paddingVertical: 14,
    alignItems: 'center',
    marginTop: 16,
    elevation: 2,
    shadowColor: '#06acce',
    shadowOpacity: 0.3,
    shadowRadius: 4,
    shadowOffset: { width: 0, height: 2 },
  },
  submitButtonText: {
    color: '#fff',
    fontWeight: '700',
    fontSize: 16,
  },
  actionRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: 12,
    paddingVertical: 12,
    borderTopWidth: 1,
    borderBottomWidth: 1,
    borderColor: '#EFF4F6',
    gap: 8,
  },
  actionButton: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 10,
    paddingHorizontal: 18,
    borderRadius: 24,
    flex: 1,
    justifyContent: 'center',
    backgroundColor: '#F7FAFB',
    borderWidth: 1,
    borderColor: '#EFF4F6',
  },
  actionButtonText: {
    marginLeft: 8,
    color: '#06acce',
    fontWeight: '600',
    fontSize: 14,
  },
  closeButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
    borderWidth: 1,
  },
});

export default CreatePost; 