import React, { useCallback, useEffect, useRef, useState } from 'react';
import { StyleSheet, TouchableOpacity } from 'react-native';
import Icon from 'react-native-vector-icons/MaterialIcons';
import { useSettings } from '../../contexts/SettingsContext';
import { useTheme } from '../../contexts/ThemeContext';
import {
  normalizeRingtoneId,
  playRingtonePreview,
  RINGTONE_OPTIONS,
  stopRingtonePreview,
} from '../../lib/ringtoneAssets';
import { SettingsSelectRow } from './settingsUi';
import { useSettingSaver } from './useSettingSaver';

// playRingtonePreview stops by itself after this long.
const PREVIEW_MS = 4000;

/** The calling ringtone, with a button that plays a short sample. */
const RingtoneRow = () => {
  const { colors } = useTheme();
  const { settings } = useSettings();
  const { save, statusOf } = useSettingSaver();
  const ringtone = normalizeRingtoneId(settings.ringtone);
  const [playing, setPlaying] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const stop = useCallback(() => {
    clearTimeout(timer.current);
    setPlaying(false);
    stopRingtonePreview().catch(() => {});
  }, []);

  const play = useCallback((id: string) => {
    clearTimeout(timer.current);
    setPlaying(true);
    timer.current = setTimeout(() => setPlaying(false), PREVIEW_MS);
    playRingtonePreview(id).catch(() => setPlaying(false));
  }, []);

  useEffect(
    () => () => {
      clearTimeout(timer.current);
      stopRingtonePreview().catch(() => {});
    },
    [],
  );

  return (
    <SettingsSelectRow
      label="Ringtone"
      tip="Plays when someone calls you. Picking one plays a short sample. To give one person their own ringtone, open your chat with them, then User info, Sounds."
      value={ringtone}
      status={statusOf('ringtone')}
      options={RINGTONE_OPTIONS}
      onChange={next => {
        void save({ ringtone: next });
        play(next);
      }}
      accessory={
        <TouchableOpacity
          style={[styles.play, { backgroundColor: colors.primary + '26' }]}
          onPress={() => (playing ? stop() : play(ringtone))}
          accessibilityRole="button"
          accessibilityLabel={playing ? 'Stop ringtone' : 'Play ringtone'}
        >
          <Icon name={playing ? 'stop' : 'play-arrow'} size={24} color={colors.primary} />
        </TouchableOpacity>
      }
    />
  );
};

const styles = StyleSheet.create({
  play: {
    width: 48,
    height: 48,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
});

export default RingtoneRow;
