import React, { useCallback, useMemo, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Icon from 'react-native-vector-icons/MaterialIcons';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import DateTimePicker from '@react-native-community/datetimepicker';
import { useTabBarScroll } from '../contexts/HeaderVisibilityContext';
import { useTheme } from '../contexts/ThemeContext';
import api from '../lib/api';
import VoiceTextInput from '../components/VoiceTextInput';
import { RootState } from '../store';
import { useSelector } from 'react-redux';
import { glassFill, glassHairline } from '../theme/glass';
import GlassBackground from '../components/glass/GlassBackground';

type Task = {
  _id: string;
  text: string;
  completed: boolean;
  taskTime?: string;
};

type Filter = 'all' | 'active' | 'completed';

const taskMemoryCache = new Map<string, Task[]>();

const getTaskCacheKey = (profileId?: string) => `cached_tasks_${profileId || 'unknown'}`;

const saveCachedTasks = async (cacheKey: string, nextTasks: Task[]) => {
  taskMemoryCache.set(cacheKey, nextTasks);
  try {
    await AsyncStorage.setItem(cacheKey, JSON.stringify(nextTasks));
  } catch (error) {
    console.error('Error caching tasks:', error);
  }
};

const Tasks = () => {
  const tabBarScroll = useTabBarScroll();
  const navigation = useNavigation();
  const { colors: themeColors, isDarkMode } = useTheme();
  const profileId = useSelector((state: RootState) => state.profile?._id);
  const taskCacheKey = getTaskCacheKey(profileId ? String(profileId) : undefined);
  const [tasks, setTasks] = useState<Task[]>(() => taskMemoryCache.get(taskCacheKey) || []);
  const [newTask, setNewTask] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const [loading, setLoading] = useState(() => !taskMemoryCache.has(taskCacheKey));
  const [taskTime, setTaskTime] = useState<Date | null>(null);
  const [showTaskPicker, setShowTaskPicker] = useState(false);
  const [taskTimePickerId, setTaskTimePickerId] = useState<string | null>(null);

  const updateTasks = useCallback((nextTasks: Task[]) => {
    setTasks(nextTasks);
    void saveCachedTasks(taskCacheKey, nextTasks);
  }, [taskCacheKey]);

  const loadTasks = useCallback(async () => {
    const cachedTasks = taskMemoryCache.get(taskCacheKey);
    if (cachedTasks) {
      setTasks(cachedTasks);
      setLoading(false);
    } else {
      setTasks([]);
      setLoading(true);
      try {
        const storedTasks = await AsyncStorage.getItem(taskCacheKey);
        if (storedTasks) {
          const parsedTasks: unknown = JSON.parse(storedTasks);
          if (Array.isArray(parsedTasks)) {
            const validTasks = parsedTasks as Task[];
            taskMemoryCache.set(taskCacheKey, validTasks);
            setTasks(validTasks);
            setLoading(false);
          }
        }
      } catch (error) {
        console.error('Error loading cached tasks:', error);
      }
    }

    try {
      const response = await api.get('/tasks');
      if (response.data.success) {
        updateTasks(response.data.tasks || []);
      }
    } catch (error) {
      console.error('Error loading tasks:', error);
      if (!taskMemoryCache.has(taskCacheKey)) {
        Alert.alert('Tasks', 'Failed to load tasks.');
      }
    } finally {
      setLoading(false);
    }
  }, [taskCacheKey, updateTasks]);

  useFocusEffect(
    useCallback(() => {
      loadTasks();
    }, [loadTasks])
  );

  const filteredTasks = useMemo(
    () =>
      tasks.filter((task) => {
        if (filter === 'active') return !task.completed;
        if (filter === 'completed') return task.completed;
        return true;
      }),
    [filter, tasks]
  );
  const activeTasksCount = tasks.filter((task) => !task.completed).length;
  const completedTasksCount = tasks.filter((task) => task.completed).length;

  const handleAddTask = useCallback(async () => {
    const text = newTask.trim();
    if (!text) return;
    try {
      const response = await api.post('/tasks', {
        text,
        taskTime: taskTime ? taskTime.toISOString() : null,
      });
      if (response.data.success) {
        setTasks((current) => {
          const nextTasks = [response.data.task, ...current];
          void saveCachedTasks(taskCacheKey, nextTasks);
          return nextTasks;
        });
        setNewTask('');
        setTaskTime(null);
      }
    } catch (error) {
      console.error('Error creating task:', error);
      Alert.alert('Tasks', 'Failed to create task.');
    }
  }, [newTask, taskTime, taskCacheKey]);

  const handleToggleTask = useCallback(async (id: string) => {
    const task = tasks.find((item) => item._id === id);
    if (!task) return;
    const completed = !task.completed;
    setTasks((current) => {
      const nextTasks = current.map((item) => item._id === id ? { ...item, completed } : item);
      void saveCachedTasks(taskCacheKey, nextTasks);
      return nextTasks;
    });
    try {
      const response = await api.put(`/tasks/${id}`, { completed });
      if (response.data.success) {
        setTasks((current) => {
          const nextTasks = current.map((item) => item._id === id ? response.data.task : item);
          void saveCachedTasks(taskCacheKey, nextTasks);
          return nextTasks;
        });
      }
    } catch (error) {
      console.error('Error updating task:', error);
      Alert.alert('Tasks', 'Failed to update task.');
      loadTasks();
    }
  }, [loadTasks, taskCacheKey, tasks]);

  const handleTaskTimeChange = useCallback(async (id: string, value: Date | null) => {
    try {
      const response = await api.put(`/tasks/${id}`, {
        taskTime: value ? value.toISOString() : null,
      });
      if (response.data.success) {
        setTasks((current) => {
          const nextTasks = current.map((task) => task._id === id ? response.data.task : task);
          void saveCachedTasks(taskCacheKey, nextTasks);
          return nextTasks;
        });
      }
    } catch (error) {
      console.error('Error updating task reminder:', error);
      Alert.alert('Tasks', 'Failed to update task time.');
      loadTasks();
    }
  }, [loadTasks, taskCacheKey]);

  const handleDeleteTask = useCallback(async (id: string) => {
    try {
      const response = await api.delete(`/tasks/${id}`);
      if (response.data.success) {
        setTasks((current) => {
          const nextTasks = current.filter((task) => task._id !== id);
          void saveCachedTasks(taskCacheKey, nextTasks);
          return nextTasks;
        });
      }
    } catch (error) {
      console.error('Error deleting task:', error);
      Alert.alert('Tasks', 'Failed to delete task.');
    }
  }, [taskCacheKey]);

  const handleClearCompleted = useCallback(async () => {
    try {
      const response = await api.delete('/tasks/completed/all');
      if (response.data.success) {
        setTasks((current) => {
          const nextTasks = current.filter((task) => !task.completed);
          void saveCachedTasks(taskCacheKey, nextTasks);
          return nextTasks;
        });
      }
    } catch (error) {
      console.error('Error clearing completed tasks:', error);
      Alert.alert('Tasks', 'Failed to clear completed tasks.');
    }
  }, [taskCacheKey]);

  const title = filter === 'completed' ? 'No completed tasks' : filter === 'active' ? 'No active tasks' : 'No tasks yet';

  return (
    <GlassBackground>
    <SafeAreaView
      edges={['left', 'right', 'bottom']}
      style={[styles.safe, { backgroundColor: 'transparent' }]}
    >
      <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView
          {...tabBarScroll}
          contentContainerStyle={styles.content}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          <View style={styles.header}>
            <TouchableOpacity
              onPress={() => navigation.goBack()}
              style={[styles.backButton, { backgroundColor: glassFill(themeColors.surface.secondary), borderColor: glassHairline(themeColors) }]}
              accessibilityRole="button"
              accessibilityLabel="Go back"
            >
              <Icon name="arrow-back" size={18} color={themeColors.text.primary} />
              <Text style={[styles.backText, { color: themeColors.text.primary }]}>Back</Text>
            </TouchableOpacity>
            <Text style={[styles.heading, { color: themeColors.text.primary }]}>Tasks</Text>
          </View>

          {tasks.length > 0 && (
            <View style={styles.stats}>
              <Stat label="Total" value={tasks.length} colors={themeColors} />
              <Stat label="Active" value={activeTasksCount} colors={themeColors} />
              <Stat label="Completed" value={completedTasksCount} colors={themeColors} />
            </View>
          )}

          <View style={styles.inputRow}>
            <VoiceTextInput
              value={newTask}
              onChangeText={setNewTask}
              onSubmitEditing={handleAddTask}
              placeholder="Add a new task..."
              placeholderTextColor={themeColors.text.tertiary}
              style={[styles.input, { color: themeColors.text.primary, backgroundColor: glassFill(themeColors.surface.secondary), borderColor: glassHairline(themeColors) }]}
              returnKeyType="done"
              accessibilityLabel="New task"
            />
            <TouchableOpacity onPress={handleAddTask} style={[styles.addButton, { backgroundColor: themeColors.status.success }]} accessibilityRole="button">
              <Text style={styles.addButtonText}>Add Task</Text>
            </TouchableOpacity>
          </View>
          <View style={styles.reminderRow}>
            <TouchableOpacity
              onPress={() => setShowTaskPicker(true)}
              style={[styles.reminderButton, { backgroundColor: glassFill(themeColors.surface.secondary), borderColor: glassHairline(themeColors) }]}
              accessibilityRole="button"
              accessibilityLabel="Set task date and time"
            >
              <Icon name="notifications-none" size={18} color={themeColors.text.primary} />
              <Text style={[styles.reminderText, { color: themeColors.text.primary }]}>
                {taskTime ? `Schedule for ${taskTime.toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}` : 'Set task date and time'}
              </Text>
            </TouchableOpacity>
            {taskTime && (
              <TouchableOpacity onPress={() => setTaskTime(null)} accessibilityRole="button" accessibilityLabel="Clear task time">
                <Text style={[styles.clearReminderText, { color: themeColors.status.error }]}>Clear</Text>
              </TouchableOpacity>
            )}
          </View>
          <Text style={[styles.scheduleHint, { color: themeColors.text.secondary }]}>
            Alerts arrive 30 minutes before, 15 minutes before, and at the scheduled time.
          </Text>
          {showTaskPicker && (
            <DateTimePicker
              value={taskTime || new Date(Date.now() + 60 * 60 * 1000)}
              mode="datetime"
              textColor={themeColors.text.primary}
              themeVariant={isDarkMode ? 'dark' : 'light'}
              onChange={(_, value) => {
                setShowTaskPicker(Platform.OS === 'ios');
                if (value) setTaskTime(value);
              }}
            />
          )}

          {tasks.length > 0 && (
            <View style={styles.filters}>
              {(['all', 'active', 'completed'] as Filter[]).map((item) => {
                const count = item === 'all' ? tasks.length : item === 'active' ? activeTasksCount : completedTasksCount;
                return (
                  <TouchableOpacity
                    key={item}
                    onPress={() => setFilter(item)}
                    style={[styles.filterButton, { backgroundColor: filter === item ? themeColors.status.success : glassFill(themeColors.surface.secondary), borderColor: filter === item ? themeColors.status.success : glassHairline(themeColors) }]}
                    accessibilityRole="button"
                    accessibilityState={{ selected: filter === item }}
                  >
                    <Text style={[styles.filterText, { color: filter === item ? '#FFFFFF' : themeColors.text.primary }]}>
                      {item[0].toUpperCase() + item.slice(1)} ({count})
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          )}

          {loading ? (
            <View style={styles.emptyState}>
              <ActivityIndicator color={themeColors.primary} />
              <Text style={[styles.emptyText, { color: themeColors.text.secondary }]}>Loading tasks...</Text>
            </View>
          ) : filteredTasks.length === 0 ? (
            <View style={styles.emptyState}>
              <Text style={styles.emptyIcon}>{filter === 'active' ? '📋' : '✅'}</Text>
              <Text style={[styles.emptyTitle, { color: themeColors.text.primary }]}>{title}</Text>
              {filter === 'all' && <Text style={[styles.emptyText, { color: themeColors.text.secondary }]}>Add your first task to get started!</Text>}
            </View>
          ) : (
            <>
              <View style={styles.taskList}>
                {filteredTasks.map((task) => (
                  <View key={task._id} style={[styles.taskItem, { backgroundColor: glassFill(themeColors.surface.secondary), borderColor: glassHairline(themeColors), opacity: task.completed ? 0.6 : 1 }]}>
                    <Pressable
                      onPress={() => handleToggleTask(task._id)}
                      style={[styles.checkbox, task.completed && { backgroundColor: themeColors.status.success, borderColor: themeColors.status.success }]}
                      accessibilityRole="checkbox"
                      accessibilityState={{ checked: task.completed }}
                    >
                      {task.completed && <Icon name="check" size={15} color="#FFFFFF" />}
                    </Pressable>
                    <View style={styles.taskDetails}>
                      <Text style={[styles.taskText, { color: themeColors.text.primary }, task.completed && styles.completedText]}>{task.text}</Text>
                      {task.taskTime && (
                        <Text style={[styles.reminderMeta, { color: themeColors.text.secondary }]}>
                          Alerts 30 min before, 15 min before, and at {new Date(task.taskTime).toLocaleString()}
                        </Text>
                      )}
                      <TouchableOpacity
                        onPress={() => setTaskTimePickerId(task._id)}
                        style={[styles.taskReminderButton, { borderColor: glassHairline(themeColors) }]}
                        accessibilityRole="button"
                        accessibilityLabel={`Set task time for ${task.text}`}
                      >
                        <Icon name="schedule" size={14} color={themeColors.text.primary} />
                        <Text style={[styles.taskReminderButtonText, { color: themeColors.text.primary }]}>
                          {task.taskTime ? new Date(task.taskTime).toLocaleString([], { dateStyle: 'short', timeStyle: 'short' }) : 'Set time'}
                        </Text>
                      </TouchableOpacity>
                    </View>
                    <TouchableOpacity onPress={() => handleDeleteTask(task._id)} style={[styles.deleteButton, { backgroundColor: themeColors.status.error + '22', borderColor: themeColors.status.error + '55' }]} accessibilityRole="button">
                      <Text style={[styles.deleteText, { color: themeColors.status.error }]}>Delete</Text>
                    </TouchableOpacity>
                  </View>
                ))}
              </View>
              {taskTimePickerId && (() => {
                const task = tasks.find((item) => item._id === taskTimePickerId);
                if (!task) return null;
                const value = task.taskTime ? new Date(task.taskTime) : new Date(Date.now() + 60 * 60 * 1000);
                return (
                  <DateTimePicker
                    value={value}
                    mode="datetime"
                    textColor={themeColors.text.primary}
                    themeVariant={isDarkMode ? 'dark' : 'light'}
                    onChange={(_, selected) => {
                      setTaskTimePickerId(Platform.OS === 'ios' ? task._id : null);
                      if (selected) handleTaskTimeChange(task._id, selected);
                    }}
                  />
                );
              })()}
              {completedTasksCount > 0 && (
                <TouchableOpacity onPress={handleClearCompleted} style={[styles.clearButton, { backgroundColor: themeColors.status.error + '22', borderColor: themeColors.status.error + '55' }]} accessibilityRole="button">
                  <Text style={[styles.deleteText, { color: themeColors.status.error }]}>Clear Completed ({completedTasksCount})</Text>
                </TouchableOpacity>
              )}
            </>
          )}
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
    </GlassBackground>
  );
};

type ThemeColors = ReturnType<typeof useTheme>['colors'];

const Stat = ({ label, value, colors }: { label: string; value: number; colors: ThemeColors }) => (
  <View style={[styles.stat, { backgroundColor: glassFill(colors.surface.secondary), borderColor: glassHairline(colors) }]}>
    <Text style={[styles.statText, { color: colors.text.primary }]}>{label}: <Text style={styles.statValue}>{value}</Text></Text>
  </View>
);

const styles = StyleSheet.create({
  safe: { flex: 1 },
  flex: { flex: 1 },
  content: { padding: 16, paddingBottom: 120 },
  header: { flexDirection: 'row', alignItems: 'center', gap: 14, marginBottom: 18 },
  backButton: { flexDirection: 'row', alignItems: 'center', gap: 6, borderWidth: 1, borderRadius: 8, paddingHorizontal: 12, paddingVertical: 8 },
  backText: { fontSize: 14, fontWeight: '500' },
  heading: { fontSize: 30, fontWeight: '700' },
  stats: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 18 },
  stat: { borderWidth: 1, borderRadius: 8, paddingHorizontal: 12, paddingVertical: 8 },
  statText: { fontSize: 13 },
  statValue: { fontWeight: '700' },
  inputRow: { flexDirection: 'row', gap: 10, marginBottom: 20 },
  reminderRow: { flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: -10, marginBottom: 28 },
  reminderButton: { flexDirection: 'row', alignItems: 'center', gap: 8, borderWidth: 1, borderRadius: 8, paddingHorizontal: 12, paddingVertical: 9, marginBottom: 0 },
  reminderText: { fontSize: 13, fontWeight: '600' },
  clearReminderText: { fontSize: 13, fontWeight: '600' },
  scheduleHint: { fontSize: 12, lineHeight: 18, marginTop: -10, marginBottom: 18 },
  input: { flex: 1, minHeight: 48, borderWidth: 1, borderRadius: 12, paddingHorizontal: 16, fontSize: 16,  },
  addButton: { justifyContent: 'center', borderRadius: 12, paddingHorizontal: 16 },
  addButtonText: { color: '#FFFFFF', fontSize: 15, fontWeight: '700' },
  filters: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 10, marginBottom: 18 },
  filterButton: { borderWidth: 1, borderRadius: 8, paddingHorizontal: 14, paddingVertical: 9 },
  filterText: { fontSize: 13, fontWeight: '600' },
  taskList: { gap: 10, marginBottom: 18 },
  taskItem: { flexDirection: 'row', alignItems: 'center', gap: 10, borderWidth: 1, borderRadius: 12, padding: 14 },
  checkbox: { width: 21, height: 21, borderRadius: 6, borderWidth: 2, borderColor: '#83969E', alignItems: 'center', justifyContent: 'center' },
  taskText: { flex: 1, fontSize: 16 },
  taskDetails: { flex: 1, gap: 3 },
  reminderMeta: { fontSize: 12 },
  taskReminderButton: { alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: 4, borderWidth: 1, borderRadius: 6, paddingHorizontal: 7, paddingVertical: 4, marginBottom: 0 },
  taskReminderButtonText: { fontSize: 12 },
  completedText: { textDecorationLine: 'line-through', opacity: 0.7 },
  deleteButton: { borderWidth: 1, borderRadius: 6, paddingHorizontal: 9, paddingVertical: 6 },
  deleteText: { fontSize: 12, fontWeight: '600' },
  clearButton: { alignSelf: 'flex-start', borderWidth: 1, borderRadius: 8, paddingHorizontal: 16, paddingVertical: 10 },
  emptyState: { alignItems: 'center', justifyContent: 'center', paddingVertical: 48 },
  emptyIcon: { fontSize: 52, marginBottom: 12 },
  emptyTitle: { fontSize: 22, fontWeight: '700', marginBottom: 8 },
  emptyText: { fontSize: 14, textAlign: 'center' },
});

export default Tasks;
