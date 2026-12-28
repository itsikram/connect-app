import React from 'react';
import { Alert, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import Icon from 'react-native-vector-icons/MaterialIcons';
import api from '../../lib/api';
import { useTheme } from '../../contexts/ThemeContext';
import { glassFill, glassHairline } from '../../theme/glass';
import VideoPoster from '../watch/VideoPoster';
import { isOfflineError } from '../../lib/profileCache';

type Props = {
  video: any;
  /** The viewer's own profile: sent with a delete, as the server asks. */
  profileId?: string;
  /** Shows the delete button. Only the author's own videos can be deleted. */
  canDelete?: boolean;
  onDeleted: (watchId: string) => void;
  onOpen: () => void;
};

/**
 * One video in a profile's Videos tab: its picture with a play mark
 * (VideoPoster); a tap opens the video page, which plays it.
 *
 * Each card used to hold a video player of its own, unless the person was
 * saving mobile data. That was affordable only while the tab stopped at three
 * videos; a profile now lists every video, and a phone can keep just a
 * handful of players open at once.
 */
const ProfileVideoCard = ({ video, profileId, canDelete = false, onDeleted, onOpen }: Props) => {
  const { colors: themeColors } = useTheme();
  const playable = Boolean(video?.videoUrl || video?.photos || video?.youtubeId);

  const handleDelete = () => {
    if (!profileId) return;
    Alert.alert('Delete video', 'Are you sure you want to delete this video?', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          try {
            const response = await api.post('/watch/delete', {
              watchId: video._id,
              authorId: profileId,
            });
            if (response.status === 200) onDeleted(video._id);
          } catch (error: any) {
            Alert.alert(
              'Error',
              isOfflineError(error) ? 'No internet connection.' : error?.response?.data?.message || 'Failed to delete video',
            );
          }
        },
      },
    ]);
  };

  return (
    <View
      style={[
        styles.card,
        {
          backgroundColor: glassFill(themeColors.surface.secondary),
          borderColor: glassHairline(themeColors),
        },
      ]}
    >
      <TouchableOpacity
        activeOpacity={0.9}
        onPress={onOpen}
        style={styles.preview}
        accessibilityRole="button"
        accessibilityLabel={`Play video: ${video?.caption || 'Video'}`}
      >
        {playable ? (
          <VideoPoster thumbnail={video?.thumbnail} width={360} style={styles.poster} />
        ) : (
          <View style={[styles.unavailable, { backgroundColor: themeColors.gray[200] }]}>
            <Icon name="videocam-off" size={32} color={themeColors.text.secondary} />
            <Text style={{ color: themeColors.text.secondary }}>Video unavailable</Text>
          </View>
        )}
      </TouchableOpacity>
      <View style={styles.footer}>
        <Text style={[styles.caption, { color: themeColors.text.primary }]} numberOfLines={2}>
          {video?.caption || 'Video'}
        </Text>
        {canDelete && profileId ? (
          <TouchableOpacity
            onPress={handleDelete}
            hitSlop={10}
            accessibilityRole="button"
            accessibilityLabel="Delete video"
          >
            <Icon name="delete-outline" size={22} color={themeColors.status.error} />
          </TouchableOpacity>
        ) : null}
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  card: {
    borderRadius: 10,
    borderWidth: 1,
    marginBottom: 12,
    overflow: 'hidden',
  },
  preview: {
    width: '100%',
    aspectRatio: 16 / 9,
    backgroundColor: '#000',
  },
  poster: {
    width: '100%',
    height: '100%',
  },
  unavailable: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  footer: {
    minHeight: 52,
    paddingHorizontal: 12,
    paddingVertical: 8,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  caption: {
    flex: 1,
    fontSize: 14,
    fontWeight: '600',
  },
});

export default React.memo(ProfileVideoCard);
