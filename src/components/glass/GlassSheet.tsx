import React from 'react';
import {
  Animated,
  StyleSheet,
  View,
  useWindowDimensions,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { useTheme } from '../../contexts/ThemeContext';
import { GLASS_RADIUS, GLASS_SIZE, glassPalette } from '../../theme/glass';
import GlassSurface from './GlassSurface';
import { useSheetSpring } from './motion';

type Props = {
  /** Drives the spring entrance; pass the modal's `visible`. */
  visible?: boolean;
  /** 'bottom' is a sheet with a grabber; 'center' a card (dialogs). */
  placement?: 'bottom' | 'center';
  showGrabber?: boolean;
  /**
   * Bottom sheets on phones float 8 px from the sides and the bottom with
   * every corner rounded (iOS 26). Off: attached to the bottom edge.
   */
  floating?: boolean;
  style?: StyleProp<ViewStyle>;
  contentStyle?: StyleProp<ViewStyle>;
  children?: React.ReactNode;
};

/** Container for bottom sheets, action sheets and modal cards (radius 34). */
export default function GlassSheet({
  visible = true,
  placement = 'bottom',
  showGrabber = placement === 'bottom',
  floating,
  style,
  contentStyle,
  children,
}: Props) {
  const { isDarkMode } = useTheme();
  const { width } = useWindowDimensions();
  const spring = useSheetSpring(visible, placement === 'bottom' ? 60 : 24);
  const float = placement === 'bottom' && (floating ?? width < 600);
  const radius =
    placement === 'bottom' && !float
      ? {
          borderTopLeftRadius: GLASS_RADIUS.sheet,
          borderTopRightRadius: GLASS_RADIUS.sheet,
        }
      : { borderRadius: GLASS_RADIUS.sheet };

  return (
    <Animated.View
      style={[float && styles.float, spring, style]}
    >
      <GlassSurface
        variant="sheet"
        rim
        shadow="high"
        style={[radius, styles.surface, contentStyle]}
      >
        {showGrabber ? (
          <View
            style={[styles.grabber, { backgroundColor: glassPalette(isDarkMode).grabber }]}
          />
        ) : null}
        {children}
      </GlassSurface>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  float: {
    marginHorizontal: GLASS_SIZE.sheetInset,
    marginBottom: GLASS_SIZE.sheetInset,
  },
  surface: { overflow: 'hidden' },
  grabber: {
    alignSelf: 'center',
    width: 36,
    height: 5,
    borderRadius: 3,
    marginTop: 7,
    marginBottom: 5,
  },
});
