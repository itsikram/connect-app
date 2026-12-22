import React from 'react';
import { StyleSheet, View } from 'react-native';
import { SKELETON_HIDDEN, SKELETON_SCREEN, SkeletonCircle, SkeletonText } from './Skeleton';
import { useTheme } from '../../contexts/ThemeContext';
import { glassHairline } from '../../theme/glass';

interface ListItemSkeletonProps {
    count?: number;
}

const NAME_WIDTHS = ['46%', '58%', '38%', '52%', '64%', '42%'] as const;
const PREVIEW_WIDTHS = ['82%', '64%', '90%', '56%', '74%', '68%'] as const;

/**
 * Stands in for the conversation rows of the Messages screen
 * (ConversationRow in screens/Message.tsx): 54 px picture, 76 px row,
 * hairline between rows.
 */
const ListItemSkeleton: React.FC<ListItemSkeletonProps> = ({ count = 9 }) => {
    const { colors: themeColors } = useTheme();

    return (
        <View {...SKELETON_SCREEN}>
            <View {...SKELETON_HIDDEN}>
                {Array.from({ length: count }).map((_, idx) => (
                    <View key={idx} style={styles.row}>
                        <SkeletonCircle size={54} />
                        <View
                            style={[
                                styles.body,
                                idx < count - 1 && {
                                    borderBottomWidth: StyleSheet.hairlineWidth,
                                    borderBottomColor: glassHairline(themeColors),
                                },
                            ]}
                        >
                            <View style={styles.top}>
                                <View style={styles.name}>
                                    <SkeletonText width={NAME_WIDTHS[idx % NAME_WIDTHS.length]} fontSize={16} />
                                </View>
                                <SkeletonText width={26} fontSize={12} />
                            </View>
                            <View style={styles.bottom}>
                                <SkeletonText
                                    width={PREVIEW_WIDTHS[idx % PREVIEW_WIDTHS.length]}
                                    fontSize={14}
                                    lineHeight={18}
                                />
                            </View>
                        </View>
                    </View>
                ))}
            </View>
        </View>
    );
};

const styles = StyleSheet.create({
    // styles.conversationRow
    row: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingLeft: 16,
        paddingRight: 8,
        minHeight: 76,
    },
    // styles.conversationBody
    body: {
        flex: 1,
        marginLeft: 12,
        paddingVertical: 12,
        paddingRight: 8,
        minHeight: 76,
        justifyContent: 'center',
    },
    // styles.conversationTop
    top: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: 10,
    },
    name: {
        flex: 1,
    },
    // styles.conversationBottom
    bottom: {
        marginTop: 3,
    },
});

export default ListItemSkeleton;
