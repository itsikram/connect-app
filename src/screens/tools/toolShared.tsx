import React, { useCallback, useEffect, useRef, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import Icon from 'react-native-vector-icons/MaterialIcons';
import { useSelector } from 'react-redux';
import { useTheme } from '../../contexts/ThemeContext';
import { RootState } from '../../store';
import { glassFill, glassHairline } from '../../theme/glass';

export type ThemeColors = ReturnType<typeof useTheme>['colors'];

/** Back button + title row shared by the daily-tool screens (same look as Tasks). */
export const ToolHeader = ({
  title,
  onBack,
  right,
}: {
  title: string;
  onBack: () => void;
  right?: React.ReactNode;
}) => {
  const { colors } = useTheme();
  return (
    <View style={styles.header}>
      <TouchableOpacity
        onPress={onBack}
        style={[styles.backButton, { backgroundColor: glassFill(colors.surface.secondary), borderColor: glassHairline(colors) }]}
        accessibilityRole="button"
        accessibilityLabel="Go back"
      >
        <Icon name="arrow-back" size={18} color={colors.text.primary} />
        <Text style={[styles.backText, { color: colors.text.primary }]}>Back</Text>
      </TouchableOpacity>
      <Text
        style={[styles.heading, { color: colors.text.primary }]}
        numberOfLines={1}
        adjustsFontSizeToFit
        minimumFontScale={0.6}
      >
        {title}
      </Text>
      <View style={styles.spacer} />
      {right}
    </View>
  );
};

/** Opens the Home composer with a prefilled caption (the web's openCreatePost). */
export const openComposer = (navigation: any, caption: string) => {
  navigation.navigate('Home', {
    screen: 'HomeMain',
    params: { composerCaption: String(caption || '').slice(0, 500) },
  });
};

/**
 * Per-account list kept on the device, like the web's localStorage-backed tools.
 * Returns [items, setItems, loaded]; every change is written straight back.
 */
export function useStoredList<T>(name: string): [T[], (next: T[] | ((current: T[]) => T[])) => void, boolean] {
  const profileId = useSelector((state: RootState) => state.profile?._id);
  const key = `${name}_${profileId ? String(profileId) : 'guest'}`;
  const [items, setItemsState] = useState<T[]>([]);
  const [loaded, setLoaded] = useState(false);
  const itemsRef = useRef<T[]>([]);

  useEffect(() => {
    let cancelled = false;
    setLoaded(false);
    AsyncStorage.getItem(key)
      .then((raw) => {
        if (cancelled) return;
        const parsed: unknown = raw ? JSON.parse(raw) : [];
        const next = Array.isArray(parsed) ? (parsed as T[]) : [];
        itemsRef.current = next;
        setItemsState(next);
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setLoaded(true);
      });
    return () => {
      cancelled = true;
    };
  }, [key]);

  const setItems = useCallback(
    (next: T[] | ((current: T[]) => T[])) => {
      const value = typeof next === 'function' ? (next as (current: T[]) => T[])(itemsRef.current) : next;
      itemsRef.current = value;
      setItemsState(value);
      AsyncStorage.setItem(key, JSON.stringify(value)).catch(() => {});
    },
    [key],
  );

  return [items, setItems, loaded];
}

export const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 18 },
  backButton: { flexDirection: 'row', alignItems: 'center', gap: 6, borderWidth: 1, borderRadius: 8, paddingHorizontal: 12, paddingVertical: 8 },
  backText: { fontSize: 14, fontWeight: '500' },
  heading: { fontSize: 28, fontWeight: '700', flexShrink: 1 },
  spacer: { flex: 1 },
});
