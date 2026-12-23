import React from 'react';
import { StyleSheet, Text, View, TextStyle, ViewStyle } from 'react-native';
import { MaterialIcons as Icon } from '@expo/vector-icons';

type VerifiedNameProps = {
  name: string;
  verified?: boolean;
  verifiedColor?: string;
  textStyle?: TextStyle | TextStyle[];
  style?: ViewStyle | ViewStyle[];
  numberOfLines?: number;
};

const VerifiedName = ({
  name,
  verified = false,
  verifiedColor = '#06ACCE',
  textStyle,
  style,
  numberOfLines,
}: VerifiedNameProps) => (
  <View style={[styles.row, style]}>
    <Text style={[styles.name, textStyle]} numberOfLines={numberOfLines}>
      {name}
    </Text>
    {verified ? (
      <Icon
        name="verified"
        size={16}
        color={verifiedColor}
        accessibilityLabel="Verified profile"
        accessibilityRole="image"
        style={styles.icon}
      />
    ) : null}
  </View>
);

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    minWidth: 0,
  },
  // A long name wraps or is cut instead of running over what is next to it.
  name: {
    flexShrink: 1,
  },
  icon: {
    marginLeft: 5,
  },
});

export default VerifiedName;
