import React from 'react';
import { View, StyleSheet } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  SKELETON_HIDDEN,
  SKELETON_SCREEN,
  SkeletonBlock,
  SkeletonCircle,
  SkeletonText,
} from './Skeleton';
import { useTheme } from '../../contexts/ThemeContext';
import { glassFill, glassHairline } from '../../theme/glass';

// Every number here is the matching one in screens/SinglePost.tsx.

const CommentBone = ({ nameWidth, lineWidth }: { nameWidth: number; lineWidth: number }) => {
  const { isDarkMode } = useTheme();
  const bubbleBg = isDarkMode ? '#222e32' : '#eff4f6';

  return (
    <View style={styles.commentRow}>
      <SkeletonCircle size={32} />
      <View style={styles.commentInfo}>
        <View style={[styles.commentBubble, { backgroundColor: bubbleBg }]}>
          <SkeletonText width={nameWidth} fontSize={13} lineHeight={17} style={styles.commentName} />
          <SkeletonText width={lineWidth} fontSize={15} lineHeight={20} />
        </View>
        <View style={styles.commentMeta}>
          <SkeletonText width={26} fontSize={12} />
          <SkeletonText width={32} fontSize={12} />
          <SkeletonText width={22} fontSize={11} />
        </View>
      </View>
    </View>
  );
};

const SinglePostSkeleton: React.FC = () => {
  const { colors: themeColors, isDarkMode } = useTheme();
  const insets = useSafeAreaInsets();
  const cardBg = glassFill(themeColors.surface.primary);
  const cardBorder = themeColors.border.subtle || glassHairline(themeColors);
  const hairline = glassHairline(themeColors);

  return (
    <View style={styles.page} {...SKELETON_SCREEN}>
      <View style={styles.scroll} {...SKELETON_HIDDEN}>
        {/* styles.postContainer */}
        <View
          style={[
            styles.card,
            styles.postCard,
            { backgroundColor: cardBg, borderColor: cardBorder, shadowOpacity: isDarkMode ? 0 : 0.06 },
          ]}
        >
          <View style={styles.authorSection}>
            <SkeletonCircle size={44} />
            <View style={styles.authorInfo}>
              <SkeletonText width={148} fontSize={15.5} style={styles.authorName} />
              <SkeletonText width={92} fontSize={13} />
            </View>
            {/* styles.moreButton: 24 px icon with 9 px padding */}
            <SkeletonBlock width={42} height={42} borderRadius={14} />
          </View>

          <View style={styles.contentSection}>
            <SkeletonText width="94%" lastWidth="62%" lines={2} fontSize={16.5} lineHeight={25} />
          </View>

          <View style={styles.attachment}>
            <View style={styles.media}>
              <SkeletonBlock fill borderRadius={0} />
            </View>
          </View>

          <View style={[styles.countsRow, { borderTopColor: cardBorder }]}>
            <View style={styles.countsLeft}>
              <SkeletonCircle size={18} />
              <SkeletonCircle size={18} style={styles.reactOverlap} />
              <SkeletonText width={24} fontSize={14} style={styles.countText} />
            </View>
            <View style={styles.countsRight}>
              <SkeletonText width={30} fontSize={14} />
              <SkeletonText width={30} fontSize={14} />
            </View>
          </View>

          <View style={[styles.actions, { borderTopColor: hairline }]}>
            {[40, 68, 44].map((labelWidth, slot) => (
              <View key={slot} style={styles.action}>
                <SkeletonCircle size={18} />
                <SkeletonText width={labelWidth} fontSize={14.4} style={styles.actionLabel} />
              </View>
            ))}
          </View>
        </View>

        {/* styles.commentsSection */}
        <View
          style={[
            styles.card,
            styles.commentsCard,
            { backgroundColor: cardBg, borderColor: cardBorder, borderTopColor: hairline },
          ]}
        >
          <View style={[styles.commentsHeader, { borderBottomColor: hairline }]}>
            <SkeletonText width={96} fontSize={17} />
            <SkeletonText width={74} fontSize={13} />
          </View>
          <View style={styles.commentsBody}>
            <CommentBone nameWidth={96} lineWidth={184} />
            <CommentBone nameWidth={74} lineWidth={132} />
            <CommentBone nameWidth={88} lineWidth={164} />
          </View>
        </View>
      </View>

      {/* styles.commentInput */}
      <View
        {...SKELETON_HIDDEN}
        style={[
          styles.composer,
          { borderTopColor: hairline, backgroundColor: cardBg, marginBottom: insets.bottom },
        ]}
      >
        <SkeletonCircle size={36} />
        <SkeletonBlock width="auto" height={40} borderRadius={18} style={styles.composerField} />
        <View style={styles.composerButton}>
          <SkeletonCircle size={20} />
        </View>
        <View style={styles.composerButton}>
          <SkeletonCircle size={20} />
        </View>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  page: {
    flex: 1,
  },
  scroll: {
    flex: 1,
    overflow: 'hidden',
  },
  card: {
    marginHorizontal: 12,
    borderRadius: 20,
    overflow: 'hidden',
    borderWidth: 1,
  },
  postCard: {
    marginTop: 12,
    marginBottom: 8,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowRadius: 12,
    elevation: 2,
  },
  // styles.authorSection
  authorSection: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 15,
  },
  authorInfo: {
    flex: 1,
    marginLeft: 12,
  },
  authorName: {
    marginBottom: 2,
  },
  // styles.contentSection + postContent
  contentSection: {
    paddingHorizontal: 16,
    paddingBottom: 26,
  },
  // styles.attachmentContainer + postImage
  attachment: {
    marginTop: 2,
    marginBottom: 4,
  },
  media: {
    width: '100%',
    aspectRatio: 1.05,
  },
  // styles.webCountsRow
  countsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 11,
    minHeight: 40,
    borderTopWidth: 1,
  },
  countsLeft: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  reactOverlap: {
    marginLeft: -5,
  },
  countText: {
    marginLeft: 8,
  },
  countsRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 16,
  },
  // styles.actionButtons + actionButton
  actions: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 10,
    paddingVertical: 8,
    gap: 4,
    borderTopWidth: 1,
  },
  action: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 10,
    paddingHorizontal: 10,
  },
  actionLabel: {
    marginLeft: 5,
  },
  commentsCard: {
    marginTop: 8,
    marginBottom: 12,
  },
  // styles.commentsHeader
  commentsHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 15,
    borderBottomWidth: 1,
  },
  commentsBody: {
    paddingHorizontal: 16,
    paddingTop: 14,
    paddingBottom: 8,
  },
  // styles.fbCommentRow
  commentRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    marginBottom: 12,
  },
  commentInfo: {
    flex: 1,
    minWidth: 0,
    alignItems: 'flex-start',
  },
  // styles.fbNameComment
  commentBubble: {
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderRadius: 18,
    maxWidth: '100%',
  },
  commentName: {
    marginBottom: 2,
  },
  // styles.fbCommentReact
  commentMeta: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginTop: 4,
    paddingHorizontal: 2,
  },
  // styles.commentInput + inputContainer + sendButton
  composer: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderTopWidth: 1,
  },
  composerField: {
    flex: 1,
    marginLeft: 10,
  },
  composerButton: {
    padding: 8,
    marginLeft: 8,
  },
});

export default SinglePostSkeleton;
