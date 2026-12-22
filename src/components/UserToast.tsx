import { sizedImage } from '../lib/imageUrl';
import React, { useEffect, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Animated,
  TouchableOpacity,
  Image,
  Platform,
} from 'react-native';
import Icon from 'react-native-vector-icons/MaterialIcons';
import { colors } from '../theme/colors';
import { glassPalette } from '../theme/glass';
import { useTheme } from '../contexts/ThemeContext';
import GlassSurface from './glass/GlassSurface';

export interface UserToastProps {
  visible: boolean;
  userProfilePic?: string;
  fullName: string;
  message: string;
  type?: 'message' | 'connect' | 'notification' | 'custom';
  duration?: number;
  onHide?: () => void;
  onPress?: () => void;
  position?: 'top' | 'bottom';
  showCloseButton?: boolean;
}

const UserToast: React.FC<UserToastProps> = ({
  visible,
  userProfilePic,
  fullName,
  message,
  type = 'message',
  duration = 4000,
  onHide,
  onPress,
  position = 'top',
  showCloseButton = true,
}) => {
  const { colors: themeColors, isDarkMode } = useTheme();
  const glass = glassPalette(isDarkMode);
  const translateY = useRef(new Animated.Value(-100)).current;
  const opacity = useRef(new Animated.Value(0)).current;
  const scale = useRef(new Animated.Value(0.8)).current;

  const getToastConfig = (type: string) => {
    switch (type) {
      case 'message':
        return {
          backgroundColor: colors.primary,
          icon: 'message',
          iconColor: colors.white,
          borderColor: colors.primaryLight,
        };
      case 'connect':
        return {
          backgroundColor: colors.secondary,
          icon: 'person-add',
          iconColor: colors.white,
          borderColor: colors.secondaryLight,
        };
      case 'notification':
        return {
          backgroundColor: colors.info,
          icon: 'notifications',
          iconColor: colors.white,
          borderColor: colors.info,
        };
      case 'custom':
      default:
        return {
          backgroundColor: colors.gray[800],
          icon: 'info',
          iconColor: colors.white,
          borderColor: colors.gray[700],
        };
    }
  };

  const showToast = () => {
    Animated.parallel([
      Animated.timing(translateY, {
        toValue: 0,
        duration: 350,
        useNativeDriver: true,
      }),
      Animated.timing(opacity, {
        toValue: 1,
        duration: 350,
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
        duration: 300,
        useNativeDriver: true,
      }),
      Animated.timing(opacity, {
        toValue: 0,
        duration: 300,
        useNativeDriver: true,
      }),
      Animated.timing(scale, {
        toValue: 0.8,
        duration: 300,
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
  
  // Calculate position below header with reduced gap
  const headerHeight = 50; // FacebookHeader height
  const gap = 2; // Reduced gap below header for closer positioning
  const toastTopPosition = headerHeight + gap + (Platform.OS === 'web' ? 50 : 0);

  const ToastContent = () => (
    <View style={styles.content}>
      <View style={styles.userInfo}>
        <View style={styles.profilePicContainer}>
          {userProfilePic ? (
            <Image
              source={{ uri: sizedImage(userProfilePic, 72) }}
              style={styles.profilePic}
            />
          ) : (
            <View style={[styles.profilePic, styles.defaultProfilePic]}>
              <Icon name="person" size={24} color={colors.gray[400]} />
            </View>
          )}
        </View>
        
        <View style={styles.textContainer}>
          <Text style={[styles.fullName, { color: themeColors.text.primary }]} numberOfLines={1}>
            {fullName}
          </Text>
          <Text style={[styles.message, { color: glass.muted }]} numberOfLines={2}>
            {message}
          </Text>
        </View>
        
        <View style={[styles.iconContainer, { backgroundColor: config.backgroundColor }]}>
          <Icon
            name={config.icon as any}
            size={20}
            color={config.iconColor}
          />
        </View>
      </View>
      
      {showCloseButton && (
        <TouchableOpacity
          onPress={hideToast}
          style={[styles.closeButton, { backgroundColor: glass.activeLens }]}
          accessibilityRole="button"
          accessibilityLabel="Close"
        >
          <Icon name="close" size={16} color={themeColors.text.secondary} />
        </TouchableOpacity>
      )}
    </View>
  );

  return (
    <Animated.View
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
                    inputRange: [0, 50],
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
      {/* iOS 26 toast: a glass capsule; the kind of toast shows in its icon. */}
      <GlassSurface variant="toast" rim shadow="high" style={styles.glass}>
        {onPress ? (
          <TouchableOpacity onPress={onPress} style={styles.touchableContainer}>
            <ToastContent />
          </TouchableOpacity>
        ) : (
          <ToastContent />
        )}
      </GlassSurface>
    </Animated.View>
  );
};

const styles = StyleSheet.create({
  container: {
    position: 'absolute',
    left: Platform.OS === 'web' ? undefined : 16,
    right: 16,
    width: Platform.OS === 'web' ? 380 : undefined,
    zIndex: 9999,
  },
  glass: {
    borderRadius: 999,
  },
  touchableContainer: {
    borderRadius: 999,
  },
  content: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingLeft: 8,
    paddingRight: 12,
    paddingVertical: 8,
    minHeight: 60,
  },
  userInfo: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
  },
  profilePicContainer: {
    marginRight: 12,
  },
  profilePic: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: colors.gray[200],
  },
  defaultProfilePic: {
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: colors.gray[300],
  },
  textContainer: {
    flex: 1,
    marginRight: 12,
  },
  fullName: {
    fontSize: 15,
    fontWeight: '600',
    marginBottom: 1,
    lineHeight: 20,
    letterSpacing: -0.2,
  },
  message: {
    fontSize: 14,
    fontWeight: '400',
    lineHeight: 18,
  },
  iconContainer: {
    width: 32,
    height: 32,
    borderRadius: 16,
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 8,
  },
  closeButton: {
    width: 28,
    height: 28,
    borderRadius: 14,
    justifyContent: 'center',
    alignItems: 'center',
  },
});

export default UserToast;
