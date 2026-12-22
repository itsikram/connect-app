import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  Image,
  ActivityIndicator,
  ScrollView,
  DeviceEventEmitter,
} from 'react-native';
import Modal from '../SystemBarsModal';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Icon from 'react-native-vector-icons/MaterialIcons';
import * as ImagePicker from 'expo-image-picker';
import { requestPhotoPermission } from '../../lib/photoPermission';
import { useTheme } from '../../contexts/ThemeContext';
import { useToast } from '../../contexts/ToastContext';
import api, { storyAPI } from '../../lib/api';
import UserPP from '../UserPP';
import {
  compatibleImagePickerOptions,
  normalizeImageAsset,
} from '../../utils/imageUpload';
import { glassFill, glassHairline } from '../../theme/glass';
import { UPLOAD_TIMEOUT_MS } from '../../lib/chatUpload';

const FALLBACK_BG = 'linear-gradient(135deg, #12C8EA 0%, #6366F1 100%)';

const AUDIENCE_OPTIONS = [
  { id: 1, icon: 'public', title: 'Public', desc: 'Anyone can see this story' },
  { id: 2, icon: 'people', title: 'Connects', desc: 'Only your connects can see this' },
  { id: 3, icon: 'lock', title: 'Only Me', desc: 'Only you can see this story' },
] as const;

type StoryPhoto = {
  uri: string;
  name: string;
  mimeType: string;
  /** Set once it is uploaded. */
  url?: string;
};

interface CreateStoryModalProps {
  visible: boolean;
  onClose: () => void;
  /**
   * Photos another app shared to Connect (ShareTargetSheet.tsx). Each becomes
   * a story of its own when the user taps Share.
   */
  sharedPhotos?: Array<{ uri: string; name: string; mimeType: string }>;
  profileData?: any;
  onStoryCreated?: (data?: any) => void;
}

