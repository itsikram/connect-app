import React from 'react';
import { View, StyleSheet, useWindowDimensions } from 'react-native';
import { useTheme } from '../../contexts/ThemeContext';
import {
    SKELETON_HIDDEN,
    SKELETON_SCREEN,
    SkeletonBlock,
    SkeletonCircle,
    SkeletonText,
    textLineHeight,
} from './Skeleton';
import { glassFill, glassHairline } from '../../theme/glass';
import GlassBackground from '../glass/GlassBackground';

type ProfileSkeletonProps = {
    /** The screen draws its own back bar (ConnectProfile without the app header). */
    showBackHeader?: boolean;
    /** My own profile: bio has an "Edit Bio" button and the tab row a menu button. */
    own?: boolean;
};

// The numbers below are the ones in screens/MyProfile.tsx and
// screens/ConnectProfile.tsx (the two share one layout).

const ABOUT_WIDTHS = ['72%', '54%', '64%', '46%', '58%'] as const;

export const ProfileAboutSkeleton = () => {
    const { colors } = useTheme();
    return (
        <View
            {...SKELETON_HIDDEN}
            style={[
                styles.detailsCard,
                {
                    backgroundColor: glassFill(colors.surface.secondary),
                    borderColor: glassHairline(colors),
                },
            ]}
        >
            {ABOUT_WIDTHS.map((lineWidth, idx) => (
                <View key={idx} style={styles.detailsItem}>
                    <SkeletonCircle size={20} />
                    <View style={styles.detailsText}>
                        <SkeletonText width={lineWidth} fontSize={14} />
                    </View>
                </View>
            ))}
        </View>
    );
};

const CONNECT_NAME_WIDTHS = ['66%', '52%', '74%', '58%'] as const;

export const ProfileConnectsSkeleton = ({
    count = 4,
    showAction = false,
}: {
    count?: number;
    /** My own profile shows a Disconnect button under each name. */
    showAction?: boolean;
}) => {
    const { colors } = useTheme();
    return (
        <View style={styles.connectsGrid} {...SKELETON_HIDDEN}>
            {Array.from({ length: count }).map((_, idx) => (
                <View
                    key={idx}
                    style={[
                        styles.connectItem,
                        {
                            backgroundColor: glassFill(colors.surface.secondary),
                            borderColor: glassHairline(colors),
                        },
                    ]}
                >
                    <SkeletonCircle size={64} style={styles.connectAvatar} />
                    <SkeletonText
                        width={CONNECT_NAME_WIDTHS[idx % CONNECT_NAME_WIDTHS.length]}
                        fontSize={14}
                        align="center"
                    />
                    {showAction ? (
                        <SkeletonBlock width="100%" height={34} borderRadius={6} style={styles.connectAction} />
                    ) : null}
                </View>
            ))}
        </View>
    );
};

export const ProfileMediaSkeleton = ({
    count = 2,
    variant = 'image',
}: {
    count?: number;
    /** 'image': square photo card. 'video': 16:9 preview with a caption row. */
    variant?: 'image' | 'video';
}) => {
    const { colors } = useTheme();
    return (
        <View {...SKELETON_HIDDEN}>
            {Array.from({ length: count }).map((_, idx) => (
                <View
                    key={idx}
                    style={[
                        styles.mediaCard,
                        {
                            backgroundColor: glassFill(colors.surface.secondary),
                            borderColor: glassHairline(colors),
                        },
                    ]}
                >
                    <View style={variant === 'video' ? styles.videoPreview : styles.mediaImage}>
                        <SkeletonBlock fill borderRadius={0} />
                    </View>
                    {variant === 'video' ? (
                        <View style={styles.videoFooter}>
                            <View style={styles.videoCaption}>
                                <SkeletonText width={idx % 2 === 0 ? '62%' : '48%'} fontSize={14} />
                            </View>
                            <SkeletonCircle size={22} />
                        </View>
                    ) : null}
                </View>
            ))}
        </View>
    );
};

