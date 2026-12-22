import React from 'react';
import { View, StyleSheet } from 'react-native';
import { SKELETON_HIDDEN, SkeletonBlock, SkeletonCircle } from './Skeleton';
import { useTheme } from '../../contexts/ThemeContext';
import { glassFill } from '../../theme/glass';

interface StorySliderSkeletonProps {
  count?: number;
}

// Same tile as components/StorySlider.tsx.
const STORY_WIDTH = 116;
const STORY_HEIGHT = 176;
const STORY_GAP = 8;
// UserPP size 32 with its 3.5 px story ring.
const AVATAR_SIZE = 39;

const StorySliderSkeleton: React.FC<StorySliderSkeletonProps> = ({ count = 7 }) => {
  const { colors: themeColors } = useTheme();

  return (
    <View style={styles.container} {...SKELETON_HIDDEN}>
      <View style={styles.row}>
        {Array.from({ length: count }).map((_, index) => (
          <View
            key={index}
            style={[styles.storyCard, { backgroundColor: glassFill(themeColors.surface.secondary) }]}
          >
            <SkeletonBlock fill borderRadius={0} />
            <SkeletonCircle size={AVATAR_SIZE} tone="onMedia" style={styles.profilePic} />
          </View>
        ))}
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  // styles.container + storyContainer
  container: {
    marginTop: 8,
    marginBottom: 8,
    minHeight: STORY_HEIGHT,
    overflow: 'hidden',
  },
  row: {
    flexDirection: 'row',
  },
  // styles.storyItem + storyCard
  storyCard: {
    width: STORY_WIDTH,
    height: STORY_HEIGHT,
    marginRight: STORY_GAP,
    borderRadius: 12,
    overflow: 'hidden',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255, 255, 255, 0.18)',
  },
  // styles.profilePicContainer
  profilePic: {
    position: 'absolute',
    top: 8,
    left: 8,
  },
});

export default StorySliderSkeleton;
