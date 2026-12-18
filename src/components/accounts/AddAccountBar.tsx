import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import Icon from 'react-native-vector-icons/Ionicons';
import { useTheme } from '../../contexts/ThemeContext';

/** On top of login and sign-up while another account stays signed in. */
const AddAccountBar = ({ onBack, disabled }: { onBack: () => void; disabled?: boolean }) => {
  const { colors } = useTheme();
  return (
    <View style={styles.bar}>
      <TouchableOpacity
        onPress={onBack}
        disabled={disabled}
        hitSlop={12}
        style={styles.back}
        accessibilityRole="button"
        accessibilityLabel="Back to Connect"
      >
        <Icon name="chevron-back" size={24} color={colors.primary} />
        <Text style={[styles.backText, { color: colors.primary }]}>Back</Text>
      </TouchableOpacity>
    </View>
  );
};

const styles = StyleSheet.create({
  bar: { width: '100%', flexDirection: 'row', marginBottom: 8 },
  back: { flexDirection: 'row', alignItems: 'center', minHeight: 44, marginLeft: -8 },
  backText: { fontSize: 16, fontWeight: '700' },
});

export default AddAccountBar;