const TAB_WIDTHS = [40, 37, 62, 48, 46];

const ProfileSkeleton = ({ showBackHeader = false, own = false }: ProfileSkeletonProps) => {
    const { colors } = useTheme();
    const { width } = useWindowDimensions();
    const isSmall = width < 380;
    const avatarSize = isSmall ? 120 : 170;
    const coverHeight = isSmall ? 240 : 280;
    const infoOverlap = -Math.round(avatarSize / 3);
    const nameSize = isSmall ? 20 : 22;

    return (
        <GlassBackground>
            <View style={styles.page} {...SKELETON_SCREEN}>
                <View {...SKELETON_HIDDEN}>
                    {showBackHeader && (
                        <View style={[styles.backHeader, { borderBottomColor: glassHairline(colors) }]}>
                            <View style={styles.backButton}>
                                <SkeletonCircle size={24} />
                            </View>
                            <View style={styles.backTitle}>
                                <SkeletonText width={64} fontSize={18} align="center" />
                            </View>
                        </View>
                    )}

                    <View style={[styles.header, { backgroundColor: glassFill(colors.surface.header) }]}>
                        <View style={[styles.cover, { height: coverHeight }]}>
                            <SkeletonBlock fill borderRadius={0} />
                        </View>

                        <View
                            style={[
                                styles.info,
                                { marginTop: infoOverlap, borderBottomColor: glassHairline(colors) },
                            ]}
                        >
                            <View style={[styles.avatarSection, { height: avatarSize, width: avatarSize }]}>
                                <View
                                    style={[
                                        styles.avatarWrapper,
                                        {
                                            height: avatarSize,
                                            width: avatarSize,
                                            borderRadius: avatarSize / 2,
                                            borderColor: colors.gray[400],
                                            // Solid, so the cover's shimmer doesn't show through the picture.
                                            backgroundColor: colors.surface.secondary,
                                        },
                                    ]}
                                >
                                    <SkeletonBlock fill borderRadius={0} />
                                </View>
                            </View>

                            <View style={styles.nameBlock}>
                                <SkeletonText width={176} fontSize={nameSize} align="center" />
                                <View style={styles.followStats}>
                                    <SkeletonText width={78} fontSize={14} style={styles.followStat} />
                                    <SkeletonText width={78} fontSize={14} style={styles.followStat} />
                                </View>
                            </View>

                            <View
                                style={[
                                    styles.bioSection,
                                    {
                                        backgroundColor: glassFill(colors.surface.secondary),
                                        borderColor: glassHairline(colors),
                                    },
                                ]}
                            >
                                <View style={styles.bioText}>
                                    <SkeletonText
                                        width="88%"
                                        lastWidth="56%"
                                        lines={2}
                                        fontSize={14}
                                        lineHeight={20}
                                        align="center"
                                    />
                                </View>
                                {own ? (
                                    <SkeletonBlock
                                        width={88}
                                        height={12 + textLineHeight(12)}
                                        borderRadius={6}
                                        style={styles.editBio}
                                    />
                                ) : null}
                            </View>

                            <View style={styles.buttons}>
                                <SkeletonBlock
                                    width={own ? 128 : 104}
                                    height={12 + textLineHeight(14)}
                                    borderRadius={6}
                                    style={styles.button}
                                />
                                <SkeletonBlock
                                    width={own ? 118 : 110}
                                    height={12 + textLineHeight(14)}
                                    borderRadius={6}
                                    style={styles.button}
                                />
                            </View>
                        </View>

                        <View style={styles.tabRow}>
                            <View style={styles.tabs}>
                                {TAB_WIDTHS.map((tabWidth, idx) => (
                                    <View
                                        key={idx}
                                        style={[
                                            styles.tabItem,
                                            idx === 0 && [
                                                styles.activeTabItem,
                                                { backgroundColor: glassFill(colors.surface.secondary) },
                                            ],
                                        ]}
                                    >
                                        <SkeletonText width={tabWidth} fontSize={14} />
                                    </View>
                                ))}
                            </View>
                            {own ? (
                                <View style={styles.optionsMenu}>
                                    <SkeletonBlock width={38} height={38} borderRadius={6} />
                                </View>
                            ) : null}
                        </View>
                    </View>

                    <View style={styles.content}>
                        <ProfileAboutSkeleton />
                    </View>
                </View>
            </View>
        </GlassBackground>
    );
};

