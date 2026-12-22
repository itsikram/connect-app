import React from 'react';
import {
  View,
  StyleSheet,
  ViewStyle,
  TouchableOpacity,
  TouchableOpacityProps,
} from 'react-native';
import { useTheme } from '../../contexts/ThemeContext';
import { GLASS_RADIUS, glassLite, glassLiteRaised, glassPalette } from '../../theme/glass';
// LinearGradient replaced with View for Expo compatibility
// import LinearGradient from 'react-native-linear-gradient';

interface ModernCardProps extends TouchableOpacityProps {
  children: React.ReactNode;
  variant?: 'default' | 'elevated' | 'outlined' | 'glass';
  padding?: 'none' | 'small' | 'medium' | 'large';
  margin?: 'none' | 'small' | 'medium' | 'large';
  borderRadius?: 'small' | 'medium' | 'large' | 'xl';
  shadow?: 'none' | 'small' | 'medium' | 'large';
  gradient?: boolean;
  onPress?: () => void;
  style?: ViewStyle;
}

const ModernCard: React.FC<ModernCardProps> = ({
  children,
  variant = 'default',
  padding = 'medium',
  margin = 'small',
  borderRadius = 'medium',
  shadow = 'medium',
  gradient = false,
  onPress,
  style,
  ...touchableProps
}) => {
  const { spacing, isDarkMode } = useTheme();

  // Content cards are "glass-lite" (DESIGN.md §1): a translucent tint with
  // the glass rim and a soft shadow, radius 26.
  const getCardStyle = (): ViewStyle => {
    const paddingStyles = {
      none: {},
      small: { padding: spacing.sm },
      medium: { padding: spacing.md },
      large: { padding: spacing.lg },
    };
    const marginStyles = {
      none: {},
      small: { margin: spacing.sm },
      medium: { margin: spacing.md },
      large: { margin: spacing.lg },
    };
    const radius = {
      small: GLASS_RADIUS.inner,
      medium: GLASS_RADIUS.card,
      large: GLASS_RADIUS.card,
      xl: GLASS_RADIUS.card + 4,
    }[borderRadius];
    const look =
      shadow === 'none' || variant === 'outlined'
        ? glassLite(isDarkMode, radius)
        : glassLiteRaised(isDarkMode, radius);
    const variantStyles: Record<string, ViewStyle> = {
      default: {},
      elevated: {},
      outlined: { backgroundColor: 'transparent' },
      glass: { backgroundColor: glassPalette(isDarkMode).fill.lite },
    };
    return {
      ...look,
      ...paddingStyles[padding],
      ...marginStyles[margin],
      ...variantStyles[variant],
    };
  };

  const CardComponent = onPress ? TouchableOpacity : View;
  const cardProps = onPress ? { activeOpacity: 0.95, ...touchableProps } : {};

  if (gradient) {
    return (
      <View style={[getCardStyle(), style]}>
        <CardComponent {...cardProps}>
          {children}
        </CardComponent>
      </View>
    );
  }

  return (
    <CardComponent
      style={[getCardStyle(), style]}
      onPress={onPress}
      {...cardProps}
    >
      {children}
    </CardComponent>
  );
};

export default ModernCard;
