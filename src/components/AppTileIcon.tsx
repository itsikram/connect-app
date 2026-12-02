import React from 'react';
import { StyleProp, StyleSheet, View, ViewStyle } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { FontAwesome5 } from '@expo/vector-icons';
import Icon from 'react-native-vector-icons/MaterialIcons';

interface AppTileIconProps {
  /** Material icon name (used when no faIcon is given). */
  icon?: string;
  /** Font Awesome 5 icon name, as on the web menu. */
  faIcon?: string;
  brand?: boolean;
  /** Gradient like the web tiles; falls back to the solid `color`. */
  colors?: [string, string];
  color?: string;
  size: number;
  style: StyleProp<ViewStyle>;
  children?: React.ReactNode;
}

/** Rounded app tile icon: web-style gradient + Font Awesome, or solid + Material. */
const AppTileIcon: React.FC<AppTileIconProps> = ({
  icon,
  faIcon,
  brand,
  colors,
  color,
  size,
  style,
  children,
}) => {
  const glyph = children ?? (
    faIcon ? (
      <FontAwesome5 name={faIcon} size={size - 2} color="#FFFFFF" brand={brand} solid={!brand} />
    ) : (
      <Icon name={icon || 'apps'} size={size} color="#FFFFFF" />
    )
  );

  if (colors) {
    return (
      <LinearGradient
        colors={colors}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={[style, styles.center]}
      >
        {glyph}
      </LinearGradient>
    );
  }
  return <View style={[style, styles.center, { backgroundColor: color }]}>{glyph}</View>;
};

const styles = StyleSheet.create({
  center: {
    alignItems: 'center',
    justifyContent: 'center',
  },
});

export default AppTileIcon;
