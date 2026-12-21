import React, { useCallback, useEffect, useState } from 'react';
import { AppState, Linking, NativeModules, Platform } from 'react-native';
import * as Notifications from 'expo-notifications';
import * as Location from 'expo-location';
import * as MediaLibrary from 'expo-media-library';
import { Camera } from 'expo-camera';
import { Audio } from '../../lib/avCompat';
import { getIncomingCallScreenStatus } from '../../lib/incomingCallScreenPermissions';
import { PLAY_STORE } from '../../config/store';
import { useTheme } from '../../contexts/ThemeContext';
import { SettingsButton, SettingsCard, SettingsLinkRow, SettingsRow } from './settingsUi';

/**
 * Settings → Permissions: what Connect may use on this phone, a button to
 * allow each one, and a way into system settings for those the phone will no
 * longer ask about. Matches the web app's Settings → Permissions page.
 */

type State = 'granted' | 'ask' | 'blocked' | 'off' | 'settings' | 'unknown';

type PermissionResult = { granted?: boolean; canAskAgain?: boolean; status?: string };

type RuntimeItem = {
  id: string;
  icon: string;
  title: string;
  purpose: string;
  get: () => Promise<PermissionResult>;
  request: () => Promise<PermissionResult>;
};

// Not declared by the Google Play version: it never uses the location, and
// photos come from the phone's own picker.
const LEFT_OUT_OF_PLAY = new Set(['location', 'media']);

const ALL_RUNTIME: RuntimeItem[] = [
  {
    id: 'microphone',
    icon: 'mic',
    title: 'Microphone',
    purpose: 'Audio and video calls, voice messages, voice typing and the walkie-talkie.',
    get: () => Audio.getPermissionsAsync(),
    request: () => Audio.requestPermissionsAsync(),
  },
  {
    id: 'camera',
    icon: 'videocam',
    title: 'Camera',
    purpose: 'Video calls, photos and videos, face login.',
    get: () => Camera.getCameraPermissionsAsync(),
    request: () => Camera.requestCameraPermissionsAsync(),
  },
  {
    id: 'notifications',
    icon: 'notifications',
    title: 'Notifications',
    purpose: 'Incoming calls and new messages while Connect is closed.',
    get: () => Notifications.getPermissionsAsync(),
    request: () => Notifications.requestPermissionsAsync(),
  },
  {
    id: 'location',
    icon: 'place',
    title: 'Location',
    purpose: 'Sharing your location in chats and nearby features.',
    get: () => Location.getForegroundPermissionsAsync(),
    request: () => Location.requestForegroundPermissionsAsync(),
  },
  {
    id: 'media',
    icon: 'photo-library',
    title: 'Photos and videos',
    purpose: 'Sending pictures and videos, and saving them to your gallery.',
    get: () => MediaLibrary.getPermissionsAsync(),
    request: () => MediaLibrary.requestPermissionsAsync(),
  },
];
const RUNTIME = ALL_RUNTIME.filter((item) => !PLAY_STORE || !LEFT_OUT_OF_PLAY.has(item.id));

const stateOf = (result?: PermissionResult | null): State => {
  if (!result) return 'unknown';
  if (result.granted || result.status === 'granted') return 'granted';
  return result.canAskAgain === false ? 'blocked' : 'ask';
};

const native = () => (Platform.OS === 'android' ? NativeModules.CallNotificationModule : null);

const openBatterySettings = async () => {
  try {
    await Linking.sendIntent('android.settings.IGNORE_BATTERY_OPTIMIZATION_SETTINGS');
  } catch (_) {
    await Linking.openSettings();
  }
};

const LABELS: Record<State, string> = {
  granted: 'Allowed',
  ask: 'Not allowed',
  blocked: 'Blocked',
  off: 'Off',
  settings: 'Check in settings',
  unknown: 'Not available',
};

type RowProps = {
  icon: string;
  title: string;
  purpose: string;
  state: State;
  busy?: boolean;
  actionTitle?: string;
  onAction?: () => void;
};

const Row = ({ icon, title, purpose, state, busy, actionTitle, onAction }: RowProps) => {
  const { colors } = useTheme();
  const tone =
    state === 'granted'
      ? colors.status.success
      : state === 'blocked' || state === 'off'
        ? colors.status.error
        : colors.text.secondary;
  return (
    <SettingsRow icon={icon} label={title} tip={purpose} note={LABELS[state]} noteColor={tone}>
      {actionTitle && onAction ? (
        <SettingsButton
          title={busy ? 'Asking…' : actionTitle}
          accessibilityLabel={`${actionTitle}: ${title}`}
          tone={state === 'settings' ? 'plain' : 'primary'}
          onPress={onAction}
          disabled={busy}
        />
      ) : null}
    </SettingsRow>
  );
};

