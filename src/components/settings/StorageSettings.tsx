import React, { useCallback, useEffect, useState } from 'react';
import { AppState, Linking, StyleSheet, Text } from 'react-native';
import { glassAlert } from '../glass/GlassAlert';
import * as FileSystem from 'expo-file-system/legacy';
import { useTheme } from '../../contexts/ThemeContext';
import { useToast } from '../../contexts/ToastContext';
import api from '../../lib/api';
import {
  dataSaverAvailable,
  setDataSaverMode,
  useDataSaverMode,
  type DataSaverMode,
} from '../../lib/dataSaver';
import {
  SettingsButton,
  SettingsCard,
  SettingsChoiceRow,
  SettingsRow,
  SettingsSwitchRow,
} from './settingsUi';

type StorageStatus = {
  available: boolean;
  connected: boolean;
  enabled: boolean;
  email: string | null;
};

const DRIVE_TIP =
  'New chat photos, files and voice notes are kept in your own Google Drive. Through Connect, only you and the person you sent them to can open them.';

/** iPhone only: how much internet Connect may use. Kept on this phone. */
const DataCard = () => {
  const mode = useDataSaverMode();
  return (
    <SettingsCard title="Internet use">
      <SettingsChoiceRow
        label="Use less data"
        tip="Videos wait until you play them, photos are a little smaller, and video calls send a lighter picture. “On mobile data” also covers another phone's hotspot and Low Data Mode; on Wi-Fi everything stays at full quality."
        value={mode}
        options={[
          { value: 'mobile', label: 'On mobile data' },
          { value: 'always', label: 'Always' },
          { value: 'off', label: 'Off' },
        ]}
        onChange={value => setDataSaverMode(value as DataSaverMode)}
      />
    </SettingsCard>
  );
};

const StorageSettings = () => {
  const { colors } = useTheme();
  const { showSuccess, showError } = useToast();
  const [storage, setStorage] = useState<StorageStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [clearing, setClearing] = useState(false);

  const refresh = useCallback(async () => {
    const { data } = await api.get<StorageStatus>('/personal-drive');
    setStorage(data);
  }, []);

  // Also when the person comes back from Google.
  useEffect(() => {
    const load = () =>
      refresh().catch(() =>
        setMessage('Could not check Google Drive. Please try again later.'),
      );
    load();
    const subscription = AppState.addEventListener('change', state => {
      if (state === 'active') load();
    });
    return () => subscription.remove();
  }, [refresh]);

  const run = async (action: () => Promise<unknown>) => {
    setBusy(true);
    setMessage('');
    try {
      await action();
      await refresh();
    } catch (error: any) {
      setMessage(error?.response?.data?.error || "That didn't work. Please try again.");
    } finally {
      setBusy(false);
    }
  };

  const connect = () =>
    run(async () => {
      const { data } = await api.post('/personal-drive/connect');
      await Linking.openURL(data.authorizationUrl);
      setMessage('Finish in Google, then come back to Connect.');
    });

  const disconnect = () =>
    glassAlert(
      'Disconnect Google Drive?',
      'Chat files kept there can no longer be opened in Connect. They stay in your Drive.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Disconnect',
          style: 'destructive',
          onPress: () => void run(() => api.delete('/personal-drive')),
        },
      ],
    );

  // Only the phone's temporary folder: downloads and saved media are kept
  // in the app's own documents folder.
  const clearTemporaryFiles = async () => {
    setClearing(true);
    try {
      const folder = FileSystem.cacheDirectory;
      const names = folder ? await FileSystem.readDirectoryAsync(folder) : [];
      // One file in use must not stop the rest from being cleared.
      await Promise.allSettled(
        names.map(name => FileSystem.deleteAsync(`${folder}${name}`, { idempotent: true })),
      );
      showSuccess('Temporary files cleared');
    } catch (error) {
      console.error('Error clearing temporary files:', error);
      showError("That didn't work. Please try again.");
    } finally {
      setClearing(false);
    }
  };

  return (
    <>
      <SettingsCard title="Google Drive">
        {storage?.connected ? (
          <SettingsSwitchRow
            label="Keep new chat files here"
            tip={DRIVE_TIP}
            value={storage.enabled}
            disabled={busy || (!storage.available && !storage.enabled)}
            onValueChange={enabled => void run(() => api.put('/personal-drive', { enabled }))}
          />
        ) : (
          <SettingsRow
            label="Keep chat files here"
            tip={DRIVE_TIP}
            note={storage ? (storage.available ? undefined : 'Not available') : message ? undefined : 'Checking…'}
          >
            {storage?.available ? (
              <SettingsButton
                title="Connect"
                accessibilityLabel="Connect Google Drive"
                tone="primary"
                disabled={busy}
                onPress={() => void connect()}
              />
            ) : null}
          </SettingsRow>
        )}
        {storage?.connected ? (
          <SettingsRow
            label={storage.email || 'Connected'}
            tip="Disconnecting means chat files kept in this Drive can't be opened in Connect any more. Nothing is deleted from your Drive."
          >
            <SettingsButton
              title="Disconnect"
              accessibilityLabel="Disconnect Google Drive"
              disabled={busy}
              onPress={disconnect}
            />
          </SettingsRow>
        ) : null}
        {message ? (
          <Text
            style={[styles.message, { color: colors.text.secondary }]}
            accessibilityLiveRegion="polite"
          >
            {message}
          </Text>
        ) : null}
      </SettingsCard>

      {dataSaverAvailable() ? <DataCard /> : null}

      <SettingsCard title="This phone">
        <SettingsRow
          label="Temporary files"
          tip="Frees space, and helps if something looks old or stuck. You stay signed in. Your chats, downloads and saved videos are kept."
        >
          <SettingsButton
            title={clearing ? 'Clearing…' : 'Clear'}
            accessibilityLabel="Clear temporary files"
            disabled={clearing}
            onPress={() => void clearTemporaryFiles()}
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
});

export default StorageSettings;
