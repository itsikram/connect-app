import React, { useEffect, useMemo, useState } from 'react';
import {
    Animated,
    DimensionValue,
    Easing,
    LayoutChangeEvent,
    Platform,
    StyleProp,
    StyleSheet,
    View,
    ViewStyle,
} from 'react-native';
import { useTheme } from '../../contexts/ThemeContext';
import { useReduceMotion } from '../glass/motion';

let LinearGradient: React.ComponentType<any> | null | undefined;
function getLinearGradient() {
    if (LinearGradient !== undefined) return LinearGradient;
    try {
        LinearGradient = require('expo-linear-gradient').LinearGradient;
    } catch (_) {
        LinearGradient = null;
    }
    return LinearGradient;
}

/** One sweep of the highlight, in ms. The website uses the same timing. */
export const SKELETON_SWEEP_MS = 1400;

/** Put on a skeleton's root so screen readers skip the placeholder shapes. */
export const SKELETON_HIDDEN = {
    accessibilityElementsHidden: true,
    importantForAccessibility: 'no-hide-descendants' as const,
};

/** For a whole-screen skeleton: one "Loading" announcement, shapes hidden. */
export const SKELETON_SCREEN = {
    accessible: true,
    accessibilityLabel: 'Loading',
    accessibilityState: { busy: true },
};

// One clock for every bone on screen, so all highlights sweep together.
const clock = new Animated.Value(0);
let clockUsers = 0;
let clockLoop: Animated.CompositeAnimation | null = null;

function retainClock() {
    clockUsers += 1;
    if (clockUsers === 1) {
        clock.setValue(0);
        clockLoop = Animated.loop(
            Animated.timing(clock, {
                toValue: 1,
                duration: SKELETON_SWEEP_MS,
                easing: Easing.linear,
                useNativeDriver: Platform.OS !== 'web',
            }),
        );
        clockLoop.start();
    }
    return () => {
        clockUsers -= 1;
        if (clockUsers === 0 && clockLoop) {
            clockLoop.stop();
            clockLoop = null;
        }
    };
}

export type SkeletonTone = 'default' | 'onMedia';

export const useSkeletonColors = (tone: SkeletonTone = 'default') => {
    const { isDarkMode } = useTheme();
    // A neutral tint over whatever surface the bone sits on.
    const baseColor = isDarkMode ? 'rgba(255,255,255,0.07)' : 'rgba(13,40,50,0.08)';
    const highlightColor = isDarkMode ? 'rgba(255,255,255,0.09)' : 'rgba(255,255,255,0.7)';
    const clearColor = isDarkMode ? 'rgba(255,255,255,0)' : 'rgba(255,255,255,0)';
    return {
        // A bone drawn on top of another bone (an avatar over a photo).
        baseColor: tone === 'onMedia' ? (isDarkMode ? 'rgba(255,255,255,0.1)' : 'rgba(13,40,50,0.1)') : baseColor,
        highlightColor,
        clearColor,
        /** Kept for older callers; no longer drawn. */
        edgeColor: 'transparent',
    };
};

interface SkeletonBlockProps {
    width?: DimensionValue;
    /** Leave out (with `fill`) to take the height from `style`. */
    height?: DimensionValue;
    borderRadius?: number;
    /** Cover the parent instead of taking a size. */
    fill?: boolean;
    tone?: SkeletonTone;
    style?: StyleProp<ViewStyle>;
}