type CallScreenStatus = Awaited<ReturnType<typeof getIncomingCallScreenStatus>>;

const PermissionsSettings = () => {
  const [states, setStates] = useState<Record<string, State>>({});
  const [callScreen, setCallScreen] = useState<CallScreenStatus>(null);
  const [busy, setBusy] = useState('');

  const refresh = useCallback(async () => {
    const entries = await Promise.all(
      RUNTIME.map(async (item) => {
        try {
          return [item.id, stateOf(await item.get())] as const;
        } catch (_) {
          return [item.id, 'unknown' as State] as const;
        }
      }),
    );
    setStates(Object.fromEntries(entries));
    setCallScreen(await getIncomingCallScreenStatus());
  }, []);

  useEffect(() => {
    refresh();
    // Back from system settings: show what changed.
    const sub = AppState.addEventListener('change', (next) => {
      if (next === 'active') refresh();
    });
    return () => sub.remove();
  }, [refresh]);

  const allow = async (item: RuntimeItem) => {
    if (states[item.id] === 'blocked') {
      // The phone will not show its dialog again; only system settings can.
      await Linking.openSettings();
      return;
    }
    setBusy(item.id);
    try {
      const result = await item.request();
      if (stateOf(result) === 'blocked') await Linking.openSettings();
    } catch (_) {
      await Linking.openSettings().catch(() => {});
    } finally {
      setBusy('');
      refresh();
    }
  };

  const openNative = async (method: string) => {
    try {
      const opened = await native()?.[method]?.();
      if (opened === false) await Linking.openSettings();
    } catch (_) {
      await Linking.openSettings().catch(() => {});
    }
  };

  return (
    <>
      <SettingsCard>
        {RUNTIME.map((item) => {
          const state = states[item.id] || 'unknown';
          return (
            <Row
              key={item.id}
              icon={item.icon}
              title={item.title}
              purpose={item.purpose}
              state={state}
              busy={busy === item.id}
              // Once blocked, only the phone's own settings can allow it.
              actionTitle={state === 'granted' || state === 'unknown' ? undefined : state === 'blocked' ? 'Open' : 'Allow'}
              onAction={() => allow(item)}
            />
          );
        })}
      </SettingsCard>

      {Platform.OS === 'android' ? (
        <SettingsCard title="Incoming calls">
          <Row
            icon="fullscreen"
            title="Full-screen call"
            purpose="Shows incoming calls over the lock screen and when the screen is off."
            state={callScreen ? (callScreen.fullScreenIntent ? 'granted' : 'off') : 'unknown'}
            actionTitle={callScreen && !callScreen.fullScreenIntent ? 'Turn on' : undefined}
            onAction={() => openNative('openFullScreenIntentSettings')}
          />
          {PLAY_STORE ? null : (
            <Row
              icon="picture-in-picture"
              title="Show over other apps"
              purpose="Opens the incoming call screen while you are using another app."
              state={callScreen ? (callScreen.overlay ? 'granted' : 'off') : 'unknown'}
              actionTitle={callScreen && !callScreen.overlay ? 'Turn on' : undefined}
              onAction={() => openNative('openOverlaySettings')}
            />
          )}
          {callScreen?.xiaomi ? (
            <Row
              icon="phonelink-lock"
              title="Xiaomi call permissions"
              purpose='Turn on "Show on Lock screen" and "Display pop-up windows while running in the background".'
              state="settings"
              actionTitle="Open"
              onAction={() => openNative('openOemCallPermissions')}
            />
          ) : null}
          <Row
            icon="battery-charging-full"
            title="Background activity"
            purpose='Set Connect to "Unrestricted" (no battery optimization) so calls and messages arrive when the app is closed.'
            state="settings"
            actionTitle="Open"
            onAction={openBatterySettings}
          />
        </SettingsCard>
      ) : null}

      <SettingsCard>
        <SettingsLinkRow
          label="All Connect settings on this phone"
          onPress={() => void Linking.openSettings()}
        />
      </SettingsCard>
    </>
  );
};

export default PermissionsSettings;
