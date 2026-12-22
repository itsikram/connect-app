import React from 'react';
import { Dimensions, View, StyleSheet } from 'react-native';
import { SKELETON_HIDDEN, SkeletonBlock, SkeletonCircle, SkeletonText } from './Skeleton';
import { useFeedTokens } from '../../theme/feedTokens';
import { GLASS_RADIUS, GLASS_SIZE } from '../../theme/glass';

interface PostSkeletonProps {
    count?: number;
}

// Post.tsx: Math.min(POST_IMAGE_MAX_HEIGHT, CARD_WIDTH), the box a photo keeps until its size is known.
const MEDIA_HEIGHT = Math.min(620, Dimensions.get('window').width - GLASS_SIZE.tabBarSide * 2);
// Post.tsx: CARD_PADDING
const CARD_PADDING = 14;

// Name / caption widths, varied by card so a list doesn't look stamped.
const NAME_WIDTHS = [132, 108, 148];
const CAPTION_LAST = ['58%', '74%', '42%'] as const;

/**
 * Stands in for one feed post. Every number here is the matching one in
 * components/Post.tsx (styles.postContainer, header, caption, footer…), so
 * the card has the size of a real post with one photo while it loads.
 */
export const PostCardSkeleton: React.FC<{ index?: number }> = ({ index = 0 }) => {
    const feed = useFeedTokens();
    return (
        <View
            {...SKELETON_HIDDEN}
            style={[
                styles.card,
                {
                    backgroundColor: feed.postBg,
                    borderColor: feed.postBorder,
                    shadowOpacity: feed.shadowOpacity,
                },
            ]}
        >
            <View style={styles.header}>
                <View style={styles.authorRow}>
                    <SkeletonCircle size={40} />
                    <View style={styles.headerInfo}>
                        <SkeletonText width={NAME_WIDTHS[index % NAME_WIDTHS.length]} fontSize={15} lineHeight={20} />
                        <SkeletonText width={74} fontSize={12.5} lineHeight={16} style={styles.time} />
                    </View>
                    <View style={styles.headerRight}>
                        <View style={styles.headerIconBtn}>
                            <SkeletonCircle size={22} />
                        </View>
                        <View style={styles.headerIconBtn}>
                            <SkeletonCircle size={22} />
                        </View>
                    </View>
                </View>
            </View>

            <View style={styles.caption}>
                <SkeletonText
                    width="94%"
                    lastWidth={CAPTION_LAST[index % CAPTION_LAST.length]}
                    lines={2}
                    fontSize={15}
                    lineHeight={21.5}
                />
            </View>

            <View style={[styles.media, { backgroundColor: feed.mediaBg }]}>
                <SkeletonBlock fill borderRadius={0} />
            </View>

            <View style={styles.footer}>
                <View style={[styles.countsRow, { borderBottomColor: feed.postDivider }]}>
                    <View style={styles.countsLeft}>
                        <View style={styles.reactStack}>
                            <SkeletonCircle size={20} />
                            <SkeletonCircle size={20} style={styles.reactOverlap} />
                        </View>
                        <SkeletonText width={22} fontSize={13} />
                    </View>
                    <SkeletonText width={78} fontSize={13} />
                </View>

                <View style={[styles.actionBar, { borderBottomColor: feed.postDivider }]}>
                    {[52, 68, 44].map((labelWidth, slot) => (
                        <View key={slot} style={styles.actionItem}>
                            <SkeletonCircle size={18} />
                            <SkeletonText width={labelWidth} fontSize={14.4} style={styles.actionLabel} />
                        </View>
                    ))}
                </View>

                <View style={styles.composer}>
                    <SkeletonCircle size={32} />
                    <SkeletonBlock
                        width="auto"
                        height={40}
                        borderRadius={22}
                        style={[styles.composerField, { borderColor: feed.postBorder }]}
                    />
                </View>
            </View>
        </View>
    );
};

const PostSkeleton: React.FC<PostSkeletonProps> = ({ count = 3 }) => {
    return (
        <View>
            {Array.from({ length: count }).map((_, idx) => (
                <PostCardSkeleton key={idx} index={idx} />
            ))}
        </View>
    );
};

const styles = StyleSheet.create({
    // styles.postContainer
    card: {
        borderRadius: GLASS_RADIUS.feedCard,
        marginBottom: 12,
        borderWidth: StyleSheet.hairlineWidth,
        shadowColor: '#000',
        shadowOffset: { width: 0, height: 8 },
        shadowRadius: 24,
        elevation: 2,
    },
    // styles.header
    header: {
        paddingTop: 12,
        paddingHorizontal: CARD_PADDING,
        paddingBottom: 10,
    },
    authorRow: {
        flexDirection: 'row',
        alignItems: 'flex-start',
    },
    headerInfo: {
        flex: 1,
        marginLeft: 10,
        minWidth: 0,
        minHeight: 40,
        justifyContent: 'center',
    },
    time: {
        marginTop: 2,
    },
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
        alignItems: 'center',
        justifyContent: 'center',
    },
    // styles.captionBlock
    caption: {
        paddingHorizontal: CARD_PADDING,
        paddingBottom: 10,
    },
    media: {
        width: '100%',
        height: MEDIA_HEIGHT,
        overflow: 'hidden',
    },
    // styles.footer
    footer: {
        paddingHorizontal: CARD_PADDING,
        paddingBottom: 12,
    },
    // styles.countsRow
    countsRow: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        paddingVertical: 5,
        borderBottomWidth: 1,
        minHeight: 41,
    },
    countsLeft: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
    },
    // PlacedReactIcons: the reaction pile is 30 high, which makes the row 41
    reactStack: {
        flexDirection: 'row',
        alignItems: 'center',
        height: 30,
    },
    reactOverlap: {
        marginLeft: -6,
    },
    // styles.actionBar + actionButton/actionBarItem
    actionBar: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        paddingVertical: 4,
        borderBottomWidth: 1,
        gap: 8,
    },
    actionItem: {
        flex: 1,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        paddingHorizontal: 8,
        minHeight: 38,
    },
    actionLabel: {
        marginLeft: 5,
    },
    // styles.commentBoxContainer + commentInputRow
    composer: {
        paddingTop: 12,
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
    },
    composerField: {
        flex: 1,
        borderWidth: 1,
    },
});

export default PostSkeleton;
