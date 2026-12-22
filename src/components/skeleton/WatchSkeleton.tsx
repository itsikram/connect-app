import React, { useState } from 'react';
import { StatusBar, StyleSheet, View, useWindowDimensions } from 'react-native';
import {
  SKELETON_HIDDEN,
  SKELETON_SCREEN,
  SkeletonBlock,
  SkeletonCircle,
  SkeletonText,
} from './Skeleton';
import { fitWatchContainSize, useWatchTokens } from '../../theme/watchTokens';

type WatchSkeletonProps = {
  showBack?: boolean;
  height?: number;
  variant?: 'feed' | 'page';
};

/** Stands in for screens/SingleWatch.tsx: header, video card, comments, composer. */
const WatchPageSkeleton: React.FC<{ showBack?: boolean }> = ({ showBack }) => {
  const t = useWatchTokens();
  const { width } = useWindowDimensions();
  // Same box the real player takes before the video's size is known.
  const playerMaxH = Math.min(420, Math.round(width * 0.72));
  const playerH = fitWatchContainSize(0, 0, width - 2, playerMaxH).height;

  return (
    <View style={[pageStyles.page, { backgroundColor: t.pageBg }]} {...SKELETON_SCREEN}>
      <StatusBar barStyle={t.statusBar} />
      {showBack ? (
        <View
          {...SKELETON_HIDDEN}
          style={[pageStyles.header, { borderBottomColor: t.border, backgroundColor: t.pageBg }]}
        >
          <View style={pageStyles.headerBtn}>
            <SkeletonCircle size={24} />
          </View>
          <View style={pageStyles.headerTitle}>
            <SkeletonText width={58} fontSize={18} align="center" />
          </View>
          <View style={pageStyles.headerBtn}>
            <SkeletonCircle size={22} />
          </View>
        </View>
      ) : null}

      <View style={pageStyles.scroll} {...SKELETON_HIDDEN}>
        <View style={[pageStyles.card, { backgroundColor: t.surface, borderColor: t.border }]}>
          <View style={pageStyles.authorRow}>
            <View style={pageStyles.authorLeft}>
              <SkeletonCircle size={44} />
              <View style={pageStyles.authorInfo}>
                <SkeletonText width={144} fontSize={16} />
                <SkeletonText width={72} fontSize={12} />
              </View>
            </View>
            {/* Follow: 12 px label with 6 px padding above and below */}
            <SkeletonBlock width={66} height={28} borderRadius={16} />
          </View>
          <View style={pageStyles.caption}>
            <SkeletonText width="92%" lastWidth="58%" lines={2} fontSize={15} lineHeight={22} />
          </View>
          <View style={[pageStyles.player, { height: playerH, backgroundColor: t.pageBg }]}>
            <SkeletonBlock fill borderRadius={0} />
          </View>
          <View style={pageStyles.stats}>
            <SkeletonText width={58} fontSize={13} />
            <SkeletonText width={132} fontSize={13} />
          </View>
          <View style={pageStyles.actions}>
            {[26, 56, 34, 60, 22].map((labelWidth, key) => (
              <View key={key} style={pageStyles.action}>
                <View style={[pageStyles.actionBtn, { backgroundColor: t.btnBg, borderColor: t.chipBorder }]}>
                  <SkeletonCircle size={20} />
                </View>
                <SkeletonText width={labelWidth} fontSize={12} align="center" style={pageStyles.actionLabel} />
              </View>
            ))}
          </View>
        </View>

        <View style={[pageStyles.card, pageStyles.commentsCard, { backgroundColor: t.surface, borderColor: t.border }]}>
          <View style={pageStyles.commentsTitle}>
            <SkeletonText width={118} fontSize={16} />
          </View>
          {[
            [92, '86%'],
            [70, '62%'],
            [84, '74%'],
          ].map(([nameWidth, lineWidth], key) => (
            <View key={key} style={pageStyles.commentRow}>
              <SkeletonCircle size={32} />
              <View style={[pageStyles.commentBubble, { backgroundColor: t.chipBg }]}>
                <SkeletonText width={nameWidth as number} fontSize={13} style={pageStyles.commentAuthor} />
                <SkeletonText width={lineWidth as `${number}%`} fontSize={14} lineHeight={20} />
                <SkeletonText width={48} fontSize={11} style={pageStyles.commentTime} />
              </View>
            </View>
          ))}
        </View>
      </View>

      <View
        {...SKELETON_HIDDEN}
        style={[pageStyles.composer, { backgroundColor: t.surface, borderTopColor: t.border }]}
      >
        <SkeletonCircle size={34} />
        <SkeletonBlock
          width="auto"
          height={40}
          borderRadius={20}
          style={[pageStyles.input, { borderColor: t.chipBorder }]}
        />
        <SkeletonCircle size={22} />
      </View>
    </View>
  );
};

