import React, { useState } from 'react';
import { Alert, KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useNavigation } from '@react-navigation/native';
import Icon from 'react-native-vector-icons/MaterialIcons';
import { useTabBarScroll } from '../../contexts/HeaderVisibilityContext';
import { useTheme } from '../../contexts/ThemeContext';
import VoiceTextInput from '../../components/VoiceTextInput';
import { ToolHeader, openComposer, useStoredList } from './toolShared';
import { glassFill, glassHairline } from '../../theme/glass';
import GlassBackground from '../../components/glass/GlassBackground';

type Habit = {
  id: number;
  name: string;
  color: string;
  streak: number;
  longestStreak: number;
  records: Record<string, boolean>;
  createdAt: string;
};

const ACCENT = '#057A97';
const COLORS = ['#22C55E', '#84CC16', '#10B981', '#34D399', '#3B82F6', '#6366F1', '#8B5CF6', '#A855F7', '#F59E0B', '#F97316', '#EF4444', '#F43F5E'];

/** Local calendar day as YYYY-MM-DD, so a tick after midnight counts for the new day. */
const dayKey = (date: Date) =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;

/** Consecutive checked days ending today, or ending yesterday when today is not ticked yet. */
const currentStreak = (records: Record<string, boolean>) => {
  const cursor = new Date();
  if (!records[dayKey(cursor)]) cursor.setDate(cursor.getDate() - 1);
  let streak = 0;
  while (records[dayKey(cursor)]) {
    streak += 1;
    cursor.setDate(cursor.getDate() - 1);
  }
  return streak;
};

const completionRate = (records: Record<string, boolean>) => {
  const cursor = new Date();
  let done = 0;
  for (let i = 0; i < 30; i += 1) {
    if (records[dayKey(cursor)]) done += 1;
    cursor.setDate(cursor.getDate() - 1);
  }
  return Math.round((done / 30) * 100);
};

