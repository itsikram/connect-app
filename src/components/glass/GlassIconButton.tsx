import React from 'react';
import {
  Animated,
  Pressable,
  StyleSheet,
  type PressableProps,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import GlassSurface from './GlassSurface';
import { usePressScale } from './motion';

type Props = Omit<PressableProps, 'style' | 'children'> & {
  children: React.ReactNode;
  size?: number;
  /** Optional tint, e.g. for media overlays use a dark tint. */
  tintColor?: string;
  glassStyle?: 'regular' | 'clear';
  style?: StyleProp<ViewStyle>;
};

/** A round glass button for a single icon. */
export default function GlassIconButton({
  children,
  size = 40,
  tintColor,
  glassStyle,
  style,
  onPressIn,
  onPressOut,
  ...rest
}: Props) {
  const press = usePressScale(0.92);
  const round = { width: size, height: size, borderRadius: size / 2 };

  return (
    <Animated.View style={[press.style, style]}>
      <Pressable
        accessibilityRole="button"
        hitSlop={size < 44 ? (44 - size) / 2 : undefined}
        onPressIn={e => {
          press.handlers.onPressIn();
          onPressIn?.(e);
        }}
        onPressOut={e => {
          press.handlers.onPressOut();
          onPressOut?.(e);
        }}
        {...rest}
      >
        <GlassSurface
          variant="chip"
          interactive
          bordered
          highlight
          glassStyle={glassStyle}
          tintColor={tintColor}
          style={[styles.center, round]}
        >
          {children}
        </GlassSurface>
      </Pressable>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  center: { alignItems: 'center', justifyContent: 'center' },
});
