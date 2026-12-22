import React from 'react';
import { StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
    SKELETON_HIDDEN,
    SKELETON_SCREEN,
    SkeletonBlock,
    SkeletonCircle,
    SkeletonText,
    textLineHeight,
} from './Skeleton';
import { useTheme } from '../../contexts/ThemeContext';
import type { ChatThemeColors } from '../../utils/chatThemes';

// Every number in this file is the matching one in screens/SingleMessage.tsx
// (chat header, renderMessage, composer), so nothing moves when the real
// conversation replaces the placeholder.

const BUBBLE_WIDTHS = [170, 110, 150, 90, 130, 160, 100, 140];
const SENT_PATTERN = [false, false, true, false, true, true, false, true];
const ATTACH_PATTERN = [false, false, false, false, true, false, false, false];
const REPLY_PATTERN = [false, false, true, false, false, false, false, false];

type SkeletonColors = Partial<ChatThemeColors>;

const useChatSkeletonColors = (theme?: SkeletonColors) => {
    const { colors: themeColors } = useTheme();
    return {
        sentBg: theme?.sentBg || themeColors.surface.secondary,
        recvBg: theme?.recvBg || themeColors.surface.secondary,
        sentBorder: theme?.sentBorder || 'transparent',
        recvBorder: theme?.recvBorder || 'transparent',
        headerBg: theme?.headerBg || themeColors.surface.header,
        footerBg: theme?.footerBg || themeColors.surface.primary,
        overlay: theme?.overlay || 'transparent',
    };
};

export const ChatHeaderSkeleton: React.FC<{ theme?: SkeletonColors }> = ({ theme }) => {
    const colors = useChatSkeletonColors(theme);
    const insets = useSafeAreaInsets();
    return (
        <View
            {...SKELETON_HIDDEN}
            style={{
                flexDirection: 'row',
                alignItems: 'center',
                paddingHorizontal: 16,
                paddingBottom: 8,
                paddingTop: Math.max(insets.top, 8) + 10,
                backgroundColor: colors.headerBg,
                borderBottomWidth: 1,
                borderBottomColor: colors.sentBorder,
            }}
        >
            {/* back arrow */}
            <SkeletonCircle size={22} style={{ marginRight: 5 }} />
            <View style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <SkeletonCircle size={35} />
                <View style={{ flex: 1 }}>
                    <SkeletonText width="52%" fontSize={16} />
                    <SkeletonText width="34%" fontSize={12} style={{ marginTop: 1 }} />
                </View>
            </View>
            {/* call, shared media, menu */}
            <SkeletonCircle size={35} style={{ marginLeft: 5 }} />
            <SkeletonCircle size={35} style={{ marginLeft: 5 }} />
            <SkeletonCircle size={35} style={{ marginLeft: 5 }} />
        </View>
    );
};

const ChatBubbleSkeletonRow: React.FC<{ index: number; theme?: SkeletonColors }> = ({ index, theme }) => {
    const colors = useChatSkeletonColors(theme);
    const isSent = SENT_PATTERN[index % SENT_PATTERN.length];
    const primaryWidth = BUBBLE_WIDTHS[index % BUBBLE_WIDTHS.length];
    const hasSecondLine = index % 3 === 1;
    const hasAttachment = ATTACH_PATTERN[index % ATTACH_PATTERN.length];
    const hasReply = REPLY_PATTERN[index % REPLY_PATTERN.length];

    // Only received messages have a picture beside them (28 px).
    const avatar = (
        <View style={{ width: 28, marginRight: 6, marginBottom: 1 }}>
            <SkeletonCircle size={28} />
        </View>
    );

    // A photo on its own is shown without a bubble around it.
    if (hasAttachment) {
        return (
            <View
                style={{
                    marginTop: 8,
                    marginHorizontal: 10,
                    flexDirection: 'row',
                    alignItems: 'flex-end',
                    justifyContent: isSent ? 'flex-end' : 'flex-start',
                }}
            >
                {!isSent && avatar}
                <View style={{ maxWidth: '80%', alignItems: isSent ? 'flex-end' : 'flex-start' }}>
                    {/* MessageImage: 220 x 220, radius 18 */}
                    <SkeletonBlock width={220} height={220} borderRadius={18} />
                </View>
            </View>
        );
    }

    return (
        <View
            style={{
                marginTop: 8,
                marginHorizontal: 10,
                flexDirection: 'row',
                alignItems: 'flex-end',
                justifyContent: isSent ? 'flex-end' : 'flex-start',
            }}
        >
            {!isSent && avatar}
            <View style={{ maxWidth: '80%', alignItems: isSent ? 'flex-end' : 'flex-start' }}>
                <View
                    style={{
                        backgroundColor: isSent ? colors.sentBg : colors.recvBg,
                        paddingHorizontal: 13,
                        paddingVertical: 8,
                        borderRadius: 20,
                        borderWidth: StyleSheet.hairlineWidth,
                        borderColor: isSent ? colors.sentBorder : colors.recvBorder,
                    }}
                >
                    {hasReply ? (
                        <View
                            style={{
                                marginBottom: 8,
                                paddingVertical: 8,
                                paddingHorizontal: 10,
                                borderLeftWidth: 3,
                                borderLeftColor: 'rgba(127,140,150,0.45)',
                                backgroundColor: 'rgba(127,140,150,0.14)',
                                borderRadius: 8,
                            }}
                        >
                            <SkeletonText width={64} fontSize={11} style={{ marginBottom: 2 }} />
                            <SkeletonText width={Math.max(88, Math.round(primaryWidth * 0.7))} fontSize={12} />
                        </View>
                    ) : null}
                    <SkeletonText
                        width={primaryWidth}
                        lastWidth={Math.round(primaryWidth * 0.55)}
                        lines={hasSecondLine ? 2 : 1}
                        fontSize={15}
                        lineHeight={20}
                        style={{ alignSelf: 'flex-start', width: primaryWidth }}
                    />
                    <View
                        style={{
                            flexDirection: 'row',
                            alignItems: 'center',
                            justifyContent: 'flex-end',
                            marginTop: 3,
                            gap: 4,
                            // 10.5 px time text; a sent message adds the 14 px tick
                            height: isSent ? 14 : textLineHeight(10.5),
                        }}
                    >
                        <SkeletonBlock width={38} height={7} borderRadius={4} />
                        {isSent ? <SkeletonCircle size={10} /> : null}
                    </View>
                </View>
            </View>
        </View>
    );
};