/** A single placeholder shape with the shared sweeping highlight. */
export const SkeletonBlock: React.FC<SkeletonBlockProps> = ({
    width = '100%',
    height = 16,
    borderRadius = 6,
    fill = false,
    tone = 'default',
    style,
}) => {
    const { baseColor, highlightColor, clearColor } = useSkeletonColors(tone);
    const reduceMotion = useReduceMotion();
    const [boneWidth, setBoneWidth] = useState(0);

    useEffect(() => {
        if (reduceMotion) return undefined;
        return retainClock();
    }, [reduceMotion]);

    const onLayout = (event: LayoutChangeEvent) => {
        const next = Math.round(event.nativeEvent.layout.width);
        if (next !== boneWidth) setBoneWidth(next);
    };

    // The band is a little over half the bone wide (never thinner than 48) and crosses it
    // once per sweep, so short text lines and wide photos read the same.
    const bandWidth = Math.max(48, Math.round(boneWidth * 0.6));
    const Gradient = getLinearGradient();
    const showBand = !reduceMotion && boneWidth > 0;
    const translateX = useMemo(
        () => clock.interpolate({ inputRange: [0, 1], outputRange: [-bandWidth, boneWidth] }),
        [bandWidth, boneWidth],
    );

    return (
        <View
            onLayout={onLayout}
            style={[
                fill ? StyleSheet.absoluteFill : { width, height },
                { borderRadius, overflow: 'hidden', backgroundColor: baseColor },
                style,
            ]}
        >
            {showBand ? (
                <Animated.View
                    pointerEvents="none"
                    style={{
                        position: 'absolute',
                        top: 0,
                        bottom: 0,
                        left: 0,
                        width: bandWidth,
                        transform: [{ translateX }],
                    }}
                >
                    {Gradient ? (
                        <Gradient
                            colors={[clearColor, highlightColor, clearColor]}
                            locations={[0, 0.5, 1]}
                            start={{ x: 0, y: 0.5 }}
                            end={{ x: 1, y: 0.5 }}
                            style={StyleSheet.absoluteFill}
                        />
                    ) : (
                        <View style={[StyleSheet.absoluteFill, { backgroundColor: highlightColor, opacity: 0.5 }]} />
                    )}
                </Animated.View>
            ) : null}
        </View>
    );
};

/** Height a line of text takes when the real style sets no lineHeight. */
export const textLineHeight = (fontSize: number) => Math.round(fontSize * 1.33);

interface SkeletonTextProps {
    /** Width of the line, or of each line when there are several. */
    width?: DimensionValue;
    /** Font size of the text this stands in for. */
    fontSize?: number;
    /** Line height of that text; defaults to the platform's natural one. */
    lineHeight?: number;
    lines?: number;
    /** Width of the last line when there are several. */
    lastWidth?: DimensionValue;
    align?: 'left' | 'center' | 'right';
    tone?: SkeletonTone;
    style?: StyleProp<ViewStyle>;
}

/**
 * A line of text: a bone about 70% of the font size, centred in a box as
 * tall as the real line, so the row keeps the height the text will have.
 */
export const SkeletonText: React.FC<SkeletonTextProps> = ({
    width = '100%',
    fontSize = 14,
    lineHeight,
    lines = 1,
    lastWidth,
    align = 'left',
    tone,
    style,
}) => {
    const rowHeight = lineHeight ?? textLineHeight(fontSize);
    const boneHeight = Math.max(6, Math.round(fontSize * 0.7));
    const alignItems = align === 'center' ? 'center' : align === 'right' ? 'flex-end' : 'flex-start';
    // A fixed-width line sizes its own box; a percentage needs a full-width one.
    const boxWidth = typeof width === 'number' && lines === 1 ? width : undefined;

    return (
        <View style={[boxWidth != null ? { width: boxWidth } : { alignSelf: 'stretch' }, style]}>
            {Array.from({ length: lines }).map((_, index) => (
                <View key={index} style={{ height: rowHeight, justifyContent: 'center', alignItems }}>
                    <SkeletonBlock
                        width={lines > 1 && index === lines - 1 && lastWidth != null ? lastWidth : width}
                        height={boneHeight}
                        borderRadius={6}
                        tone={tone}
                    />
                </View>
            ))}
        </View>
    );
};

export const SkeletonCircle: React.FC<{ size: number; tone?: SkeletonTone; style?: StyleProp<ViewStyle> }> = ({
    size,
    tone,
    style,
}) => <SkeletonBlock width={size} height={size} borderRadius={size / 2} tone={tone} style={style} />;

export const SkeletonRow: React.FC<{ spacing?: number; style?: StyleProp<ViewStyle> } & React.PropsWithChildren> = ({ spacing = 8, style, children }) => {
    return (
        <View style={[{ flexDirection: 'row', alignItems: 'center' }, style]}
        >
            {React.Children.map(children, (child, idx) => (
                <View style={{ marginRight: idx < React.Children.count(children) - 1 ? spacing : 0 }}>{child}</View>
            ))}
        </View>
    );
};

export const SkeletonColumn: React.FC<{ spacing?: number; style?: StyleProp<ViewStyle> } & React.PropsWithChildren> = ({ spacing = 8, style, children }) => {
    return (
        <View style={[{ flexDirection: 'column' }, style]}
        >
            {React.Children.map(children, (child, idx) => (
                <View style={{ marginBottom: idx < React.Children.count(children) - 1 ? spacing : 0 }}>{child}</View>
            ))}
        </View>
    );
};
