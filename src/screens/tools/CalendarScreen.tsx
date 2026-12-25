import React, { useMemo, useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useNavigation } from '@react-navigation/native';
import DateTimePicker from '@react-native-community/datetimepicker';
import { useTabBarScroll } from '../../contexts/HeaderVisibilityContext';
import { useTheme } from '../../contexts/ThemeContext';
import VoiceTextInput from '../../components/VoiceTextInput';
import { ToolHeader, useStoredList } from './toolShared';
import { glassFill, glassHairline } from '../../theme/glass';
import GlassBackground from '../../components/glass/GlassBackground';

type CalendarEvent = { id: number; title: string; time: string; date: string; createdAt: string };

const ACCENT = '#057A97';
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

const sameDay = (a: Date, b: Date) => a.toDateString() === b.toDateString();
const toHHMM = (date: Date) => `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
const sortByTime = (a: CalendarEvent, b: CalendarEvent) => {
  if (a.time && b.time) return a.time.localeCompare(b.time);
  if (a.time) return -1;
  if (b.time) return 1;
  return 0;
};

const CalendarScreen = () => {
  const tabBarScroll = useTabBarScroll();
  const navigation = useNavigation();
  const { colors, isDarkMode } = useTheme();
  const [events, setEvents] = useStoredList<CalendarEvent>('calendarApp');
  const [month, setMonth] = useState(() => {
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth(), 1);
  });
  const [selected, setSelected] = useState<Date | null>(null);
  const [title, setTitle] = useState('');
  const [time, setTime] = useState('');
  const [showTimePicker, setShowTimePicker] = useState(false);

  const cells = useMemo(() => {
    const first = new Date(month.getFullYear(), month.getMonth(), 1).getDay();
    const count = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate();
    const days: (number | null)[] = Array.from({ length: first }, () => null);
    for (let day = 1; day <= count; day += 1) days.push(day);
    while (days.length % 7) days.push(null);
    return days;
  }, [month]);

  const today = new Date();
  const focusDate = selected || today;
  const focusEvents = events.filter((event) => sameDay(new Date(event.date), focusDate)).sort(sortByTime);
  const focusIsToday = sameDay(focusDate, today);

  const pickDay = (day: number) => {
    setSelected(new Date(month.getFullYear(), month.getMonth(), day));
    setTitle('');
    setTime('');
  };

  const addEvent = () => {
    if (!selected || !title.trim()) return;
    setEvents((current) => [
      ...current,
      { id: Date.now(), title: title.trim(), time, date: selected.toISOString(), createdAt: new Date().toISOString() },
    ]);
    setTitle('');
    setTime('');
  };

  const inputStyle = [styles.input, { color: colors.text.primary, backgroundColor: colors.background.primary, borderColor: glassHairline(colors) }];

  return (
    <GlassBackground>
    <SafeAreaView edges={['left', 'right', 'bottom']} style={[styles.safe, { backgroundColor: 'transparent' }]}>
      <KeyboardAvoidingView style={styles.safe} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView {...tabBarScroll} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          <ToolHeader title="Calendar" onBack={() => navigation.goBack()} />

          <View style={styles.monthNav}>
            <NavButton label="← Prev" onPress={() => setMonth(new Date(month.getFullYear(), month.getMonth() - 1, 1))} />
            <Text style={[styles.monthTitle, { color: colors.text.primary }]}>
              {MONTHS[month.getMonth()]} {month.getFullYear()}
            </Text>
            <NavButton label="Next →" onPress={() => setMonth(new Date(month.getFullYear(), month.getMonth() + 1, 1))} />
          </View>

          <View style={[styles.grid, { borderColor: glassHairline(colors), backgroundColor: glassFill(colors.surface.secondary) }]}>
            {DAYS.map((day) => (
              <Text key={day} style={[styles.dayHeader, { color: colors.text.secondary }]}>{day}</Text>
            ))}
            {cells.map((day, i) => {
              if (day === null) return <View key={`empty-${i}`} style={styles.cell} />;
              const date = new Date(month.getFullYear(), month.getMonth(), day);
              const isToday = sameDay(date, today);
              const isSelected = !!selected && sameDay(date, selected);
              const hasEvents = events.some((event) => sameDay(new Date(event.date), date));
              return (
                <TouchableOpacity
                  key={day}
                  onPress={() => pickDay(day)}
                  style={styles.cell}
                  accessibilityRole="button"
                  accessibilityLabel={`${date.toDateString()}${hasEvents ? ', has events' : ''}`}
                  accessibilityState={{ selected: isSelected }}
                >
                  <View
                    style={[
                      styles.dayCircle,
                      isToday && { backgroundColor: ACCENT },
                      isSelected && !isToday && { borderColor: colors.primary, borderWidth: 2 },
                    ]}
                  >
                    <Text style={[styles.dayNumber, { color: isToday ? '#FFFFFF' : colors.text.primary }]}>{day}</Text>
                  </View>
                  <View style={[styles.dot, { backgroundColor: hasEvents ? colors.primary : 'transparent' }]} />
                </TouchableOpacity>
              );
            })}
          </View>

          <View style={[styles.panel, { borderColor: glassHairline(colors), backgroundColor: glassFill(colors.surface.secondary) }]}>
            <Text style={[styles.panelTitle, { color: colors.text.primary }]}>
              {focusIsToday ? "Today's Events" : focusDate.toLocaleDateString()} ({focusEvents.length})
            </Text>

            {selected && (
              <View style={styles.form}>
                <Text style={[styles.muted, { color: colors.text.secondary }]}>Add event for {selected.toLocaleDateString()}</Text>
                <VoiceTextInput
                  value={title}
                  onChangeText={setTitle}
                  onSubmitEditing={addEvent}
                  placeholder="Event title..."
                  placeholderTextColor={colors.text.tertiary}
                  style={inputStyle}
                  returnKeyType="done"
                  accessibilityLabel="Event title"
                />
                <View style={styles.formRow}>
                  <TouchableOpacity
                    onPress={() => setShowTimePicker(true)}
                    style={[styles.timeButton, { borderColor: glassHairline(colors) }]}
                    accessibilityRole="button"
                  >
                    <Text style={{ color: colors.text.primary }}>{time ? `Time: ${time}` : 'Time (optional)'}</Text>
                  </TouchableOpacity>
                  {!!time && (
                    <TouchableOpacity onPress={() => setTime('')} accessibilityRole="button" accessibilityLabel="Clear time">
                      <Text style={{ color: colors.status.error, fontWeight: '600' }}>Clear</Text>
                    </TouchableOpacity>
                  )}
                </View>
                {showTimePicker && (
                  <DateTimePicker
                    value={new Date()}
                    mode="time"
                    themeVariant={isDarkMode ? 'dark' : 'light'}
                    onChange={(_, value) => {
                      setShowTimePicker(Platform.OS === 'ios');
                      if (value) setTime(toHHMM(value));
                    }}
                  />
                )}
                <View style={styles.formRow}>
                  <TouchableOpacity onPress={addEvent} style={[styles.primary, { backgroundColor: ACCENT }]} accessibilityRole="button">
                    <Text style={styles.primaryText}>Add Event</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    onPress={() => {
                      setSelected(null);
                      setShowTimePicker(false);
                    }}
                    style={[styles.secondary, { borderColor: glassHairline(colors) }]}
                    accessibilityRole="button"
                  >
                    <Text style={{ color: colors.text.primary, fontWeight: '600' }}>Cancel</Text>
                  </TouchableOpacity>
                </View>
              </View>
            )}

            {focusEvents.length === 0 ? (
              <Text style={[styles.muted, styles.emptyText, { color: colors.text.secondary }]}>
                {focusIsToday ? 'No events scheduled for today' : 'No events on this day'}
              </Text>
            ) : (
              focusEvents.map((event) => (
                <View key={event.id} style={[styles.event, { borderColor: glassHairline(colors), backgroundColor: colors.background.primary }]}>
                  <View style={styles.flex}>
                    <Text style={[styles.eventTitle, { color: colors.text.primary }]}>{event.title}</Text>
                    {!!event.time && <Text style={[styles.muted, { color: colors.text.secondary }]}>{event.time}</Text>}
                  </View>
                  <TouchableOpacity
                    onPress={() => setEvents((current) => current.filter((item) => item.id !== event.id))}
                    style={[styles.delete, { backgroundColor: colors.status.error + '22', borderColor: colors.status.error + '55' }]}
                    accessibilityRole="button"
                    accessibilityLabel={`Delete ${event.title}`}
                  >
                    <Text style={{ color: colors.status.error, fontSize: 12, fontWeight: '600' }}>Delete</Text>
                  </TouchableOpacity>
                </View>
              ))
            )}
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
    </GlassBackground>
  );
};

const NavButton = ({ label, onPress }: { label: string; onPress: () => void }) => {
  const { colors } = useTheme();
  return (
    <TouchableOpacity
      onPress={onPress}
      style={[styles.secondary, { borderColor: glassHairline(colors), backgroundColor: glassFill(colors.surface.secondary) }]}
      accessibilityRole="button"
    >
      <Text style={{ color: colors.text.primary, fontWeight: '600' }}>{label}</Text>
    </TouchableOpacity>
  );
};

const styles = StyleSheet.create({
  safe: { flex: 1 },
  flex: { flex: 1 },
  content: { padding: 16, paddingBottom: 120 },
  monthNav: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 14 },
  monthTitle: { fontSize: 18, fontWeight: '700' },
  grid: { flexDirection: 'row', flexWrap: 'wrap', borderWidth: 1, borderRadius: 14, paddingVertical: 8 },
  dayHeader: { width: `${100 / 7}%`, textAlign: 'center', fontSize: 12, fontWeight: '600', paddingVertical: 6 },
  cell: { width: `${100 / 7}%`, alignItems: 'center', paddingVertical: 4 },
  dayCircle: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  dayNumber: { fontSize: 15, fontWeight: '600' },
  dot: { width: 6, height: 6, borderRadius: 3, marginTop: 2 },
  panel: { borderWidth: 1, borderRadius: 14, padding: 14, marginTop: 16, gap: 10 },
  panelTitle: { fontSize: 18, fontWeight: '700' },
  form: { gap: 10 },
  formRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  input: { minHeight: 46, borderWidth: 1, borderRadius: 10, paddingHorizontal: 14, fontSize: 16 },
  timeButton: { borderWidth: 1, borderRadius: 10, paddingHorizontal: 14, paddingVertical: 10 },
  primary: { borderRadius: 10, paddingHorizontal: 18, paddingVertical: 11 },
  primaryText: { color: '#FFFFFF', fontWeight: '700' },
  secondary: { borderWidth: 1, borderRadius: 10, paddingHorizontal: 14, paddingVertical: 10 },
  muted: { fontSize: 13 },
  emptyText: { textAlign: 'center', paddingVertical: 18 },
  event: { flexDirection: 'row', alignItems: 'center', gap: 10, borderWidth: 1, borderRadius: 10, padding: 12 },
  eventTitle: { fontSize: 15, fontWeight: '600', marginBottom: 2 },
  delete: { borderWidth: 1, borderRadius: 6, paddingHorizontal: 9, paddingVertical: 6 },
});

export default CalendarScreen;
