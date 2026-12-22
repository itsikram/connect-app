import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Icon from 'react-native-vector-icons/MaterialIcons';
import ShareSheetFrame from '../share/ShareSheetFrame';
import type { Visibility } from '../../lib/connectShare/engine';
import { useShareColors } from './ui';

export const VISIBILITY_OPTIONS: { value: Visibility; title: string; text: string; icon: string }[] = [
  {
    value: 'everyone',
    title: 'Everyone nearby',
    text: 'Anyone with Connect Share open on your network can see your name and photo.',
    icon: 'visibility',
  },
  {
    value: 'connects',
    title: 'Connects only',
    text: 'Only your connects and your own devices see you. Others can still tap phones.',
    icon: 'people',
  },
  {
    value: 'hidden',
    title: 'Hidden',
    text: 'Nobody finds you in the list. You can still send, and receive by tapping phones.',
    icon: 'visibility-off',
  },
];

/** Who sees this phone in their nearby list while Connect Share is open. */
export default function VisibilitySheet({
  value,
  onChange,
  onClose,
}: {
  value: Visibility;
  onChange: (value: Visibility) => void;
  onClose: () => void;
}) {
  const c = useShareColors();
  return (
    <ShareSheetFrame title="Who can see you" onClose={onClose}>
      <View style={styles.list} accessibilityRole="radiogroup">
        {VISIBILITY_OPTIONS.map((option) => {
          const selected = option.value === value;
          return (
            <Pressable
              key={option.value}
              onPress={() => {
                onChange(option.value);
                onClose();
              }}
              style={({ pressed }) => [
                styles.option,
                { borderColor: selected ? c.primary : c.border, backgroundColor: selected ? c.tint : c.card },
                pressed && { opacity: 0.8 },
              ]}
              accessibilityRole="radio"
              accessibilityState={{ checked: selected }}
              accessibilityLabel={`${option.title}. ${option.text}`}
            >
              <View style={[styles.icon, { backgroundColor: selected ? c.primary : c.background }]}>
                <Icon name={option.icon} size={20} color={selected ? c.onPrimary : c.muted} />
              </View>
              <View style={styles.texts}>
                <Text style={[styles.title, { color: c.text }]}>{option.title}</Text>
                <Text style={[styles.text, { color: c.muted }]}>{option.text}</Text>
              </View>
              {selected ? <Icon name="check" size={20} color={c.primary} /> : null}
            </Pressable>
          );
        })}
        <Text style={[styles.foot, { color: c.muted }]}>
          You are only findable while this screen is open. Files always need your OK.
        </Text>
      </View>
    </ShareSheetFrame>
  );
}

const styles = StyleSheet.create({
  list: { gap: 10 },
  option: { flexDirection: 'row', alignItems: 'center', gap: 12, borderWidth: 1.5, borderRadius: 16, padding: 12 },
  icon: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  texts: { flex: 1 },
  title: { fontSize: 15, fontWeight: '700' },
  text: { fontSize: 13, lineHeight: 18, marginTop: 2 },
  foot: { fontSize: 12.5, lineHeight: 17, textAlign: 'center', marginTop: 4, paddingHorizontal: 8 },
});
