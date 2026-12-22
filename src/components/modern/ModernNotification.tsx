import React, { useEffect, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Animated,
  Dimensions,
  TouchableOpacity,
  ViewStyle,
} from 'react-native';
import { useTheme } from '../../contexts/ThemeContext';
import Icon from 'react-native-vector-icons/MaterialIcons';
import GlassToast, { GlassToastIcon } from '../glass/GlassToast';
// LinearGradient replaced with View for Expo compatibility
// import LinearGradient from 'react-native-linear-gradient';

const { width: screenWidth } = Dimensions.get('window');

interface ModernNotificationProps {
  type?: 'success' | 'error' | 'warning' | 'info';
  title: string;
  message?: string;
  duration?: number;
  onClose: () => void;
  onPress?: () => void;
  style?: ViewStyle;
}

const ModernNotification: React.FC<ModernNotificationProps> = ({
  type = 'info',
  title,
  message,
  duration = 4000,
  onClose,
  onPress,
  style,
}) => {
  const { colors, spacing } = useTheme();
  const translateY = useRef(new Animated.Value(-100)).current;
  const opacity = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    // Animate in
    Animated.parallel([
      Animated.timing(translateY, {
        toValue: 0,
        duration: 300,
        useNativeDriver: true,
      }),
      Animated.timing(opacity, {
        toValue: 1,
        duration: 300,
        useNativeDriver: true,
      }),
    ]).start();

    // Auto close after duration
    const timer = setTimeout(() => {
      handleClose();
    }, duration);

    return () => clearTimeout(timer);
  }, [duration]);

  const handleClose = () => {
    Animated.parallel([
      Animated.timing(translateY, {
        toValue: -100,
        duration: 250,
        useNativeDriver: true,
      }),
      Animated.timing(opacity, {
        toValue: 0,
        duration: 250,
        useNativeDriver: true,
      }),
    ]).start(() => {
      onClose();
    });
  };

  const getTypeStyles = () => {
    switch (type) {
      case 'success':
        return {
          icon: 'check-circle',
          iconColor: colors.status.success,
          gradientColors: [colors.status.success, '#00A843'],
        };
      case 'error':
        return {
          icon: 'error',
          iconColor: colors.status.error,
          gradientColors: [colors.status.error, '#CC0000'],
        };
      case 'warning':
        return {
          icon: 'warning',
          iconColor: colors.status.warning,
          gradientColors: [colors.status.warning, '#E67C00'],
        };
      case 'info':
      default:
        return {
          icon: 'info',
          iconColor: colors.status.info,
          gradientColors: [colors.status.info, '#075F78'],
        };
    }
  };

  const typeStyles = getTypeStyles();

  // iOS 26 toast: a glass capsule at the top; the kind shows in its icon.
  return (
    <Animated.View
      style={[
        styles.wrap,
        { marginHorizontal: spacing.md, marginTop: spacing.sm },
        {
          transform: [{ translateY }],
          opacity,
        },
        style,
      ]}
    >
      <GlassToast
        title={title}
        message={message}
        onPress={onPress}
        icon={
          <GlassToastIcon color={typeStyles.iconColor}>
            <Icon name={typeStyles.icon} size={19} color="#FFFFFF" />
          </GlassToastIcon>
        }
        trailing={
          <TouchableOpacity
            onPress={handleClose}
            style={styles.closeButton}
            hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
            accessibilityRole="button"
            accessibilityLabel="Close"
          >
            <Icon name="close" size={18} color={colors.text.secondary} />
          </TouchableOpacity>
        }
      />
    </Animated.View>
  );
};

const styles = StyleSheet.create({
  wrap: {
    alignItems: 'center',
  },
  closeButton: {
    padding: 4,
    marginLeft: 2,
    marginRight: -6,
  },
});

export default ModernNotification;
