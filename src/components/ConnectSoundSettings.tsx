import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Text, TouchableOpacity, View } from 'react-native';
import Icon from 'react-native-vector-icons/MaterialIcons';
import { useTheme } from '../contexts/ThemeContext';
import { useSettings } from '../contexts/SettingsContext';
import { ConnectChatSettings } from '../utils/chatThemes';
import {
  NOTIFICATION_SOUND_OPTIONS,
  NotificationSoundId,
  playSoundPreview,
  stopSoundPreview,
} from '../lib/connectSounds';
import { RINGTONE_OPTIONS, normalizeRingtoneId } from '../lib/ringtoneAssets';

type Props = {
  connectName?: string;
  /** This chat's settings and updater (useConnectChatSettings in the chat screen). */
  settings: ConnectChatSettings;
  updateSettings: (patch: Partial<ConnectChatSettings>) => unknown;
};

/**
 * Ringtone and message sound for one connection, in the chat's User info.
 * Saved with the chat theme (Setting.connectChatSettings), so it applies on
 * the web too; the server rings / notifies with it on every device.
 */
const ConnectSoundSettings: React.FC<Props> = ({ connectName, settings, updateSettings }) => {
  const { colors } = useTheme();
  const { settings: appSettings } = useSettings();
  const defaultRingtoneId = normalizeRingtoneId(appSettings?.ringtone);
  const [previewKey, setPreviewKey] = useState<string | null>(null);
  const [savedKey, setSavedKey] = useState<string | null>(null);
  const savedTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(
    () => () => {
      stopSoundPreview().catch(() => {});
      if (savedTimer.current) clearTimeout(savedTimer.current);
    },
    [],
  );

  const flashSaved = useCallback((key: string) => {
    setSavedKey(key);
    if (savedTimer.current) clearTimeout(savedTimer.current);
    savedTimer.current = setTimeout(() => setSavedKey(null), 1800);
  }, []);

  const preview = useCallback((key: string, kind: 'ringtone' | 'message', id: string) => {
    setPreviewKey(key);
    playSoundPreview(kind, id, () => setPreviewKey((current) => (current === key ? null : current))).catch(
      () => setPreviewKey(null),
    );
  }, []);

  const pickRingtone = useCallback(
    (ringtone: number | null) => {
      updateSettings({ ringtone });
      flashSaved('ringtone');
      preview(`ringtone-${ringtone || 'default'}`, 'ringtone', String(ringtone || defaultRingtoneId));
    },
    [updateSettings, flashSaved, preview, defaultRingtoneId],
  );

  const pickMessageSound = useCallback(
    (id: NotificationSoundId) => {
      updateSettings({ notificationSound: id === 'default' ? null : id });
      flashSaved('message');
      if (id === 'default' || id === 'none') {
        stopSoundPreview().catch(() => {});
        setPreviewKey(null);
      } else {
        preview(`message-${id}`, 'message', id);
      }
    },
    [updateSettings, flashSaved, preview],
  );

  const firstName = (connectName || '').split(' ')[0] || 'this person';
  const defaultRingtoneName =
    RINGTONE_OPTIONS.find((option) => option.value === defaultRingtoneId)?.label || 'Default Ringtone';
  const selectedSound = settings.notificationSound || 'default';

  const renderOption = (
    key: string,
    label: string,
    selected: boolean,
    onPress: () => void,
    opts: { sublabel?: string; icon?: string } = {},
  ) => {
    const playing = previewKey === key;
    return (
      <TouchableOpacity
        key={key}
        onPress={onPress}
        accessibilityRole="radio"
        accessibilityState={{ selected }}
        accessibilityLabel={opts.sublabel ? `${label}, ${opts.sublabel}` : label}
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          minHeight: 40,
          paddingVertical: 7,
          paddingHorizontal: 12,
          borderRadius: 20,
          borderWidth: 1,
          borderColor: selected ? colors.primary : colors.border.primary,
          backgroundColor: selected ? colors.primary + '22' : 'transparent',
          marginRight: 8,
          marginBottom: 8,
        }}
      >
        <Icon
          name={playing ? 'volume-up' : opts.icon || (selected ? 'check' : 'play-arrow')}
          size={16}
          color={selected || playing ? colors.primary : colors.text.secondary}
          style={{ marginRight: 6 }}
        />
        <View>
          <Text style={{ fontSize: 13.5, fontWeight: selected ? '600' : '500', color: colors.text.primary }}>
            {label}
          </Text>
          {opts.sublabel ? (
            <Text style={{ fontSize: 11, color: colors.text.secondary }}>{opts.sublabel}</Text>
          ) : null}
        </View>
      </TouchableOpacity>
    );
  };

  const groupHead = (title: string, key: string) => (
    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
      <Text style={{ fontSize: 14, fontWeight: '600', color: colors.text.primary }}>{title}</Text>
      {savedKey === key ? <Text style={{ fontSize: 12, fontWeight: '600', color: colors.primary }}>Saved</Text> : null}
    </View>
  );

  return (
    <View
      style={{
        padding: 18,
        backgroundColor: colors.surface.secondary,
        borderRadius: 12,
        marginBottom: 16,
        borderWidth: 1,
        borderColor: colors.border.primary,
      }}
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 12 }}>
        <View
          style={{
            width: 48,
            height: 48,
            borderRadius: 12,
            backgroundColor: `${colors.primary}20`,
            alignItems: 'center',
            justifyContent: 'center',
            marginRight: 16,
          }}
        >
          <Icon name="music-note" size={24} color={colors.primary} />
        </View>
        <View style={{ flex: 1 }}>
          <Text
            style={{
              fontSize: 12,
              fontWeight: '600',
              textTransform: 'uppercase',
              letterSpacing: 0.5,
              color: colors.text.secondary,
              marginBottom: 4,
            }}
          >
            Sounds for {firstName}
          </Text>
          <Text style={{ fontSize: 13, color: colors.text.secondary }}>
            Only for calls and messages from {firstName}. Tap a sound to hear it.
          </Text>
        </View>
      </View>

      {groupHead('Calling ringtone', 'ringtone')}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', marginBottom: 6 }}>
        {renderOption('ringtone-default', 'My default', !settings.ringtone, () => pickRingtone(null), {
          sublabel: defaultRingtoneName,
        })}
        {RINGTONE_OPTIONS.map((option) =>
          renderOption(
            `ringtone-${option.value}`,
            option.label,
            settings.ringtone === Number(option.value),
            () => pickRingtone(Number(option.value)),
          ),
        )}
      </View>

      {groupHead('Message sound', 'message')}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
        {NOTIFICATION_SOUND_OPTIONS.map((sound) =>
          renderOption(
            `message-${sound.id}`,
            sound.name,
            selectedSound === sound.id,
            () => pickMessageSound(sound.id),
            sound.id === 'none' ? { icon: 'notifications-off' } : sound.id === 'default' ? { icon: 'notifications' } : {},
          ),
        )}
      </View>
    </View>
  );
};

export default ConnectSoundSettings;
