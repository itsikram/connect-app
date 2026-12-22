import React from 'react';
import {
  Animated,
  Pressable,
  StyleSheet,
  Text,
  View,
  type LayoutChangeEvent,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { useTheme } from '../../contexts/ThemeContext';
import { glassPalette } from '../../theme/glass';
import GlassSurface from './GlassSurface';
import { useGlassSpring } from './motion';

export type GlassSegment<T extends string = string> = {
  value: T;
  label: string;
  /** Optional icon before the label. */
  icon?: React.ReactNode;
  accessibilityLabel?: string;
};

export type GlassSegmentedProps<T extends string = string> = {
  segments: ReadonlyArray<GlassSegment<T>>;
  value: T;
  onChange: (value: T) => void;
  disabled?: boolean;
  /** 36 (default) or 32 for compact rows. */
  height?: number;
  style?: StyleProp<ViewStyle>;
  accessibilityLabel?: string;
};

const PAD = 3;

/**
 * iOS 26 segmented control (DESIGN.md §4): a capsule track with a glass
 * thumb that slides to the selected segment with the glass spring.
 */
export default function GlassSegmented<T extends string = string>({
  segments,
  value,
  onChange,
  disabled = false,
  height = 36,
  style,
  accessibilityLabel,
}: GlassSegmentedProps<T>) {
  const { colors, isDarkMode } = useTheme();
  const palette = glassPalette(isDarkMode);
  const [width, setWidth] = React.useState(0);
  const count = Math.max(segments.length, 1);
  const index = Math.max(0, segments.findIndex(s => s.value === value));
  const segmentWidth = width > 0 ? (width - PAD * 2) / count : 0;
  const x = useGlassSpring(index * segmentWidth, { native: true, jump: width });

  const onLayout = (e: LayoutChangeEvent) => setWidth(e.nativeEvent.layout.width);
  const thumbH = height - PAD * 2;

  return (
    <View
      onLayout={onLayout}
      accessibilityRole="tablist"
      accessibilityLabel={accessibilityLabel}
      style={[
        styles.track,
        { height, borderRadius: height / 2, backgroundColor: palette.field },
        disabled && styles.disabled,
        style,
      ]}
    >
      {segmentWidth > 0 ? (
        <Animated.View
          pointerEvents="none"
          style={[
            styles.thumbWrap,
            { width: segmentWidth, height: thumbH, transform: [{ translateX: x }] },
          ]}
        >
          <GlassSurface
            variant="chip"
            rim
            shadow="low"
            fallbackColor={isDarkMode ? 'rgba(255, 255, 255, 0.16)' : '#FFFFFF'}
            style={[StyleSheet.absoluteFill, { borderRadius: thumbH / 2 }]}
          />
        </Animated.View>
      ) : null}
      {segments.map(segment => {
        const selected = segment.value === value;
        return (
          <Pressable
            key={segment.value}
            disabled={disabled}
            onPress={() => {
              if (!selected) onChange(segment.value);
            }}
            accessibilityRole="tab"
            accessibilityLabel={segment.accessibilityLabel ?? segment.label}
            accessibilityState={{ selected, disabled }}
            style={styles.segment}
          >
            {segment.icon}
            <Text
              numberOfLines={1}
              style={[
                styles.label,
                { color: selected ? colors.text.primary : palette.muted },
                selected && styles.labelSelected,
              ]}
            >
              {segment.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  track: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: PAD,
  },
  thumbWrap: {
    position: 'absolute',
    left: PAD,
    top: PAD,
  },
  segment: {
    flex: 1,
    height: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingHorizontal: 8,
  },
  label: { fontSize: 14, fontWeight: '500' },
  labelSelected: { fontWeight: '600' },
  disabled: { opacity: 0.45 },
});
