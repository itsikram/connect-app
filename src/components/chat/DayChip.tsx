import React from 'react';
import { StyleSheet, Text, View } from 'react-native';

/** The date between days in a chat: a small glass pill in the middle. */
export default function DayChip({ label, textColor }: { label: string; textColor: string }) {
  if (!label) return null;
  return (
    <View style={styles.row} accessibilityRole="header">
      <View style={styles.pill}>
        <Text style={[styles.text, { color: textColor }]}>{label}</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { alignItems: 'center', marginTop: 14, marginBottom: 6 },
  pill: {
    paddingHorizontal: 12,
    paddingVertical: 4,
    borderRadius: 12,
    backgroundColor: 'rgba(255,255,255,0.10)',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255,255,255,0.16)',
  },
  text: { fontSize: 12, fontWeight: '600', letterSpacing: 0.2 },
});