export const ChatBubblesSkeleton: React.FC<{
    count?: number;
    theme?: SkeletonColors;
    /** Kept for older callers; the placeholder never scrolls. */
    scrollable?: boolean;
}> = ({
    count = 14,
    theme,
    scrollable = true,
}) => {
    const rows = Array.from({ length: count }).map((_, idx) => (
        <ChatBubbleSkeletonRow key={idx} index={idx} theme={theme} />
    ));

    if (!scrollable) {
        return (
            <View style={{ paddingVertical: 8 }} {...SKELETON_HIDDEN}>
                {rows}
            </View>
        );
    }

    // Like the real list: 8 px above and below, newest message at the bottom.
    // Rows that don't fit are cut off at the top, as in an open chat.
    return (
        <View
            {...SKELETON_SCREEN}
            style={{ flex: 1, overflow: 'hidden', justifyContent: 'flex-end', paddingBottom: 8 }}
        >
            <View {...SKELETON_HIDDEN}>{rows}</View>
        </View>
    );
};

export const ChatComposerSkeleton: React.FC<{ theme?: SkeletonColors }> = ({ theme }) => {
    const colors = useChatSkeletonColors(theme);
    const iconButton = {
        width: 38,
        height: 38,
        borderRadius: 19,
        backgroundColor: colors.recvBg,
        borderWidth: 1,
        borderColor: colors.recvBorder,
        overflow: 'hidden' as const,
    };
    return (
        <View
            {...SKELETON_HIDDEN}
            style={{
                backgroundColor: colors.footerBg,
                borderTopWidth: 1,
                borderTopColor: colors.sentBorder,
                paddingHorizontal: 12,
                paddingTop: 8,
                paddingBottom: 10,
            }}
        >
            <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                {/* attach */}
                <View style={[iconButton, { marginRight: 8 }]}>
                    <SkeletonBlock fill borderRadius={0} />
                </View>
                {/* message field: 40 px input inside a 1 px border */}
                <View
                    style={{
                        flex: 1,
                        height: 42,
                        marginRight: 8,
                        borderRadius: 20,
                        borderWidth: 1,
                        borderColor: colors.recvBorder,
                        backgroundColor: colors.recvBg,
                        overflow: 'hidden',
                    }}
                >
                    <SkeletonBlock fill borderRadius={0} />
                </View>
                {/* microphone, quick react */}
                <View style={iconButton}>
                    <SkeletonBlock fill borderRadius={0} />
                </View>
                <View style={[iconButton, { marginLeft: 8 }]}>
                    <SkeletonBlock fill borderRadius={0} />
                </View>
            </View>
        </View>
    );
};

export const ChatPageSkeleton: React.FC<{
    count?: number;
    theme?: SkeletonColors;
    showHeader?: boolean;
    showComposer?: boolean;
}> = ({ count = 14, theme, showHeader = true, showComposer = true }) => {
    const insets = useSafeAreaInsets();
    const colors = useChatSkeletonColors(theme);
    return (
        <View style={{ flex: 1, backgroundColor: theme?.overlay || 'transparent' }}>
            {showHeader ? <ChatHeaderSkeleton theme={theme} /> : null}
            <ChatBubblesSkeleton count={count} theme={theme} />
            {showComposer ? (
                <View style={{ paddingBottom: insets.bottom, backgroundColor: colors.footerBg }}>
                    <ChatComposerSkeleton theme={theme} />
                </View>
            ) : null}
        </View>
    );
};

export const MessageListSkeleton: React.FC<{ count?: number }> = ({ count = 12 }) => {
    return <ChatBubblesSkeleton count={count} />;
};
