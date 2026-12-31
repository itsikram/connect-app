import React, { useEffect, useRef } from 'react';
import { BackHandler, Pressable, ScrollView, StyleSheet, Switch, Text, View } from 'react-native';
import { C } from '../chess/theme';

export interface MenuRow {
  label: string;
  testID: string;
  /** With `on` a row is a switch and leaves the menu open. */
  on?: boolean;
  danger?: boolean;
  disabled?: boolean;
  onPress: () => void;
}

/** What is not needed for every shot, from the button with three dots. It lies over the table, under the header. */
export const TableMenu: React.FC<{ rows: (MenuRow | false)[]; onClose: () => void }> = ({ rows, onClose }) => {
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    const back = BackHandler.addEventListener('hardwareBackPress', () => {
      close.current();
      return true;
    });
    return () => back.remove();
  }, []);
  return (
    <View style={styles.over} testID="carrom-menu">
      <Pressable style={styles.shade} onPress={onClose} accessibilityRole="button" accessibilityLabel="Close the menu" testID="carrom-menu-close" />
      <ScrollView style={styles.card} bounces={false} accessibilityViewIsModal>
        {rows.map((row, index) => {
          if (!row) return null;
          const { label, testID, on, danger, disabled, onPress } = row;
          const switches = on !== undefined;
          return (
            <Pressable
              key={testID}
              testID={testID}
              disabled={disabled}
              onPress={() => {
                if (!switches) onClose();
                onPress();
              }}
              style={({ pressed }) => [styles.row, index > 0 && styles.next, pressed && styles.pressed, disabled && styles.off]}
              accessibilityRole={switches ? 'switch' : 'button'}
              accessibilityLabel={label}
              accessibilityState={switches ? { checked: on, disabled: Boolean(disabled) } : { disabled: Boolean(disabled) }}
            >
              <Text style={[styles.label, danger && styles.danger]}>{label}</Text>
              {switches && (
                // The whole row is the switch.
                <View pointerEvents="none" importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
                  <Switch value={on} trackColor={{ true: C.accent, false: '#33465C' }} thumbColor="#FFFFFF" />
                </View>
              )}
            </Pressable>
          );
        })}
      </ScrollView>
    </View>
  );
};

const styles = StyleSheet.create({
  over: { ...StyleSheet.absoluteFill, zIndex: 5 },
  shade: { ...StyleSheet.absoluteFill, backgroundColor: 'rgba(4, 8, 14, 0.6)' },
  card: {
    position: 'absolute',
    top: 2,
    right: 10,
    width: 284,
    maxWidth: '94%',
    maxHeight: '96%',
    borderRadius: 18,
    borderWidth: 1,
    borderColor: C.line2,
    backgroundColor: C.raised2,
  },
  row: { minHeight: 52, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, paddingHorizontal: 18, paddingVertical: 8 },
  next: { borderTopWidth: 1, borderTopColor: C.line },
  pressed: { backgroundColor: 'rgba(255, 255, 255, 0.07)' },
  off: { opacity: 0.4 },
  label: { flexShrink: 1, color: C.text, fontSize: 16, fontWeight: '600' },
  danger: { color: C.danger },
});