const CreateStoryModal: React.FC<CreateStoryModalProps> = ({
  visible,
  onClose,
  sharedPhotos,
  profileData,
  onStoryCreated,
}) => {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const { showSuccess, showError } = useToast();

  const [photos, setPhotos] = useState<StoryPhoto[]>([]);
  const [selected, setSelected] = useState(0);
  // Stops the uploads of photos that were replaced, or of a closed sheet.
  const uploadRef = useRef<AbortController | null>(null);
  const [audience, setAudience] = useState(1);
  const [showAudienceMenu, setShowAudienceMenu] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [uploadError, setUploadError] = useState('');
  const [hasStoryRing, setHasStoryRing] = useState(false);

  const profileId = profileData?._id;
  const profileName = profileData?.fullName
    || [profileData?.user?.firstName, profileData?.user?.surname].filter(Boolean).join(' ').trim()
    || 'You';

  const reset = useCallback(() => {
    uploadRef.current?.abort();
    setPhotos([]);
    setSelected(0);
    setAudience(1);
    setShowAudienceMenu(false);
    setIsUploading(false);
    setIsSubmitting(false);
    setUploadError('');
  }, []);

  const handleClose = useCallback(() => {
    // Stories are being added right now: that cannot be stopped halfway.
    if (isSubmitting) return;
    reset();
    onClose();
  }, [isSubmitting, onClose, reset]);

  useEffect(() => {
    if (!visible || !profileId) return;
    api
      .get('/profile/hasStory', { params: { profileId } })
      .then((res) => {
        setHasStoryRing(res.data?.hasStory === 'yes');
      })
      .catch(() => {});
  }, [visible, profileId]);

  /** Uploads what is not uploaded yet, one photo after another. */
  const uploadPhotos = useCallback(async (list: StoryPhoto[]) => {
    uploadRef.current?.abort();
    const controller = new AbortController();
    uploadRef.current = controller;
    setUploadError('');
    setIsUploading(true);
    try {
      for (const photo of list) {
        if (photo.url) continue;
        const asset = normalizeImageAsset({
          uri: photo.uri,
          fileName: photo.name,
          mimeType: photo.mimeType,
        });
        const formData = new FormData();
        formData.append('image', {
          uri: asset.uri,
          type: asset.mimeType,
          name: asset.fileName,
        } as any);
        formData.append('type', String(asset.mimeType));

        const uploadRes = await api.post('/upload/', formData, {
          headers: { 'Content-Type': 'multipart/form-data' },
          timeout: UPLOAD_TIMEOUT_MS,
          signal: controller.signal,
        });
        const url = uploadRes.data?.secure_url || uploadRes.data?.url;
        if (uploadRes.status !== 200 || !url) throw new Error('Upload failed');
        if (controller.signal.aborted) return;
        setPhotos(prev => prev.map(item => (item.uri === photo.uri ? { ...item, url } : item)));
      }
    } catch (err: any) {
      if (controller.signal.aborted) return;
      console.log('Story upload failed:', err);
      setUploadError(
        err?.response?.data?.message ||
          err?.response?.data?.error ||
          (!err?.response && err?.message === 'Network Error'
            ? 'No internet connection. Your photo is still here.'
            : 'Could not upload image. Please try again.'),
      );
    } finally {
      if (uploadRef.current === controller) setIsUploading(false);
    }
  }, []);

  const startWith = useCallback(
    (list: StoryPhoto[]) => {
      setPhotos(list);
      setSelected(0);
      uploadPhotos(list);
    },
    [uploadPhotos],
  );

  const sharedRef = useRef(sharedPhotos);
  sharedRef.current = sharedPhotos;
  useEffect(() => {
    if (visible && sharedRef.current?.length) startWith(sharedRef.current);
  }, [visible, startWith]);
  useEffect(() => () => uploadRef.current?.abort(), []);

  const pickImage = async () => {
    try {
      const permission = await requestPhotoPermission();
      if (permission.status !== 'granted') {
        setUploadError('Photo library permission is required to add a story.');
        return;
      }

      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ImagePicker.MediaTypeOptions.Images,
        ...compatibleImagePickerOptions,
        quality: 0.85,
        allowsEditing: false,
      });

      if (result.canceled || !result.assets?.[0]?.uri) return;

      const asset = normalizeImageAsset(result.assets[0]);
      startWith([
        {
          uri: asset.uri,
          name: asset.fileName || `story_${Date.now()}.jpg`,
          mimeType: asset.mimeType || 'image/jpeg',
        },
      ]);
    } catch (err: any) {
      console.log('Story photo picker failed:', err);
      setUploadError('Could not open your photos. Please try again.');
    }
  };

  const current = Math.min(selected, Math.max(0, photos.length - 1));
  const previewSrc = photos[current]?.uri || '';
  const waiting = photos.filter(photo => !photo.url).length;
  const canSubmit = photos.length > 0 && !waiting && !isUploading && !isSubmitting;

  const removeAttachment = () => {
    const left = photos.filter((_, index) => index !== current);
    setSelected(Math.min(current, Math.max(0, left.length - 1)));
    setPhotos(left);
    setUploadError('');
    // The one being uploaded may be the one removed: go on with the rest.
    uploadRef.current?.abort();
    setIsUploading(false);
    if (left.some(photo => !photo.url)) uploadPhotos(left);
  };

  const handleSubmit = async () => {
    if (!canSubmit) return;
    setIsSubmitting(true);
    let left = photos;
    try {
      for (const photo of photos) {
        const res = await storyAPI.createStory({
          image: photo.url as string,
          storyBg: FALLBACK_BG,
          audience,
        });
        if (res.status !== 200) throw new Error('Story was not created');
        // Trying again after a failure must not add this one twice.
        left = left.filter(item => item !== photo);
        onStoryCreated?.(res.data);
      }
      showSuccess(photos.length > 1 ? `${photos.length} stories added!` : 'Story added successfully!');
      handleClose();
    } catch (err: any) {
      console.log('Create story failed:', err);
      const message =
        (left.length < photos.length ? `${left.length} of ${photos.length} were not added. ` : '') +
        (err?.response?.data?.message || 'Could not add story. Please try again.');
      setPhotos(left);
      setSelected(0);
      setUploadError(message);
      showError(message);
    } finally {
      if (left.length < photos.length) DeviceEventEmitter.emit('story:created');
      setIsSubmitting(false);
    }
  };

  const selectedAudience = AUDIENCE_OPTIONS.find((opt) => opt.id === audience) || AUDIENCE_OPTIONS[0];

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={handleClose}>
      <View style={styles.overlay}>
        <View
          style={[
            styles.sheet,
            {
              backgroundColor: glassFill(colors.surface.primary),
              paddingBottom: Math.max(insets.bottom, 16),
            },
          ]}
        >
          <View style={[styles.header, { borderBottomColor: glassHairline(colors) }]}>
            <Text style={[styles.title, { color: colors.text.primary }]}>Add to Story</Text>
            <TouchableOpacity
              onPress={handleClose}
              style={[styles.closeBtn, { backgroundColor: glassFill(colors.surface.secondary) }]}
              hitSlop={8}
              accessibilityLabel="Close"
            >
              <Icon name="close" size={20} color={colors.text.primary} />
            </TouchableOpacity>
          </View>

          <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
            <View style={styles.profileRow}>
              <UserPP image={profileData?.profilePic} size={42} hasStory={hasStoryRing} />
              <Text style={[styles.profileName, { color: colors.text.primary }]} numberOfLines={1}>
                {profileName}
              </Text>
              <TouchableOpacity
                style={[styles.audienceBtn, { backgroundColor: glassFill(colors.surface.secondary) }]}
                onPress={() => setShowAudienceMenu((prev) => !prev)}
              >
                <Icon name={selectedAudience.icon} size={16} color={colors.primary} />
                <Text style={[styles.audienceLabel, { color: colors.text.primary }]}>
                  {selectedAudience.title}
                </Text>
                <Icon name="expand-more" size={18} color={colors.text.secondary} />
              </TouchableOpacity>
            </View>

            {showAudienceMenu ? (
              <View style={[styles.audienceMenu, { backgroundColor: glassFill(colors.surface.secondary), borderColor: glassHairline(colors) }]}>
                {AUDIENCE_OPTIONS.map((opt) => {
                  const active = audience === opt.id;
                  return (
                    <TouchableOpacity
                      key={opt.id}
                      style={[styles.audienceOption, active && { backgroundColor: colors.primary + '18' }]}
                      onPress={() => {
                        setAudience(opt.id);
                        setShowAudienceMenu(false);
                      }}
                    >
                      <Icon name={opt.icon} size={20} color={active ? colors.primary : colors.text.secondary} />
                      <View style={styles.audienceOptionCopy}>
                        <Text style={[styles.audienceOptionTitle, { color: colors.text.primary }]}>{opt.title}</Text>
                        <Text style={[styles.audienceOptionDesc, { color: colors.text.secondary }]}>{opt.desc}</Text>
                      </View>
                      {active ? <Icon name="check" size={18} color={colors.primary} /> : null}
                    </TouchableOpacity>
                  );
                })}
              </View>
            ) : null}

            <Text style={[styles.hint, { color: colors.text.secondary }]}>
              {photos.length > 1
                ? 'Each photo becomes a story. They appear in the story row for 24 hours.'
                : 'Share a photo story. It appears in the story row for 24 hours.'}
            </Text>

            {previewSrc ? (
              <View style={[styles.previewWrap, { backgroundColor: glassFill(colors.surface.secondary) }]}>
                {isUploading ? (
                  <View style={styles.uploadOverlay}>
                    <ActivityIndicator size="large" color={colors.primary} />
                    <Text style={[styles.uploadText, { color: colors.text.primary }]}>
                      {photos.length > 1
                        ? `Uploading ${photos.length - waiting + 1} of ${photos.length}…`
                        : 'Uploading image…'}
                    </Text>
                  </View>
                ) : null}
                <Image source={{ uri: previewSrc }} style={styles.previewImage} resizeMode="contain" />
                {!isSubmitting ? (
                  <TouchableOpacity style={styles.removeBtn} onPress={removeAttachment} accessibilityLabel="Remove image">
                    <Icon name="close" size={16} color="#fff" />
                  </TouchableOpacity>
                ) : null}
              </View>
            ) : (
              <TouchableOpacity
                style={[styles.dropzone, { backgroundColor: glassFill(colors.surface.secondary), borderColor: glassHairline(colors) }]}
                onPress={pickImage}
                activeOpacity={0.8}
              >
                <View style={[styles.plusCircle, { backgroundColor: colors.primary + '22' }]}>
                  <Icon name="add" size={28} color={colors.primary} />
                </View>
                <Text style={[styles.dropzoneTitle, { color: colors.text.primary }]}>Add photo to your story</Text>
                <Text style={[styles.dropzoneHint, { color: colors.text.secondary }]}>Choose an image from your library</Text>
              </TouchableOpacity>
            )}

            {photos.length > 1 ? (
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.thumbs}>
                {photos.map((photo, index) => (
                  <TouchableOpacity
                    key={photo.uri}
                    onPress={() => setSelected(index)}
                    accessibilityRole="button"
                    accessibilityLabel={`Photo ${index + 1} of ${photos.length}`}
                    accessibilityState={{ selected: index === current }}
                  >
                    <Image
                      source={{ uri: photo.uri }}
                      style={[styles.thumb, { borderColor: index === current ? colors.primary : 'transparent' }]}
                    />
                  </TouchableOpacity>
                ))}
              </ScrollView>
            ) : null}

            {previewSrc && !sharedPhotos?.length ? (
              <TouchableOpacity
                style={[styles.changePhoto, { backgroundColor: glassFill(colors.surface.secondary) }]}
                onPress={pickImage}
                disabled={isUploading}
              >
                <Icon name="photo-library" size={18} color={colors.primary} />
                <Text style={[styles.changePhotoText, { color: colors.text.primary }]}>Choose another photo</Text>
              </TouchableOpacity>
            ) : null}

            {uploadError ? (
              <Text style={styles.errorText} accessibilityLiveRegion="polite">{uploadError}</Text>
            ) : null}
            {uploadError && waiting && !isUploading ? (
              <TouchableOpacity
                style={[styles.changePhoto, { backgroundColor: glassFill(colors.surface.secondary) }]}
                onPress={() => uploadPhotos(photos)}
              >
                <Icon name="refresh" size={18} color={colors.primary} />
                <Text style={[styles.changePhotoText, { color: colors.text.primary }]}>Try again</Text>
              </TouchableOpacity>
            ) : null}

            <TouchableOpacity
              style={[
                styles.submitBtn,
                { backgroundColor: colors.primary },
                !canSubmit && styles.submitDisabled,
              ]}
              onPress={handleSubmit}
              disabled={!canSubmit}
            >
              {isUploading || isSubmitting ? (
                <ActivityIndicator size="small" color={colors.text.inverse || '#04222a'} />
              ) : (
                <Icon name="add-circle" size={20} color={colors.text.inverse || '#04222a'} />
              )}
              <Text style={[styles.submitText, { color: colors.text.inverse || '#04222a' }]}>
                {isUploading ? 'Uploading…' : isSubmitting ? 'Sharing…' : photos.length > 1 ? `Share ${photos.length} stories` : 'Share to story'}
              </Text>
            </TouchableOpacity>
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.55)',
    justifyContent: 'flex-end',
  },
  sheet: {
    borderTopLeftRadius: 18,
    borderTopRightRadius: 18,
    maxHeight: '92%',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  title: {
    fontSize: 18,
    fontWeight: '700',
  },
  closeBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  body: {
    padding: 16,
    paddingBottom: 8,
  },
  profileRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginBottom: 12,
  },
  profileName: {
    flex: 1,
    fontSize: 16,
    fontWeight: '700',
  },
  audienceBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 16,
  },
  audienceLabel: {
    fontSize: 13,
    fontWeight: '600',
  },
  audienceMenu: {
    borderRadius: 12,
    borderWidth: 1,
    marginBottom: 12,
    overflow: 'hidden',
  },
  audienceOption: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 12,
    paddingVertical: 12,
  },
  audienceOptionCopy: {
    flex: 1,
  },
  audienceOptionTitle: {
    fontSize: 14,
    fontWeight: '700',
  },
  audienceOptionDesc: {
    fontSize: 12,
    marginTop: 2,
  },
  hint: {
    fontSize: 14,
    lineHeight: 20,
    marginBottom: 14,
  },
  dropzone: {
    minHeight: 220,
    borderRadius: 14,
    borderWidth: 1,
    borderStyle: 'dashed',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
    marginBottom: 12,
  },
  plusCircle: {
    width: 56,
    height: 56,
    borderRadius: 28,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 10,
  },
  dropzoneTitle: {
    fontSize: 16,
    fontWeight: '700',
  },
  dropzoneHint: {
    fontSize: 13,
    marginTop: 4,
  },
  previewWrap: {
    height: 280,
    borderRadius: 14,
    overflow: 'hidden',
    marginBottom: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  previewImage: {
    width: '100%',
    height: '100%',
  },
  removeBtn: {
    position: 'absolute',
    top: 10,
    right: 10,
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: 'rgba(0,0,0,0.65)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  thumbs: { gap: 8, paddingBottom: 12 },
  thumb: { width: 54, height: 54, borderRadius: 8, borderWidth: 2 },
  uploadOverlay: {
    ...StyleSheet.absoluteFill,
    backgroundColor: 'rgba(0,0,0,0.45)',
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 2,
    gap: 8,
  },
  uploadText: {
    fontSize: 14,
    fontWeight: '600',
  },
  changePhoto: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    borderRadius: 10,
    paddingVertical: 10,
    marginBottom: 12,
  },
  changePhotoText: {
    fontSize: 14,
    fontWeight: '600',
  },
  errorText: {
    color: '#FF5A5A',
    fontSize: 13,
    marginBottom: 10,
  },
  submitBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    borderRadius: 12,
    paddingVertical: 14,
    marginTop: 4,
  },
  submitDisabled: {
    opacity: 0.45,
  },
  submitText: {
    fontSize: 16,
    fontWeight: '700',
  },
});

export default CreateStoryModal;