/** Stands in for one full-height video of screens/Videos.tsx. */
const WatchFeedSkeleton: React.FC<{ showBack?: boolean; height?: number }> = ({ showBack, height }) => {
  const t = useWatchTokens();
  const { width, height: windowHeight } = useWindowDimensions();
  const [measured, setMeasured] = useState(0);
  const wellHeight = height || measured || windowHeight;
  // The box the real video takes before its size is known.
  const videoBox = fitWatchContainSize(0, 0, width, wellHeight);
  const fillStyle = height ? { height } : { flex: 1 };
  const actionLabelWidths = [40, 22, 22, 48, 30];

  return (
    <View
      {...SKELETON_SCREEN}
      style={[styles.item, fillStyle, { width, backgroundColor: t.pageBg }]}
      onLayout={event => {
        const next = Math.round(event.nativeEvent.layout.height);
        if (!height && next > 0 && next !== measured) setMeasured(next);
      }}
    >
      <StatusBar barStyle={t.statusBar} />

      <View style={[styles.videoWell, { width, height: wellHeight, backgroundColor: t.pageBg }]} {...SKELETON_HIDDEN}>
        <SkeletonBlock width={videoBox.width} height={videoBox.height} borderRadius={0} style={styles.video} />
        <View
          pointerEvents="none"
          style={[styles.pauseToggle, { backgroundColor: t.playBadgeBg, borderColor: t.chipBorder }]}
        >
          <SkeletonCircle size={18} />
        </View>
      </View>

      {showBack ? (
        <View style={styles.header} {...SKELETON_HIDDEN}>
          <SkeletonCircle size={40} />
          <View style={[styles.titleChip, { backgroundColor: t.metaBg, borderColor: t.chipBorder }]}>
            <SkeletonText width={72} fontSize={14} />
          </View>
        </View>
      ) : null}

      <View style={styles.actions} {...SKELETON_HIDDEN}>
        {actionLabelWidths.map((labelWidth, key) => (
          <View key={key} style={styles.action}>
            <View style={[styles.sideBtn, { backgroundColor: t.btnBg, borderColor: t.chipBorder }]}>
              <SkeletonCircle size={20} />
            </View>
            <SkeletonText width={labelWidth} fontSize={12} align="center" style={styles.count} />
          </View>
        ))}
      </View>

      <View style={[styles.meta, { backgroundColor: t.metaBg, borderColor: t.chipBorder }]} {...SKELETON_HIDDEN}>
        <View style={styles.authorRow}>
          <SkeletonCircle size={40} />
          <View style={styles.authorInfo}>
            <SkeletonText width={136} fontSize={16} />
          </View>
          {/* Follow: 12 px label with 6 px padding above and below */}
          <SkeletonBlock width={66} height={28} borderRadius={16} />
        </View>
        <SkeletonText width="94%" lastWidth="60%" lines={2} fontSize={14} />
      </View>
    </View>
  );
};

const WatchSkeleton: React.FC<WatchSkeletonProps> = ({ showBack = false, height, variant = 'feed' }) => {
  if (variant === 'page') {
    return <WatchPageSkeleton showBack={showBack} />;
  }
  return <WatchFeedSkeleton showBack={showBack} height={height} />;
};

// Same as the styles in screens/Videos.tsx.
const styles = StyleSheet.create({
  item: {
    justifyContent: 'center',
    alignItems: 'center',
    overflow: 'hidden',
  },
  videoWell: {
    alignSelf: 'center',
    justifyContent: 'center',
    alignItems: 'center',
    overflow: 'hidden',
  },
  video: {
    alignSelf: 'center',
    marginBottom: 120,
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
  header: {
    position: 'absolute',
    top: 16,
    left: 16,
    right: 16,
    zIndex: 15,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  titleChip: {
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  actions: {
    position: 'absolute',
    right: 5,
    top: 0,
    bottom: 150,
    justifyContent: 'center',
    alignItems: 'center',
    gap: 16,
    zIndex: 12,
  },
  action: {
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
  },
  count: {
    marginTop: 4,
  },
  meta: {
    position: 'absolute',
    left: '5%',
    width: '90%',
    bottom: 80,
    marginBottom: 25,
    zIndex: 12,
    borderRadius: 16,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  authorRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 8,
    gap: 10,
  },
  authorInfo: {
    flex: 1,
  },
});

// Same as the styles in screens/SingleWatch.tsx.
const pageStyles = StyleSheet.create({
  page: {
    flex: 1,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 8,
    paddingVertical: 8,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  headerBtn: {
    width: 40,
    height: 40,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitle: {
    flex: 1,
    alignItems: 'center',
  },
  scroll: {
    flex: 1,
    overflow: 'hidden',
    padding: 12,
  },
  card: {
    borderRadius: 16,
    borderWidth: 1,
    overflow: 'hidden',
    marginBottom: 12,
  },
  authorRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 14,
    paddingTop: 14,
    paddingBottom: 8,
    gap: 8,
  },
  authorLeft: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
  },
  authorInfo: {
    flex: 1,
    marginLeft: 10,
  },
  caption: {
    paddingHorizontal: 14,
    paddingBottom: 12,
  },
  player: {
    width: '100%',
    overflow: 'hidden',
  },
  stats: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  actions: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'flex-end',
    gap: 22,
    paddingBottom: 16,
    paddingTop: 4,
  },
  action: {
    alignItems: 'center',
    minWidth: 48,
  },
  actionBtn: {
    width: 48,
    height: 48,
    borderRadius: 24,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  actionLabel: {
    marginTop: 6,
  },
  commentsCard: {
    paddingBottom: 8,
  },
  commentsTitle: {
    paddingHorizontal: 14,
    paddingTop: 14,
    paddingBottom: 8,
  },
  commentRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    paddingHorizontal: 14,
    paddingVertical: 8,
    gap: 10,
  },
  commentBubble: {
    flex: 1,
    borderRadius: 14,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  commentAuthor: {
    marginBottom: 2,
  },
  commentTime: {
    marginTop: 4,
  },
  composer: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  input: {
    flex: 1,
    borderWidth: 1,
  },
});

export default WatchSkeleton;
