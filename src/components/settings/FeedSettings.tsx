import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Image, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import Icon from 'react-native-vector-icons/MaterialIcons';
import api from '../../lib/api';
import { sizedImage } from '../../lib/imageUrl';
import { useTheme } from '../../contexts/ThemeContext';
import { useToast } from '../../contexts/ToastContext';
import { glassHairline, glassPalette } from '../../theme/glass';
import {
  SettingsButton,
  SettingsCard,
  SettingsChoiceRow,
  SettingsRow,
  type SaveStatus,
} from './settingsUi';

// Settings > Feed: how the home feed is ordered and what it knows about you.
// Everything here saves the moment it changes (POST /feed/preferences).

type Topic = { key: string; label: string };
type Snoozed = { _id: string; fullName: string; profilePic?: string | null; until: string };
type Prefs = {
  order: string;
  topics: Topic[];
  picked: string[];
  learned: Topic[];
  snoozed: Snoozed[];
  hiddenCount: number;
};

const SAVED_NOTE_MS = 2000;
const FAILED = "That didn't save. Check your connection and try again.";

const ORDER_OPTIONS = [
  { value: 'ranked', label: 'Best for you' },
  { value: 'recent', label: 'Newest first' },
];

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const untilDate = (value: string) => {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '' : `${date.getDate()} ${MONTHS[date.getMonth()]}`;
};

/** What the server sent, with every list present. */
const readPrefs = (data: any): Prefs => ({
  order: data?.order === 'recent' ? 'recent' : 'ranked',
  topics: Array.isArray(data?.topics) ? data.topics : [],
  picked: Array.isArray(data?.picked) ? data.picked : [],
  learned: Array.isArray(data?.learned) ? data.learned : [],
  snoozed: Array.isArray(data?.snoozed) ? data.snoozed : [],
  hiddenCount: Number(data?.hiddenCount) || 0,
});

