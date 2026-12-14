import React, { useState } from 'react';
import { Animated, View, Text, Pressable, TextInput, StyleSheet, ScrollView } from 'react-native';
import Modal from './SystemBarsModal';
import { glassFill, glassHairline } from '../theme/glass';
import GlassSheetFill, { useGlassFillColor } from './glass/GlassSheetFill';
import { useSheetSpring } from './glass/motion';

const OPTIONS = [
  'Friend', 'Best Friend', 'Family', 'Parent', 'Child', 'Sibling', 'Relative',
  'Partner', 'Spouse', 'Fiance', 'Dating', 'Ex-Partner', 'Neighbor',
  'Colleague', 'Manager', 'Mentor', 'Mentee', 'Classmate', 'Teacher', 'Student',
  'Business Partner', 'Client', 'Customer', 'Professional Contact',
  'Teammate', 'Club Member', 'Community Member', 'Roommate', 'Healthcare Provider',
  'Caregiver', 'Emergency Contact', 'Other',
];

export default function RelationshipPickerModal({ visible, onCancel, onSubmit, colors, loading }: any) {
  const [selected, setSelected] = useState<string[]>([]);
  const [other, setOther] = useState('');
  const toggle = (value: string) => setSelected(current => current.includes(value)
    ? current.filter(item => item !== value) : [...current, value]);
  const cardBg = useGlassFillColor(glassFill(colors.surface.primary));
  const spring = useSheetSpring(!!visible, 24);
  const submit = () => {
    const values = selected.filter(item => item !== 'Other');
    if (selected.includes('Other') && other.trim()) values.push(other.trim());
    if (values.length) onSubmit([...new Set(values)]);
  };
  return <Modal visible={visible} transparent animationType="fade">
    <View style={styles.backdrop}><Animated.View style={[styles.card, { backgroundColor: cardBg }, spring]}>
      <GlassSheetFill placement="center" />
      <Text style={[styles.title, { color: colors.text.primary }]}>Select relationship</Text>
      <Text style={{ color: colors.text.secondary, marginBottom: 16 }}>Choose one or more relationships.</Text>
      <ScrollView style={styles.scroll} contentContainerStyle={styles.options}>{OPTIONS.map(option => <Pressable key={option} style={styles.option} onPress={() => toggle(option)}>
        <View style={[styles.checkbox, selected.includes(option) && { backgroundColor: colors.primary }]} />
        <Text style={{ color: colors.text.primary }}>{option}</Text>
      </Pressable>)}</ScrollView>
      {selected.includes('Other') && <TextInput value={other} onChangeText={setOther} placeholder="Type relationship" maxLength={80}
        placeholderTextColor={colors.text.secondary} style={[styles.input, { color: colors.text.primary, borderColor: glassHairline(colors) }]} />}
      <View style={styles.actions}><Pressable onPress={onCancel}><Text style={{ color: colors.text.secondary }}>Cancel</Text></Pressable>
        <Pressable onPress={submit} disabled={loading || !selected.length || (selected.includes('Other') && !other.trim())}><Text style={{ color: colors.primary, fontWeight: '700' }}>{loading ? 'Saving...' : 'Continue'}</Text></Pressable></View>
    </Animated.View></View>
  </Modal>;
}
const styles = StyleSheet.create({ backdrop: { flex: 1, backgroundColor: '#0008', justifyContent: 'center', padding: 20 }, card: { borderRadius: 28, padding: 22, maxHeight: '90%' }, title: { fontSize: 20, fontWeight: '700', marginBottom: 5 }, scroll: { maxHeight: 420 }, options: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 }, option: { width: '46%', flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 6 }, checkbox: { width: 20, height: 20, borderRadius: 4, borderWidth: 1, borderColor: '#999' }, input: { borderWidth: 1, borderRadius: 8, padding: 10, marginTop: 12 }, actions: { flexDirection: 'row', justifyContent: 'flex-end', gap: 24, marginTop: 22 } });