const Habits = () => {
  const tabBarScroll = useTabBarScroll();
  const navigation = useNavigation();
  const { colors } = useTheme();
  const [habits, setHabits] = useStoredList<Habit>('habitsApp');
  const [showForm, setShowForm] = useState(false);
  const [name, setName] = useState('');
  const [color, setColor] = useState(COLORS[0]);
  const today = dayKey(new Date());

  const createHabit = () => {
    if (!name.trim()) return;
    setHabits((current) => [
      ...current,
      { id: Date.now(), name: name.trim(), color, streak: 0, longestStreak: 0, records: {}, createdAt: new Date().toISOString() },
    ]);
    setName('');
    setShowForm(false);
  };

  const toggleToday = (id: number) => {
    setHabits((current) =>
      current.map((habit) => {
        if (habit.id !== id) return habit;
        const records = { ...habit.records };
        if (records[today]) delete records[today];
        else records[today] = true;
        const streak = currentStreak(records);
        return { ...habit, records, streak, longestStreak: Math.max(habit.longestStreak || 0, streak) };
      }),
    );
  };

  const deleteHabit = (habit: Habit) => {
    Alert.alert('Delete habit', `Are you sure you want to delete "${habit.name}"?`, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: () => setHabits((current) => current.filter((item) => item.id !== habit.id)) },
    ]);
  };

  return (
    <GlassBackground>
    <SafeAreaView edges={['left', 'right', 'bottom']} style={[styles.safe, { backgroundColor: 'transparent' }]}>
      <KeyboardAvoidingView style={styles.safe} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView {...tabBarScroll} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          <ToolHeader
            title="Habits"
            onBack={() => navigation.goBack()}
            right={
              <TouchableOpacity onPress={() => setShowForm((value) => !value)} style={[styles.primary, { backgroundColor: ACCENT }]} accessibilityRole="button">
                <Text style={styles.primaryText}>{showForm ? 'Cancel' : '+ New Habit'}</Text>
              </TouchableOpacity>
            }
          />

          {showForm && (
            <View style={[styles.card, { borderColor: glassHairline(colors), backgroundColor: glassFill(colors.surface.secondary) }]}>
              <Text style={[styles.formTitle, { color: colors.text.primary }]}>Create New Habit</Text>
              <VoiceTextInput
                value={name}
                onChangeText={setName}
                onSubmitEditing={createHabit}
                placeholder="Habit name..."
                placeholderTextColor={colors.text.tertiary}
                style={[styles.input, { color: colors.text.primary, borderColor: glassHairline(colors), backgroundColor: colors.background.primary }]}
                returnKeyType="done"
                accessibilityLabel="Habit name"
              />
              <View style={styles.swatches}>
                {COLORS.map((option) => (
                  <TouchableOpacity
                    key={option}
                    onPress={() => setColor(option)}
                    style={[styles.swatch, { backgroundColor: option, borderColor: color === option ? colors.text.primary : 'transparent' }]}
                    accessibilityRole="radio"
                    accessibilityState={{ selected: color === option }}
                    accessibilityLabel={`Colour ${option}`}
                  />
                ))}
              </View>
              <TouchableOpacity onPress={createHabit} style={[styles.primary, styles.selfStart, { backgroundColor: ACCENT }]} accessibilityRole="button">
                <Text style={styles.primaryText}>Create Habit</Text>
              </TouchableOpacity>
            </View>
          )}

          {habits.length === 0 ? (
            <View style={styles.empty}>
              <Icon name="trending-up" size={52} color={colors.primary} style={styles.emptyIcon} />
              <Text style={[styles.emptyTitle, { color: colors.text.primary }]}>No habits yet</Text>
              <Text style={[styles.muted, { color: colors.text.secondary }]}>Create your first habit to start building consistency!</Text>
            </View>
          ) : (
            habits.map((habit) => {
              const done = !!habit.records?.[today];
              const rate = completionRate(habit.records || {});
              const streak = currentStreak(habit.records || {});
              const habitColor = habit.color || ACCENT;
              return (
                <View key={habit.id} style={[styles.card, { borderColor: glassHairline(colors), backgroundColor: glassFill(colors.surface.secondary) }]}>
                  <View style={styles.cardHeader}>
                    <Text style={[styles.habitName, { color: habitColor }]} numberOfLines={2}>{habit.name}</Text>
                    <TouchableOpacity
                      onPress={() => deleteHabit(habit)}
                      style={[styles.small, { backgroundColor: colors.status.error + '22', borderColor: colors.status.error + '55' }]}
                      accessibilityRole="button"
                      accessibilityLabel={`Delete ${habit.name}`}
                    >
                      <Text style={[styles.smallText, { color: colors.status.error }]}>Delete</Text>
                    </TouchableOpacity>
                  </View>

                  <TouchableOpacity
                    onPress={() => toggleToday(habit.id)}
                    style={styles.checkRow}
                    accessibilityRole="checkbox"
                    accessibilityState={{ checked: done }}
                    accessibilityLabel={`${habit.name} done today`}
                  >
                    <View style={[styles.check, { borderColor: habitColor, backgroundColor: done ? habitColor : 'transparent' }]}>
                      {done && <Icon name="check" size={22} color="#FFFFFF" />}
                    </View>
                    <Text style={[styles.muted, { color: colors.text.secondary }]}>Tap to {done ? 'uncheck' : 'check'} for today</Text>
                  </TouchableOpacity>

                  <View style={[styles.bar, { backgroundColor: colors.border.primary }]}>
                    <View style={[styles.barFill, { width: `${rate}%`, backgroundColor: habitColor }]} />
                  </View>
                  <Text style={[styles.rate, { color: colors.text.secondary }]}>{rate}% completion (30 days)</Text>

                  <View style={styles.stats}>
                    <View style={styles.stat}>
                      <Text style={[styles.statValue, { color: colors.primary }]}>{streak}</Text>
                      <Text style={[styles.muted, { color: colors.text.secondary }]}>Current Streak</Text>
                    </View>
                    <View style={styles.stat}>
                      <Text style={[styles.statValue, { color: colors.primary }]}>{Math.max(habit.longestStreak || 0, streak)}</Text>
                      <Text style={[styles.muted, { color: colors.text.secondary }]}>Longest Streak</Text>
                    </View>
                    <TouchableOpacity
                      onPress={() =>
                        openComposer(
                          navigation,
                          done ? `Checked off ${habit.name} today${streak ? ` — ${streak}-day streak` : ''}.` : `Working on my ${habit.name} habit.`,
                        )
                      }
                      style={[styles.small, styles.pushRight, { borderColor: glassHairline(colors) }]}
                      accessibilityRole="button"
                      accessibilityLabel={`Share ${habit.name}`}
                    >
                      <Text style={[styles.smallText, { color: colors.text.primary }]}>Share</Text>
                    </TouchableOpacity>
                  </View>
                </View>
              );
            })
          )}
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
    </GlassBackground>
  );
};

const styles = StyleSheet.create({
  safe: { flex: 1 },
  content: { padding: 16, paddingBottom: 120 },
  primary: { borderRadius: 10, paddingHorizontal: 14, paddingVertical: 10 },
  primaryText: { color: '#FFFFFF', fontWeight: '700', fontSize: 14 },
  selfStart: { alignSelf: 'flex-start' },
  card: { borderWidth: 1, borderRadius: 14, padding: 14, marginBottom: 14, gap: 10 },
  formTitle: { fontSize: 18, fontWeight: '700' },
  input: { minHeight: 46, borderWidth: 1, borderRadius: 10, paddingHorizontal: 14, fontSize: 16 },
  swatches: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  swatch: { width: 34, height: 34, borderRadius: 17, borderWidth: 3 },
  cardHeader: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  habitName: { flex: 1, fontSize: 18, fontWeight: '700' },
  small: { borderWidth: 1, borderRadius: 6, paddingHorizontal: 10, paddingVertical: 6 },
  smallText: { fontSize: 12, fontWeight: '600' },
  checkRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  check: { width: 40, height: 40, borderRadius: 10, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
  bar: { height: 8, borderRadius: 4, overflow: 'hidden' },
  barFill: { height: 8, borderRadius: 4 },
  rate: { fontSize: 12, textAlign: 'right', marginTop: -4 },
  stats: { flexDirection: 'row', alignItems: 'center', gap: 20 },
  stat: { alignItems: 'flex-start' },
  pushRight: { marginLeft: 'auto' },
  statValue: { fontSize: 24, fontWeight: '700' },
  muted: { fontSize: 13 },
  empty: { alignItems: 'center', paddingVertical: 48 },
  emptyIcon: { marginBottom: 12 },
  emptyTitle: { fontSize: 22, fontWeight: '700', marginBottom: 8 },
});

export default Habits;