const FeedSettings = () => {
  const { colors, isDarkMode } = useTheme();
  const { showError } = useToast();
  const glass = glassPalette(isDarkMode);
  const [prefs, setPrefs] = useState<Prefs | null>(null);
  const [failed, setFailed] = useState(false);
  const [status, setStatus] = useState<Record<string, SaveStatus>>({});
  const [busy, setBusy] = useState('');
  const alive = useRef(true);
  const timers = useRef<Record<string, ReturnType<typeof setTimeout>>>({});
  // The newest topic choice wins when taps come faster than the answers.
  const topicsTicket = useRef(0);

  const mark = useCallback((key: string, value: SaveStatus) => {
    if (!alive.current) return;
    setStatus(prev => ({ ...prev, [key]: value }));
    clearTimeout(timers.current[key]);
    if (value === 'saved') {
      timers.current[key] = setTimeout(() => mark(key, ''), SAVED_NOTE_MS);
    }
  }, []);

  const load = useCallback(async () => {
    setFailed(false);
    try {
      const { data } = await api.get('/feed/preferences');
      if (alive.current) setPrefs(readPrefs(data));
    } catch {
      if (alive.current) setFailed(true);
    }
  }, []);

  useEffect(() => {
    alive.current = true;
    const pending = timers.current;
    void load();
    return () => {
      alive.current = false;
      Object.values(pending).forEach(clearTimeout);
    };
  }, [load]);

  // Shows `optimistic` at once, then what the server holds; on failure the
  // old values come back with a message.
  const save = useCallback(
    async (key: string, body: Record<string, unknown>, optimistic: Partial<Prefs>) => {
      const before = prefs;
      setPrefs(prev => (prev ? { ...prev, ...optimistic } : prev));
      mark(key, 'saving');
      try {
        const { data } = await api.post('/feed/preferences', body);
        if (!alive.current) return;
        setPrefs(readPrefs(data));
        mark(key, 'saved');
      } catch (error: any) {
        if (!alive.current) return;
        setPrefs(before);
        mark(key, '');
        showError(error?.response?.data?.message || FAILED);
      }
    },
    [mark, prefs, showError],
  );

  const toggleTopic = useCallback(
    async (key: string) => {
      if (!prefs) return;
      const picked = prefs.picked.includes(key)
        ? prefs.picked.filter(item => item !== key)
        : [...prefs.picked, key];
      const before = prefs;
      const ticket = (topicsTicket.current += 1);
      setPrefs(prev => (prev ? { ...prev, picked } : prev));
      mark('topics', 'saving');
      try {
        const { data } = await api.post('/feed/preferences', { topics: picked });
        if (!alive.current || ticket !== topicsTicket.current) return;
        setPrefs(readPrefs(data));
        mark('topics', 'saved');
      } catch (error: any) {
        if (!alive.current || ticket !== topicsTicket.current) return;
        setPrefs(before);
        mark('topics', '');
        showError(error?.response?.data?.message || FAILED);
      }
    },
    [mark, prefs, showError],
  );

  const unsnooze = useCallback(
    async (person: Snoozed) => {
      setBusy(person._id);
      try {
        await api.post('/feed/feedback', { action: 'unsnooze', authorId: person._id });
        if (alive.current) {
          setPrefs(prev =>
            prev ? { ...prev, snoozed: prev.snoozed.filter(item => item._id !== person._id) } : prev,
          );
        }
      } catch (error: any) {
        showError(error?.response?.data?.message || FAILED);
      } finally {
        if (alive.current) setBusy('');
      }
    },
    [showError],
  );

  const muted = { color: colors.text.secondary };

  if (!prefs) {
    return (
      <SettingsCard>
        {failed ? (
          <SettingsRow label="Could not load your feed settings">
            <SettingsButton
              title="Try again"
              accessibilityLabel="Try loading feed settings again"
              onPress={() => void load()}
            />
          </SettingsRow>
        ) : (
          <Text style={[styles.message, muted]} accessibilityLiveRegion="polite">
            Loading…
          </Text>
        )}
      </SettingsCard>
    );
  }

  const hiddenCount = prefs.hiddenCount;

  return (
    <>
      <SettingsCard>
        <SettingsChoiceRow
          label="Show posts"
          tip="Best for you puts first the people you are close to, the topics you like and what is new. Newest first is plain time order. Videos follow the same choice."
          value={prefs.order}
          status={status.order || ''}
          options={ORDER_OPTIONS}
          onChange={order => void save('order', { order }, { order })}
        />
      </SettingsCard>

      <SettingsCard title="Topics you like">
        <SettingsRow
          label="Pick any you like"
          tip="Posts and videos about the topics you pick come up more often. You still see posts from your connects about anything."
          status={status.topics || ''}
          stacked
        >
          <View style={styles.chips}>
            {prefs.topics.map(topic => {
              const on = prefs.picked.includes(topic.key);
              return (
                <TouchableOpacity
                  key={topic.key}
                  style={[
                    styles.chip,
                    {
                      backgroundColor: on ? colors.primary + '26' : glass.fallback.input,
                      borderColor: on ? colors.primary : glass.hairline,
                    },
                  ]}
                  onPress={() => void toggleTopic(topic.key)}
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: on }}
                  accessibilityLabel={topic.label}
                >
                  {on ? <Icon name="check" size={16} color={colors.primary} /> : null}
                  <Text
                    style={[
                      styles.chipText,
                      { color: on ? colors.primary : colors.text.primary },
                      on && styles.chipTextOn,
                    ]}
                  >
                    {topic.label}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>
        </SettingsRow>
        {prefs.learned.length ? (
          <Text style={[styles.message, muted]}>
            From what you react to, your feed also thinks you like:{' '}
            {prefs.learned.map(topic => topic.label).join(', ')}.
          </Text>
        ) : null}
      </SettingsCard>

      <SettingsCard title="Snoozed people">
        {prefs.snoozed.length ? (
          prefs.snoozed.map(person => (
            <View key={person._id} style={styles.person}>
              {person.profilePic ? (
                <Image source={{ uri: sizedImage(person.profilePic, 40) }} style={styles.personPic} />
              ) : (
                <View
                  style={[
                    styles.personPic,
                    styles.personBlank,
                    { backgroundColor: glass.fallback.input, borderColor: glassHairline(colors) },
                  ]}
                >
                  <Icon name="person" size={22} color={colors.text.secondary} />
                </View>
              )}
              <View style={styles.personText}>
                <Text style={[styles.personName, { color: colors.text.primary }]} numberOfLines={1}>
                  {person.fullName}
                </Text>
                <Text style={[styles.personNote, muted]}>
                  Back in your feed on {untilDate(person.until)}
                </Text>
              </View>
              <SettingsButton
                title="Show again"
                accessibilityLabel={`Show ${person.fullName} again`}
                disabled={busy === person._id}
                onPress={() => void unsnooze(person)}
              />
            </View>
          ))
        ) : (
          <Text style={[styles.message, muted]}>
            Nobody is snoozed. To take a break from someone, open the three dots on one of their
            posts and choose Snooze.
          </Text>
        )}
      </SettingsCard>

      <SettingsCard title="Hidden posts">
        <SettingsRow
          label={
            hiddenCount
              ? `${hiddenCount} hidden ${hiddenCount === 1 ? 'post' : 'posts'}`
              : 'No hidden posts'
          }
          tip="Posts and videos you hid with Show fewer like this. Showing them again also stops them counting against their topics."
          status={status.hidden || ''}
        >
          <SettingsButton
            title="Show them again"
            accessibilityLabel="Show hidden posts again"
            disabled={!hiddenCount}
            onPress={() => void save('hidden', { showHidden: true }, { hiddenCount: 0 })}
          />
        </SettingsRow>
      </SettingsCard>
    </>
  );
};

const styles = StyleSheet.create({
  message: {
    fontSize: 14,
    lineHeight: 20,
    paddingVertical: 12,
  },
  chips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  chip: {
    minHeight: 40,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 14,
    borderRadius: 20,
    borderWidth: 1,
  },
  chipText: {
    fontSize: 14,
  },
  chipTextOn: {
    fontWeight: '600',
  },
  person: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 10,
  },
  personPic: {
    width: 40,
    height: 40,
    borderRadius: 20,
  },
  personBlank: {
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: StyleSheet.hairlineWidth,
  },
  personText: {
    flex: 1,
  },
  personName: {
    fontSize: 16,
    fontWeight: '500',
  },
  personNote: {
    fontSize: 13,
    marginTop: 2,
  },
});

export default FeedSettings;
