import React from 'react';
import {
  StyleSheet,
  TextInput,
  View,
  type StyleProp,
  type TextInputProps,
  type ViewStyle,
} from 'react-native';
import { useTheme } from '../../contexts/ThemeContext';
import { GLASS_RADIUS } from '../../theme/glass';
import GlassSurface from './GlassSurface';

type Props = TextInputProps & {
  containerStyle?: StyleProp<ViewStyle>;
  left?: React.ReactNode;
  right?: React.ReactNode;
};

/** A text field on a glass "input" surface; focus draws the accent ring. */
const GlassInput = React.forwardRef<React.ComponentRef<typeof TextInput>, Props>(
  ({ containerStyle, left, right, style, onFocus, onBlur, ...rest }, ref) => {
    const { colors } = useTheme();
    const [focused, setFocused] = React.useState(false);

    return (
      <GlassSurface
        variant="input"
        bordered
        style={[
          styles.container,
          focused && { borderColor: colors.primary, borderWidth: 1.5 },
          containerStyle,
        ]}
      >
        {left ? <View style={styles.side}>{left}</View> : null}
        <TextInput
          ref={ref}
          placeholderTextColor={colors.text.tertiary}
          selectionColor={colors.primary}
          style={[styles.input, { color: colors.text.primary }, style]}
          onFocus={e => {
            setFocused(true);
            onFocus?.(e);
          }}
          onBlur={e => {
            setFocused(false);
            onBlur?.(e);
          }}
          {...rest}
        />
        {right ? <View style={styles.side}>{right}</View> : null}
      </GlassSurface>
    );
  },
);

GlassInput.displayName = 'GlassInput';

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 48,
    borderRadius: GLASS_RADIUS.input,
    paddingHorizontal: 14,
  },
  input: { flex: 1, fontSize: 16, paddingVertical: 10 },
  side: { marginHorizontal: 4 },
});

export default GlassInput;
