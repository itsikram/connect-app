import React, { useEffect, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Animated,
  Dimensions,
  TouchableOpacity,
  StatusBar,
  Platform,
} from 'react-native';
import Icon from 'react-native-vector-icons/MaterialIcons';
import { colors } from '../theme/colors';
import GlassToast, { GlassToastIcon } from './glass/GlassToast';
import { useTheme } from '../contexts/ThemeContext';

const { width: screenWidth } = Dimensions.get('window');

export type ToastType = 'success' | 'error' | 'warning' | 'info';

export interface ToastProps {
  visible: boolean;
  message: string;
  type?: ToastType;
  duration?: number;
  onHide?: () => void;
  position?: 'top' | 'bottom';
  showIcon?: boolean;
  showCloseButton?: boolean;
}

const Toast: React.FC<ToastProps> = ({
  visible,
  message,
  type = 'info',
  duration = 3000,
  onHide,
  position = 'top',
  showIcon = true,
  showCloseButton = false,
}) => {
  const { colors: themeColors } = useTheme();
  const translateY = useRef(new Animated.Value(-100)).current;
  const opacity = useRef(new Animated.Value(0)).current;
  const scale = useRef(new Animated.Value(0.8)).current;

  const getToastConfig = (type: ToastType) => {
    switch (type) {
      case 'success':
        return {
          backgroundColor: colors.success,
          icon: 'check-circle',
          iconColor: colors.white,
        };
      case 'error':
        return {
          backgroundColor: colors.error,
          icon: 'error',
          iconColor: colors.white,
        };
      case 'warning':
        return {
          backgroundColor: colors.warning,
          icon: 'warning',
          iconColor: colors.white,
        };
      case 'info':
      default:
        return {
          backgroundColor: colors.info,
          icon: 'info',
          iconColor: colors.white,
        };
    }
  };

  const showToast = () => {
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
      Animated.spring(scale, {
        toValue: 1,
        tension: 100,
        friction: 8,
        useNativeDriver: true,
      }),
    ]).start();
  };

  const hideToast = () => {
    Animated.parallel([
      Animated.timing(translateY, {
        toValue: position === 'top' ? -100 : 100,
        duration: 250,
        useNativeDriver: true,
      }),
      Animated.timing(opacity, {
        toValue: 0,
        duration: 250,
        useNativeDriver: true,
      }),
      Animated.timing(scale, {
        toValue: 0.8,
        duration: 250,
        useNativeDriver: true,
      }),
    ]).start(() => {
      onHide?.();
    });
  };

  useEffect(() => {
    if (visible) {
      showToast();
      
      if (duration > 0) {
        const timer = setTimeout(() => {
          hideToast();
        }, duration);
        
        return () => clearTimeout(timer);
      }
    } else {
      hideToast();
    }
  }, [visible, duration]);

  if (!visible) return null;

  const config = getToastConfig(type);
  const statusBarHeight = StatusBar.currentHeight || 0;
  const headerHeight = 50; // FacebookHeader height
  const gap = 2; // Reduced gap below header for closer positioning
  const toastTopPosition = statusBarHeight + headerHeight + gap + (Platform.OS === 'web' ? 50 : 0);

  return (
    <Animated.View
      pointerEvents="box-none"
      style={[
        styles.container,
        {
          transform: [
            {
              translateY: position === 'top' 
                ? translateY.interpolate({
                    inputRange: [-100, 0],
                    outputRange: [-100, toastTopPosition],
                  })
                : translateY.interpolate({
                    inputRange: [0, 100],
                    outputRange: [0, 100],
                  }),
            },
            { scale },
          ],
          opacity,
          top: position === 'top' ? toastTopPosition : undefined,
          bottom: position === 'bottom' ? 0 : undefined,
        },
      ]}
    >
      {/* iOS 26 toast: a glass capsule; the status colour lives in the icon. */}
      <GlassToast
        title={message}
        icon={
          showIcon ? (
            <GlassToastIcon color={config.backgroundColor}>
              <Icon name={config.icon as any} size={19} color={config.iconColor} />
            </GlassToastIcon>
          ) : undefined
        }
        trailing={
          showCloseButton ? (
            <TouchableOpacity
              onPress={hideToast}
              style={styles.closeButton}
              accessibilityRole="button"
              accessibilityLabel="Close"
            >
              <Icon name="close" size={18} color={themeColors.text.secondary} />
            </TouchableOpacity>
          ) : undefined
        }
      />
    </Animated.View>
  );
};

const styles = StyleSheet.create({
  container: {
    position: 'absolute',
    left: 16,
    right: 16,
    zIndex: 9999,
    alignItems: 'center',
  },
  closeButton: {
    marginLeft: 2,
    marginRight: -6,
    padding: 4,
  },
});

export default Toast;
