import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../../contexts/ThemeContext';

/** How much is new in an account. Nothing when there is nothing. */
const CountBadge = ({ count }: { count: number }) => {
  const { colors } = useTheme();
  if (!count) return null;
  return (
    <View
      style={[styles.badge, { backgroundColor: colors.status.error }]}
      importantForAccessibility="no-hide-descendants"
      accessibilityElementsHidden
    >
      <Text style={styles.text} maxFontSizeMultiplier={1.2}>
        {count > 99 ? '99+' : count}
      </Text>
    </View>
  );
};

const styles = StyleSheet.create({
  badge: {
    minWidth: 22,
    height: 22,
    borderRadius: 11,
    paddingHorizontal: 6,
    alignItems: 'center',
    justifyContent: 'center',
  },
  text: { color: '#ffffff', fontSize: 12, fontWeight: '700' },
});

export default CountBadge;
