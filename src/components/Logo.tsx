import React from 'react';
import { StyleSheet, View } from 'react-native';
import AnimatedLogo from './AnimatedLogo';

const SIZES = { small: 40, medium: 60, large: 80, xlarge: 104 };

interface LogoProps {
  size?: keyof typeof SIZES;
  /** False while the screen is covered by another one. */
  active?: boolean;
  /** Keeps moving without a rest, for loading screens. */
  busy?: boolean;
}

/** The animated Connect logo, centred. Plays its entrance when it appears. */
const Logo: React.FC<LogoProps> = ({ size = 'medium', active = true, busy = false }) => (
  <View style={styles.container}>
    <AnimatedLogo size={SIZES[size]} active={active} busy={busy} replay />
  </View>
);

const styles = StyleSheet.create({
  container: {
    alignItems: 'center',
    justifyContent: 'center',
  },
});

export default Logo;
