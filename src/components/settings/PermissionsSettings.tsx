import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  AppState,
  Linking,
  NativeModules,
  Platform,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import Icon from 'react-native-vector-icons/MaterialIcons';
import * as Notifications from 'expo-notifications';
import * as Location from 'expo-location';
import * as MediaLibrary from 'expo-media-library';
import { Camera } from 'expo-camera';
import { Audio } from '../../lib/avCompat';
import { getIncomingCallScreenStatus } from '../../lib/incomingCallScreenPermissions';
import { useTheme } from '../../contexts/ThemeContext';
import { SettingsSectionHeader } from './settingsUi';
import { glassFill, glassHairline } from '../../theme/glass';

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

const RUNTIME: RuntimeItem[] = [
  {
    id: 'microphone',
    icon: 'mic',
    title: 'Microphone',
    purpose: 'Audio and video calls, voice messages, voice typing and live voice.',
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
  hint?: string;
  actionTitle?: string;
  onAction?: () => void;
};

const Row = ({ icon, title, purpose, state, busy, hint, actionTitle, onAction }: RowProps) => {
  const { colors } = useTheme();
  const tone =
    state === 'granted'
      ? colors.status?.success || '#15803D'
      : state === 'blocked' || state === 'off'
        ? colors.status?.error || '#DC2626'
        : colors.text.secondary;
  return (
    <View style={[styles.row, { backgroundColor: glassFill(colors.surface.primary), borderColor: glassHairline(colors) }]}>
      <View style={styles.rowTop}>
        <View style={[styles.iconWrap, { backgroundColor: colors.primary + '1F' }]}>
          <Icon name={icon} size={20} color={colors.primary} />
        </View>
        <View style={styles.text}>
          <View style={styles.titleLine}>
            <Text style={[styles.title, { color: colors.text.primary }]}>{title}</Text>
            <View style={[styles.pill, { borderColor: tone + '66', backgroundColor: tone + '1A' }]}>
              <Text style={[styles.pillText, { color: tone }]}>{LABELS[state]}</Text>
            </View>
          </View>
          <Text style={[styles.purpose, { color: colors.text.secondary }]}>{purpose}</Text>
        </View>
      </View>
      {hint ? <Text style={[styles.hint, { color: colors.text.secondary }]}>{hint}</Text> : null}
      {actionTitle && onAction ? (
        <TouchableOpacity
          style={[styles.action, { backgroundColor: colors.primary }]}
          onPress={onAction}
          disabled={busy}
          accessibilityRole="button"
          accessibilityLabel={`${actionTitle}: ${title}`}
        >
          {busy ? (
            <ActivityIndicator size="small" color={colors.onPrimary || '#001014'} />
          ) : (
            <Text style={[styles.actionText, { color: colors.onPrimary || '#001014' }]}>{actionTitle}</Text>
          )}
        </TouchableOpacity>
      ) : null}
    </View>
  );
};

type CallScreenStatus = Awaited<ReturnType<typeof getIncomingCallScreenStatus>>;

const PermissionsSettings = () => {
  const { colors } = useTheme();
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
    <View style={styles.container}>
      <SettingsSectionHeader
        title="Permissions"
        description="What Connect may use on this phone. Allow what you need; anything the phone stopped asking about opens in system settings."
      />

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
            hint={state === 'blocked' ? 'Blocked: open Settings → Permissions and allow it for Connect.' : undefined}
            actionTitle={state === 'granted' || state === 'unknown' ? undefined : state === 'blocked' ? 'Open settings' : 'Allow'}
            onAction={() => allow(item)}
          />
        );
      })}

      {Platform.OS === 'android' ? (
        <>
          <Text style={[styles.groupTitle, { color: colors.text.primary }]}>Incoming calls</Text>
          <Row
            icon="fullscreen"
            title="Full-screen call screen"
            purpose="Shows incoming calls over the lock screen and when the screen is off."
            state={callScreen ? (callScreen.fullScreenIntent ? 'granted' : 'off') : 'unknown'}
            actionTitle={callScreen && !callScreen.fullScreenIntent ? 'Turn on' : undefined}
            onAction={() => openNative('openFullScreenIntentSettings')}
          />
          <Row
            icon="picture-in-picture"
            title="Display over other apps"
            purpose="Opens the incoming call screen while you are using another app."
            state={callScreen ? (callScreen.overlay ? 'granted' : 'off') : 'unknown'}
            actionTitle={callScreen && !callScreen.overlay ? 'Turn on' : undefined}
            onAction={() => openNative('openOverlaySettings')}
          />
          {callScreen?.xiaomi ? (
            <Row
              icon="phonelink-lock"
              title="Xiaomi call permissions"
              purpose='Turn on "Show on Lock screen" and "Display pop-up windows while running in the background".'
              state="settings"
              actionTitle="Open settings"
              onAction={() => openNative('openOemCallPermissions')}
            />
          ) : null}
          <Row
            icon="battery-charging-full"
            title="Background activity"
            purpose='Set Connect to "Unrestricted" (no battery optimization) so calls and messages arrive when the app is closed.'
            state="settings"
            actionTitle="Open settings"
            onAction={openBatterySettings}
          />
        </>
      ) : null}

      <TouchableOpacity
        style={[styles.allSettings, { borderColor: glassHairline(colors) }]}
        onPress={() => Linking.openSettings()}
        accessibilityRole="button"
      >
        <Icon name="settings" size={18} color={colors.text.primary} />
        <Text style={[styles.allSettingsText, { color: colors.text.primary }]}>All Connect settings on this phone</Text>
      </TouchableOpacity>
    </View>
  );
};

const styles = StyleSheet.create({
  container: { paddingBottom: 8 },
  groupTitle: { fontSize: 15, fontWeight: '700', marginTop: 14, marginBottom: 8 },
  row: { borderWidth: StyleSheet.hairlineWidth, borderRadius: 14, padding: 12, marginBottom: 10 },
  rowTop: { flexDirection: 'row', alignItems: 'center' },
  iconWrap: { width: 38, height: 38, borderRadius: 12, alignItems: 'center', justifyContent: 'center', marginRight: 12 },
  text: { flex: 1, minWidth: 0 },
  titleLine: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap' },
  title: { fontSize: 15, fontWeight: '700', marginRight: 8 },
  pill: { borderWidth: 1, borderRadius: 999, paddingHorizontal: 8, paddingVertical: 1 },
  pillText: { fontSize: 11, fontWeight: '700' },
  purpose: { fontSize: 13, lineHeight: 18, marginTop: 2 },
  hint: { fontSize: 13, lineHeight: 18, marginTop: 8 },
  action: { marginTop: 10, minHeight: 40, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  actionText: { fontSize: 14, fontWeight: '700' },
  allSettings: {
    marginTop: 6,
    minHeight: 44,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
  },
  allSettingsText: { fontSize: 14, fontWeight: '600', marginLeft: 8 },
});

export default PermissionsSettings;