const styles = StyleSheet.create({
    page: {
        flex: 1,
    },
    // ConnectProfile styles.header / backButton / headerTitle
    backHeader: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: 16,
        paddingVertical: 12,
        borderBottomWidth: 1,
    },
    backButton: {
        padding: 8,
        marginRight: 12,
    },
    backTitle: {
        flex: 1,
        alignItems: 'center',
    },
    // styles.profileHeader
    header: {
        marginBottom: 15,
    },
    // styles.coverContainer
    cover: {
        width: '100%',
        overflow: 'hidden',
        borderBottomLeftRadius: 10,
        borderBottomRightRadius: 10,
    },
    // styles.profileInfoContainer
    info: {
        width: '94%',
        alignSelf: 'center',
        alignItems: 'center',
        borderBottomWidth: 1,
        paddingBottom: 20,
    },
    // styles.profilePicSection
    avatarSection: {
        alignItems: 'center',
        justifyContent: 'center',
    },
    // styles.avatarWrapper
    avatarWrapper: {
        overflow: 'hidden',
        borderWidth: 3.5,
        marginBottom: 20,
    },
    // styles.profileNameBlock
    nameBlock: {
        width: '100%',
        alignItems: 'center',
        marginTop: 10,
    },
    // styles.followStats + connectsCount/followStat
    followStats: {
        flexDirection: 'row',
        justifyContent: 'center',
        marginTop: 4,
    },
    followStat: {
        marginTop: 4,
        marginHorizontal: 6,
    },
    // styles.bioSection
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
    // styles.bioText
    bioText: {
        marginBottom: 8,
    },
    // styles.editBioButton
    editBio: {
        alignSelf: 'center',
    },
    // styles.profileButtons + button
    buttons: {
        flexDirection: 'row',
        alignItems: 'center',
        marginTop: 10,
    },
    button: {
        marginLeft: 6,
    },
    // styles.tabRow + tabNavigator + tabItem
    tabRow: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: 12,
    },
    tabs: {
        flex: 1,
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: 12,
        paddingBottom: 8,
        paddingTop: 2,
        overflow: 'hidden',
    },
    tabItem: {
        paddingVertical: 10,
        paddingHorizontal: 12,
        marginRight: 6,
        borderRadius: 6,
    },
    activeTabItem: {
        borderRadius: 10,
    },
    optionsMenu: {
        marginLeft: 'auto',
    },
    // styles.profileContentContainer
    content: {
        padding: 8,
    },
    // styles.detailsCard + detailsItem
    detailsCard: {
        borderRadius: 10,
        padding: 16,
        borderWidth: 1,
        gap: 12,
    },
    detailsItem: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 10,
    },
    detailsText: {
        flex: 1,
    },
    // styles.connectsGrid + connectItem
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
    },
    connectAvatar: {
        marginBottom: 8,
    },
    connectAction: {
        marginTop: 10,
    },
    // styles.mediaCard / profileVideoCard
    mediaCard: {
        borderRadius: 10,
        borderWidth: 1,
        overflow: 'hidden',
        marginBottom: 12,
    },
    mediaImage: {
        width: '100%',
        aspectRatio: 1,
    },
    videoPreview: {
        width: '100%',
        aspectRatio: 16 / 9,
    },
    // styles.profileVideoFooter
    videoFooter: {
        minHeight: 52,
        paddingHorizontal: 12,
        paddingVertical: 8,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: 10,
    },
    videoCaption: {
        flex: 1,
    },
});

export default ProfileSkeleton;
