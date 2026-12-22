import React from 'react';
import { StyleSheet, View } from 'react-native';
import { SKELETON_HIDDEN, SkeletonBlock, SkeletonCircle, SkeletonText } from './Skeleton';
import { useTheme } from '../../contexts/ThemeContext';
import { GLASS } from '../../theme/glass';

interface ConnectCardSkeletonProps {
    count?: number;
    /** Buttons under the name: 2 for requests and suggestions, 1 for sent requests. */
    buttons?: 1 | 2;
}

const NAME_WIDTHS = ['72%', '58%', '80%', '64%'] as const;

/**
 * Stands in for the person cards of the Connects screen
 * (styles.connectGridItem in screens/Connects.tsx).
 */
const ConnectCardSkeleton: React.FC<ConnectCardSkeletonProps> = ({ count = 6, buttons = 2 }) => {
    const { isDarkMode } = useTheme();
    const cardBg = (isDarkMode ? GLASS.dark : GLASS.light).fallback.chip;

    return (
        <View style={styles.container} {...SKELETON_HIDDEN}>
            {Array.from({ length: count }).map((_, idx) => (
                <View key={idx} style={[styles.card, { backgroundColor: cardBg }]}>
                    <SkeletonCircle size={60} style={styles.avatar} />
                    <View style={styles.body}>
                        <View style={styles.name}>
                            <SkeletonText
                                width={NAME_WIDTHS[idx % NAME_WIDTHS.length]}
                                fontSize={16}
                                lineHeight={20}
                                align="center"
                            />
                        </View>
                        <View style={styles.buttonRow}>
                            {Array.from({ length: buttons }).map((__, button) => (
                                <SkeletonBlock key={button} width="100%" height={40} borderRadius={10} />
                            ))}
                        </View>
                    </View>
                </View>
            ))}
        </View>
    );
};

const styles = StyleSheet.create({
    // styles.connectGridContainer
    container: {
        width: '100%',
        flexDirection: 'row',
        flexWrap: 'wrap',
        justifyContent: 'space-between',
    },
    // styles.connectGridItem
    card: {
        width: '48%',
        borderRadius: 14,
        marginBottom: 12,
        padding: 12,
        alignItems: 'center',
        shadowColor: '#000',
        shadowOpacity: 0.05,
        shadowRadius: 4,
        shadowOffset: { width: 0, height: 2 },
        elevation: 2,
        borderWidth: StyleSheet.hairlineWidth,
        borderColor: 'rgba(112, 134, 142, 0.18)',
    },
    // styles.profilePictureWrapper
    avatar: {
        marginBottom: 10,
    },
    // styles.gridBody
    body: {
        alignItems: 'stretch',
        justifyContent: 'center',
        width: '100%',
    },
    // styles.profileNameContainer
    name: {
        minHeight: 40,
        justifyContent: 'center',
        marginBottom: 6,
    },
    // styles.buttonRow
    buttonRow: {
        width: '100%',
        gap: 8,
    },
});

export default ConnectCardSkeleton;
