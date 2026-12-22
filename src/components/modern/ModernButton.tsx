import React from 'react';
import { TextStyle, ViewStyle } from 'react-native';
import GlassButton, {
  type GlassButtonSize,
  type GlassButtonVariant,
} from '../glass/GlassButton';

interface ModernButtonProps {
  title: string;
  onPress: () => void;
  variant?: 'primary' | 'secondary' | 'outline' | 'ghost' | 'danger' | 'filled' | 'soft' | 'glass' | 'modern';
  size?: 'small' | 'medium' | 'large';
  disabled?: boolean;
  loading?: boolean;
  icon?: React.ReactNode;
  iconPosition?: 'left' | 'right';
  fullWidth?: boolean;
  style?: ViewStyle;
  textStyle?: TextStyle;
}

// The older button API, drawn as the Liquid Glass capsule (DESIGN.md §4).
const VARIANT: Record<NonNullable<ModernButtonProps['variant']>, GlassButtonVariant> = {
  primary: 'prominent',
  filled: 'prominent',
  modern: 'prominent',
  secondary: 'glass',
  outline: 'glass',
  soft: 'glass',
  glass: 'glass',
  ghost: 'plain',
  danger: 'destructive',
};
const SIZE: Record<NonNullable<ModernButtonProps['size']>, GlassButtonSize> = {
  small: 'small',
  medium: 'regular',
  large: 'large',
};

const ModernButton: React.FC<ModernButtonProps> = ({
  title,
  onPress,
  variant = 'primary',
  size = 'medium',
  disabled = false,
  loading = false,
  icon,
  fullWidth = false,
  style,
  textStyle,
}) => (
  <GlassButton
    title={title}
    onPress={onPress}
    variant={VARIANT[variant] ?? 'prominent'}
    filled={variant === 'danger'}
    size={SIZE[size] ?? 'regular'}
    disabled={disabled}
    loading={loading}
    icon={icon}
    textStyle={textStyle}
    style={[fullWidth && { alignSelf: 'stretch' as const }, style]}
  />
);

export default ModernButton;
