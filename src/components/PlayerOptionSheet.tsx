import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Icon from 'react-native-vector-icons/MaterialIcons';
import Modal from './SystemBarsModal';
import { useWatchTokens } from '../theme/watchTokens';

export type PlayerOption<T> = { value: T; label: string; hint?: string };

type Props<T> = {
  visible: boolean;
  title: string;
  subtitle?: string;
  options: PlayerOption<T>[];
  selected: T;
  onSelect: (value: T) => void;
  onClose: () => void;
};

/** Bottom sheet with one list of choices (speed, sleep timer). */
export default function PlayerOptionSheet<T extends string | number>({
  visible,
  title,
  subtitle,
  options,
  selected,
  onSelect,
  onClose,
}: Props<T>) {
  const t = useWatchTokens();
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose} accessibilityLabel="Close" />
      <View style={[styles.sheet, { backgroundColor: t.surface, borderColor: t.border }]}>
        <View style={[styles.grabber, { backgroundColor: t.chipBorder || t.border }]} />
        <Text style={[styles.title, { color: t.text }]}>{title}</Text>
        {subtitle ? <Text style={[styles.subtitle, { color: t.muted }]}>{subtitle}</Text> : null}
        {options.map(option => {
          const active = option.value === selected;
          return (
            <Pressable
              key={String(option.value)}
              style={({ pressed }) => [
                styles.row,
                active && { backgroundColor: t.primarySoft },
                pressed && !active && { backgroundColor: t.overlay },
              ]}
              onPress={() => {
                onSelect(option.value);
                onClose();
              }}
              accessibilityRole="radio"
              accessibilityState={{ checked: active }}
            >
              <View style={styles.rowText}>
                <Text style={[styles.label, { color: active ? t.primary : t.text }]}>{option.label}</Text>
                {option.hint ? <Text style={[styles.hint, { color: t.muted }]}>{option.hint}</Text> : null}
              </View>
              {active ? <Icon name="check" size={20} color={t.primary} /> : null}
            </Pressable>
          );
        })}
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { ...StyleSheet.absoluteFill, backgroundColor: 'rgba(0,0,0,0.4)' },
  sheet: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    paddingHorizontal: 12,
    paddingTop: 8,
    paddingBottom: 28,
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
    borderWidth: StyleSheet.hairlineWidth,
  },
  grabber: { alignSelf: 'center', width: 38, height: 4, borderRadius: 2, marginBottom: 12 },
  title: { fontSize: 17, fontWeight: '700', paddingHorizontal: 8 },
  subtitle: { fontSize: 12, paddingHorizontal: 8, marginTop: 2, marginBottom: 6 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 48,
    paddingHorizontal: 12,
    borderRadius: 12,
    marginTop: 2,
  },
  rowText: { flex: 1 },
  label: { fontSize: 15, fontWeight: '600' },
  hint: { fontSize: 12, marginTop: 1 },
});
