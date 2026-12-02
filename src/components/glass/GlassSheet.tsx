import React from 'react';
import { Animated, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { useTheme } from '../../contexts/ThemeContext';
import { GLASS_RADIUS, glassElevation, glassPalette, glassShadow } from '../../theme/glass';
import GlassSurface from './GlassSurface';
import { useSheetSpring } from './motion';

type Props = {
  /** Drives the spring entrance; pass the modal's `visible`. */
  visible?: boolean;
  /** 'bottom' rounds only the top corners and shows a grabber. */
  placement?: 'bottom' | 'center';
  showGrabber?: boolean;
  style?: StyleProp<ViewStyle>;
  contentStyle?: StyleProp<ViewStyle>;
  children?: React.ReactNode;
};

/** Container for bottom sheets, action sheets and modal cards. */
export default function GlassSheet({
  visible = true,
  placement = 'bottom',
  showGrabber = placement === 'bottom',
  style,
  contentStyle,
  children,
}: Props) {
  const { isDarkMode } = useTheme();
  const spring = useSheetSpring(visible, placement === 'bottom' ? 60 : 24);
  const radius =
    placement === 'bottom'
      ? {
          borderTopLeftRadius: GLASS_RADIUS.sheet,
          borderTopRightRadius: GLASS_RADIUS.sheet,
        }
      : { borderRadius: GLASS_RADIUS.sheet };

  return (
    <Animated.View style={[glassShadow(isDarkMode, 'high'), radius, spring, style]}>
      <GlassSurface
        variant="sheet"
        bordered
        highlight
        style={[radius, styles.surface, glassElevation('high'), contentStyle]}
      >
        {showGrabber ? (
          <View
            style={[
              styles.grabber,
              { backgroundColor: glassPalette(isDarkMode).hairline },
            ]}
          />
        ) : null}
        {children}
      </GlassSurface>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  surface: { overflow: 'hidden' },
  grabber: {
    alignSelf: 'center',
    width: 40,
    height: 5,
    borderRadius: 3,
    marginTop: 8,
    marginBottom: 4,
  },
});
