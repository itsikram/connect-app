import React from 'react';
import { StyleSheet, View } from 'react-native';
import { SKELETON_HIDDEN, SkeletonBlock, SkeletonCircle, SkeletonText } from './Skeleton';
import { useTheme } from '../../contexts/ThemeContext';
import { PERSON_AVATAR, PERSON_BUTTON_HEIGHT } from '../connects/PersonRow';

interface ConnectCardSkeletonProps {
    count?: number;
    /** Buttons on the right: 2 for requests and suggestions, 1 for sent requests. */
    buttons?: 1 | 2;
}

const NAME_WIDTHS = ['62%', '48%', '70%', '56%'] as const;

/** Stands in for the person rows of the Connects screen (components/connects/PersonRow). */
const ConnectCardSkeleton: React.FC<ConnectCardSkeletonProps> = ({ count = 6, buttons = 2 }) => {
    const { colors } = useTheme();
    return (
        <View style={styles.container} {...SKELETON_HIDDEN}>
            {Array.from({ length: count }).map((_, idx) => (
                <View
                    key={idx}
                    style={[
                        styles.row,
                        idx > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border.primary },
                    ]}
                >
                    <SkeletonCircle size={PERSON_AVATAR} />
                    <View style={styles.info}>
                        <SkeletonText width={NAME_WIDTHS[idx % NAME_WIDTHS.length]} fontSize={15} lineHeight={20} />
                        <SkeletonText width="38%" fontSize={13} lineHeight={17} />
                    </View>
                    <View style={styles.actions}>
                        <SkeletonBlock width={64} height={PERSON_BUTTON_HEIGHT} borderRadius={PERSON_BUTTON_HEIGHT / 2} />
                        {buttons === 2 ? (
                            <SkeletonBlock
                                width={PERSON_BUTTON_HEIGHT}
                                height={PERSON_BUTTON_HEIGHT}
                                borderRadius={PERSON_BUTTON_HEIGHT / 2}
                            />
                        ) : null}
                    </View>
                </View>
            ))}
        </View>
    );
};

const styles = StyleSheet.create({
    container: {
        width: '100%',
    },
    // PersonRow's row
    row: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingVertical: 10,
        gap: 12,
    },
    info: {
        flex: 1,
        gap: 2,
    },
    actions: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
    },
});

export default ConnectCardSkeleton;
