import React, { useCallback, useEffect, useState } from 'react';
import { AppState, Linking } from 'react-native';
import { glassAlert } from '../glass/GlassAlert';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Notifications from 'expo-notifications';
import { useSettings } from '../../contexts/SettingsContext';
import { useToast } from '../../contexts/ToastContext';
import api, { pushAPI } from '../../lib/api';
import { getOrCreateFcmToken } from '../../lib/push';
import { getStayConnected, keepAliveAvailable, setStayConnected } from '../../lib/iosBackground';
import {
  SettingsButton,
  SettingsCard,
  SettingsRow,
  SettingsSwitchRow,
} from './settingsUi';
import { useSettingSaver } from './useSettingSaver';

const ALERTS = [
  {
    key: 'newMessageReceived',
    label: 'New messages',
    tip: 'An alert on your phone or computer when someone sends you a message. Calls always ring, even with this off.',
  },
  {
    key: 'connectRequestReceived',
    label: 'Connect requests',
    tip: 'An alert when someone asks to connect with you.',
  },
  {
    key: 'connectRequestAccepted',
    label: 'Accepted requests',
    tip: 'An alert when someone accepts your connect request.',
  },
] as const;

const EMAILS = [
  {
    key: 'newMessageReceivedEmail',
    label: 'Unread messages',
    tip: 'One email when messages have been waiting unread for a while, not one for every message.',
  },
  {
    key: 'connectRequestReceivedEmail',
    label: 'Connect requests',
    tip: 'An email when someone asks to connect with you.',
  },
  {
    key: 'connectRequestAcceptedEmail',
    label: 'Accepted requests',
    tip: 'An email when someone accepts your connect request.',
  },
] as const;

type Permission = { granted: boolean; canAskAgain?: boolean } | null;

const NotificationSettings = () => {
  const { settings } = useSettings();
  const { save, statusOf } = useSettingSaver();
  const { showSuccess, showError } = useToast();
  const [permission, setPermission] = useState<Permission>(null);
  const [stopping, setStopping] = useState(false);
  // iPhone app installed with Sideloadly: no Apple push, so it has to stay running.
  const showStayConnected = keepAliveAvailable();
  const [stayConnected, setStayConnectedState] = useState(true);

  useEffect(() => {
    if (showStayConnected) getStayConnected().then(setStayConnectedState).catch(() => {});
  }, [showStayConnected]);

  const changeStayConnected = (on: boolean) => {
    setStayConnectedState(on);
    setStayConnected(on).catch(() => {});
  };

  const checkPermission = useCallback(() => {
    Notifications.getPermissionsAsync()
      .then(result => setPermission(result as Permission))
      .catch(() => {});
  }, []);

  useEffect(() => {
    checkPermission();
    // Back from the phone's own settings: show what changed.
    const subscription = AppState.addEventListener('change', state => {
      if (state === 'active') checkPermission();
    });
    return () => subscription.remove();
  }, [checkPermission]);

  const turnOnHere = async () => {
    try {
      const result =
        permission?.canAskAgain === false
          ? null
          : ((await Notifications.requestPermissionsAsync()) as Permission);
      // The phone will not ask again; only its own settings can allow it.
      if (!result?.granted && (!result || result.canAskAgain === false)) await Linking.openSettings();
    } catch {
      await Linking.openSettings().catch(() => {});
    }
    checkPermission();
  };

  const stopOtherDevices = () => {
    glassAlert(
      'Stop alerts on other devices?',
      'All your other phones and browsers stop getting notifications. This phone keeps getting them.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Stop alerts',
          style: 'destructive',
          onPress: async () => {
            setStopping(true);
            try {
              const currentToken = await getOrCreateFcmToken();
              const authToken = await AsyncStorage.getItem('authToken');
              await api.post('/web-notification/unregister-all-browsers');
              await pushAPI.unregisterAllOtherTokens(currentToken || '', authToken || undefined);
              showSuccess('Your other devices no longer get notifications');
            } catch (error) {
              console.error('Failed to unregister devices:', error);
              showError("That didn't work. Check your connection and try again.");
            } finally {
              setStopping(false);
            }
          },
        },
      ],
    );
  };

  return (
    <>
      {permission && !permission.granted ? (
        <SettingsCard>
          <SettingsRow label="Notifications are off on this phone">
            <SettingsButton title="Turn on" tone="primary" onPress={() => void turnOnHere()} />
          </SettingsRow>
        </SettingsCard>
      ) : null}

      <SettingsCard title="Alerts">
        {ALERTS.map(({ key, label, tip }) => (
          <SettingsSwitchRow
            key={key}
            label={label}
            tip={tip}
            value={settings[key] ?? true}
            status={statusOf(key)}
            onValueChange={value => void save({ [key]: value })}
          />
        ))}
      </SettingsCard>

      {showStayConnected ? (
        <SettingsCard title="This iPhone">
          <SettingsSwitchRow
            label="Stay connected in the background"
            tip="This copy of Connect can't get Apple's push notifications, so it keeps running when you leave it to bring your messages and calls. It uses some battery. If you swipe Connect away or restart the iPhone, nothing arrives until you open it again."
            focusName="Stay connected in the background"
            value={stayConnected}
            onValueChange={changeStayConnected}
          />
        </SettingsCard>
      ) : null}

      <SettingsCard title="Emails">
        {EMAILS.map(({ key, label, tip }) => (
          <SettingsSwitchRow
            key={key}
            label={label}
            tip={tip}
            value={settings[key] ?? false}
            status={statusOf(key)}
            onValueChange={value => void save({ [key]: value })}
          />
        ))}
      </SettingsCard>

      <SettingsCard title="Devices">
        <SettingsRow
          label="Other devices"
          tip="Useful after you sold or lost a phone, or signed in on someone else's computer. Those devices get alerts again only when Connect is opened there."
        >
          <SettingsButton
            title={stopping ? 'Stopping…' : 'Stop alerts there'}
            onPress={stopOtherDevices}
            disabled={stopping}
          />
        </SettingsRow>
      </SettingsCard>
    </>
  );
};

export default NotificationSettings;
