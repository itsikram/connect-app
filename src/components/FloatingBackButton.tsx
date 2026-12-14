import React from 'react';
import { Animated, Pressable, StyleSheet, ViewStyle } from 'react-native';
import Icon from 'react-native-vector-icons/MaterialIcons';
import { useTheme } from '../contexts/ThemeContext';
import { useNavigation } from '@react-navigation/native';
import GlassSurface from './glass/GlassSurface';
import { usePressScale } from './glass/motion';
import { glassElevation, glassShadow } from '../theme/glass';

interface FloatingBackButtonProps {
  style?: ViewStyle;
  onPress?: () => void;
}

/** Round glass back button floating over web/app content. */
const FloatingBackButton: React.FC<FloatingBackButtonProps> = ({ style, onPress }) => {
  const { colors: themeColors, isDarkMode } = useTheme();
  const navigation = useNavigation();
  const press = usePressScale(0.92);

  const handlePress = () => {
    if (onPress) {
      onPress();
    } else {
      navigation.goBack();
    }
  };

  return (
    <Animated.View
      style={[styles.container, glassShadow(isDarkMode, 'high'), press.style, style]}
    >
      <Pressable
        onPress={handlePress}
        {...press.handlers}
        accessibilityRole="button"
        accessibilityLabel="Go back"
      >
        <GlassSurface
          variant="chip"
          interactive
          bordered
          highlight
          fallbackColor={themeColors.surface.primary}
          style={[styles.surface, glassElevation('high')]}
        >
          <Icon name="arrow-back" size={24} color={themeColors.text.primary} />
        </GlassSurface>
      </Pressable>
    </Animated.View>
  );
};

const styles = StyleSheet.create({
  container: {
    position: 'absolute',
    top: 50,
    left: 20,
    width: 50,
    height: 50,
    borderRadius: 25,
    zIndex: 1000,
  },
  surface: {
    width: 50,
    height: 50,
    borderRadius: 25,
    justifyContent: 'center',
    alignItems: 'center',
  },
});

export default FloatingBackButton;
