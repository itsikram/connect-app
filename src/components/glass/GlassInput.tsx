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
import {
  CAN_BOX_SHADOW,
  CAN_INSET_SHADOW,
  GLASS_RADIUS,
  glassPalette,
} from '../../theme/glass';
import { ConnectGlyphView } from '../icons/ConnectIcon';
import { CONNECT_ICONS } from '../icons/connectIcons';

type Props = TextInputProps & {
  containerStyle?: StyleProp<ViewStyle>;
  left?: React.ReactNode;
  right?: React.ReactNode;
  /** 'search' adds a leading magnifier. */
  variant?: 'default' | 'search';
};

/**
 * iOS 26 text field (DESIGN.md §4): a capsule 44 tall on a soft fill, no
 * visible border, a bright top rim; focus draws a 2 px accent glow ring.
 * Multi-line fields use radius 20.
 */
const GlassInput = React.forwardRef<React.ComponentRef<typeof TextInput>, Props>(
  (
    { containerStyle, left, right, variant = 'default', style, onFocus, onBlur, multiline, ...rest },
    ref,
  ) => {
    const { colors, isDarkMode } = useTheme();
    const palette = glassPalette(isDarkMode);
    const [focused, setFocused] = React.useState(false);

    const rim = CAN_INSET_SHADOW ? `inset 0px 1px 0px 0px ${palette.highlight}` : '';
    const ring = focused ? `0px 0px 0px 2px ${colors.primary}` : '';
    const shadow = [ring, isDarkMode ? '' : rim].filter(Boolean).join(', ');
    const focusStyle: ViewStyle | null = focused
      ? CAN_BOX_SHADOW
        ? null
        : { borderColor: colors.primary, borderWidth: 2 }
      : null;

    const leading =
      variant === 'search' ? (
        <ConnectGlyphView icon={CONNECT_ICONS.search} size={19} color={palette.muted} />
      ) : (
        left
      );

    return (
      <View
        style={[
          styles.container,
          {
            backgroundColor: palette.field,
            borderRadius: multiline ? GLASS_RADIUS.textArea : GLASS_RADIUS.input,
            alignItems: multiline ? 'flex-start' : 'center',
          },
          shadow ? ({ boxShadow: shadow } as ViewStyle) : null,
          focusStyle,
          containerStyle,
        ]}
      >
        {leading ? <View style={styles.side}>{leading}</View> : null}
        <TextInput
          ref={ref}
          multiline={multiline}
          placeholderTextColor={palette.muted}
          selectionColor={colors.primary}
          style={[
            styles.input,
            { color: colors.text.primary },
            multiline && styles.multiline,
            style,
          ]}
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
        {right ? <View style={styles.trailing}>{right}</View> : null}
      </View>
    );
  },
);

GlassInput.displayName = 'GlassInput';

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    minHeight: 44,
    paddingHorizontal: 14,
  },
  input: { flex: 1, fontSize: 16, paddingVertical: 10, minHeight: 44 },
  multiline: { minHeight: 88, paddingTop: 12, textAlignVertical: 'top' },
  side: { marginRight: 8, alignSelf: 'center' },
  trailing: { marginLeft: 8, alignSelf: 'center' },
});

export default GlassInput;
