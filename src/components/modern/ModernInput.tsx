import React, { useState, forwardRef } from 'react';
import {
  View,
  TextInput,
  Text,
  StyleSheet,
  TextInputProps,
  ViewStyle,
  TextStyle,
  TouchableOpacity,
  type TextInputInstance,
} from 'react-native';
import { useTheme } from '../../contexts/ThemeContext';
import Icon from 'react-native-vector-icons/MaterialIcons';
import VoiceTextInput from '../VoiceTextInput';
import { CAN_BOX_SHADOW, CAN_INSET_SHADOW, GLASS_RADIUS, glassPalette } from '../../theme/glass';

interface ModernInputProps extends TextInputProps {
  label?: string;
  error?: string;
  helperText?: string;
  leftIcon?: string;
  rightIcon?: string;
  onRightIconPress?: () => void;
  variant?: 'default' | 'filled' | 'outlined';
  size?: 'small' | 'medium' | 'large';
  fullWidth?: boolean;
  containerStyle?: ViewStyle;
  inputStyle?: TextStyle;
  labelStyle?: TextStyle;
}

const ModernInput = forwardRef<TextInputInstance, ModernInputProps>(({
  label,
  error,
  helperText,
  leftIcon,
  rightIcon,
  onRightIconPress,
  variant = 'default',
  size = 'medium',
  fullWidth = true,
  containerStyle,
  inputStyle,
  labelStyle,
  onFocus,
  onBlur,
  ...props
}, ref) => {
  const { colors, typography, spacing, isDarkMode } = useTheme();
  const glass = glassPalette(isDarkMode);
  const [isFocused, setIsFocused] = useState(false);

  const handleFocus = (e: any) => {
    setIsFocused(true);
    onFocus?.(e);
  };

  const handleBlur = (e: any) => {
    setIsFocused(false);
    onBlur?.(e);
  };

  const getContainerStyle = (): ViewStyle => {
    const baseStyle: ViewStyle = {
      width: fullWidth ? '100%' : undefined,
      marginBottom: spacing.sm,
    };

    return { ...baseStyle, ...containerStyle };
  };

  const getInputContainerStyle = (): ViewStyle => {
    const sizeStyles = {
      small: { height: 36 },
      medium: { height: 44 },
      large: { height: 52 },
    };

    // iOS 26 text field (DESIGN.md §4): a capsule on a soft fill, no
    // visible border, a bright top edge; focus draws a 2 px accent ring.
    const multiline = Boolean(props.multiline);
    const shadows = [
      isFocused && CAN_BOX_SHADOW ? `0px 0px 0px 2px ${colors.primary}` : '',
      CAN_INSET_SHADOW && !isDarkMode ? `inset 0px 1px 0px 0px ${glass.highlight}` : '',
    ].filter(Boolean);
    const variantStyles: Record<string, ViewStyle> = {
      default: { backgroundColor: glass.field },
      filled: { backgroundColor: glass.field },
      outlined: { backgroundColor: 'transparent', borderColor: glass.hairline },
    };

    return {
      flexDirection: 'row',
      alignItems: 'center',
      ...sizeStyles[size],
      paddingHorizontal: size === 'small' ? 14 : 16,
      borderRadius: multiline ? GLASS_RADIUS.textArea : GLASS_RADIUS.input,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: isFocused && !CAN_BOX_SHADOW ? colors.primary : 'transparent',
      ...variantStyles[variant],
      ...(multiline ? { height: undefined, minHeight: 88, alignItems: 'flex-start', paddingVertical: 12 } : null),
      ...(shadows.length ? ({ boxShadow: shadows.join(', ') } as ViewStyle) : null),
    };
  };

  const getInputStyle = (): TextStyle => {
    const sizeStyles = {
      small: typography.bodySmall,
      medium: typography.body,
      large: {
        ...typography.body,
        fontSize: 18,
      },
    };

    return {
      ...sizeStyles[size],
      color: colors.text.primary,
      flex: 1,
      paddingVertical: 0,
      fontFamily: 'Inter-Regular',
    };
  };

  const getLabelStyle = (): TextStyle => {
    return {
      ...typography.label,
      color: isFocused ? colors.primary : colors.text.secondary,
      marginBottom: spacing.xs,
      marginLeft: 6,
      fontFamily: 'Inter-Medium',
    };
  };

  const getHelperTextStyle = (): TextStyle => {
    return {
      ...typography.caption,
      color: error ? colors.status.error : colors.text.tertiary,
      marginTop: spacing.xs,
      fontFamily: 'Inter-Regular',
    };
  };

  return (
    <View style={getContainerStyle()}>
      {label && (
        <Text style={[getLabelStyle(), labelStyle]}>{label}</Text>
      )}
      
      <View style={getInputContainerStyle()}>
        {leftIcon && (
          <Icon
            name={leftIcon}
            size={20}
            color={isFocused ? colors.primary : colors.text.secondary}
            style={{ marginRight: spacing.sm }}
          />
        )}
        
        <VoiceTextInput
          ref={ref}
          style={[getInputStyle(), inputStyle]}
          placeholderTextColor={glass.muted}
          onFocus={handleFocus}
          onBlur={handleBlur}
          {...props}
        />
        
        {rightIcon && (
          <TouchableOpacity
            onPress={onRightIconPress}
            style={{ padding: spacing.xs }}
          >
            <Icon
              name={rightIcon}
              size={20}
              color={isFocused ? colors.primary : colors.text.secondary}
            />
          </TouchableOpacity>
        )}
      </View>
      
      {(error || helperText) && (
        <Text style={getHelperTextStyle()}>
          {error || helperText}
        </Text>
      )}
    </View>
  );
});

ModernInput.displayName = 'ModernInput';

export default ModernInput;
