import React, { useCallback, useEffect, useState } from 'react';
import { Alert, AppState, Linking, Switch, Text, View } from 'react-native';
import api from '../../lib/api';
import { useTheme } from '../../contexts/ThemeContext';
import { SettingsPrimaryButton, SettingsSectionHeader } from './settingsUi';

type StorageStatus = { available: boolean; connected: boolean; enabled: boolean; email: string | null };

export default function StorageSettings() {
  const { colors } = useTheme();
  const [storage, setStorage] = useState<StorageStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');

  const refresh = useCallback(async () => {
    const { data } = await api.get<StorageStatus>('/personal-drive');
    setStorage(data);
  }, []);

  useEffect(() => {
    const load = () => refresh().catch(() => setMessage('Could not load storage settings.'));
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
      if (action !== refresh) await refresh();
    } catch (error: any) {
      setMessage(error?.response?.data?.error || 'Could not update storage settings.');
    } finally {
      setBusy(false);
    }
  };

  const disconnect = () => Alert.alert(
    'Disconnect Google Drive?',
    'Existing Drive attachments will become unavailable in Connect. The files will stay in Drive.',
    [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Disconnect', style: 'destructive', onPress: () => { void run(() => api.delete('/personal-drive')); } },
    ],
  );

  return (
    <View>
      <SettingsSectionHeader
        title="Google Drive"
        description="Use your Google Drive for new chat photos, files, and voice notes. Through Connect, only you and the chat recipient can open them."
      />
      {storage?.connected ? (
        <>
          <Text style={{ color: colors.text.primary }}>{storage.email}</Text>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginVertical: 12 }}>
            <Text style={{ color: colors.text.primary, flex: 1 }}>Use Google Drive for new chat uploads</Text>
            <Switch
              accessibilityLabel="Use Google Drive for new chat uploads"
              value={storage.enabled}
              disabled={busy || (!storage.available && !storage.enabled)}
              onValueChange={enabled => { void run(() => api.put('/personal-drive', { enabled })); }}
            />
          </View>
          <SettingsPrimaryButton title="Disconnect" disabled={busy} onPress={disconnect} />
        </>
      ) : storage?.available ? (
        <SettingsPrimaryButton title="Connect Google Drive" disabled={busy} onPress={() => {
          void run(async () => {
            const { data } = await api.post('/personal-drive/connect');
            await Linking.openURL(data.authorizationUrl);
            setMessage('Finish in Google, then return to Connect.');
          });
        }} />
      ) : (
        <Text style={{ color: colors.text.secondary }}>{storage ? 'Google Drive is unavailable on this server.' : 'Loading storage settings…'}</Text>
      )}
      <SettingsPrimaryButton title="Refresh" disabled={busy} onPress={() => { void run(refresh); }} />
      {message ? <Text accessibilityLiveRegion="polite" style={{ color: colors.text.secondary }}>{message}</Text> : null}
    </View>
  );
}
