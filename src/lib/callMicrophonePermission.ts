import { Alert, Linking, PermissionsAndroid, Platform } from 'react-native';
import { Audio } from './avCompat';

/** Ask at call time, then verify Android's actual runtime grant before starting Agora. */
export async function ensureCallMicrophonePermission(): Promise<boolean> {
  if (Platform.OS === 'android') {
    const permission = PermissionsAndroid.PERMISSIONS.RECORD_AUDIO;
    if (await PermissionsAndroid.check(permission)) return true;
    await PermissionsAndroid.request(permission, {
      title: 'Microphone access for calls',
      message: 'Connect needs microphone access so the other person can hear you.',
      buttonPositive: 'Allow',
      buttonNegative: 'Not now',
    });
    return PermissionsAndroid.check(permission);
  }
  const current = await Audio.getPermissionsAsync();
  if (current.granted) return true;
  return (await Audio.requestPermissionsAsync()).granted;
}

export function showCallMicrophonePermissionAlert(): void {
  Alert.alert(
    'Microphone needed',
    'Allow microphone access for Connect to make calls. You can turn it on in the app settings.',
    [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Open Settings', onPress: () => Linking.openSettings() },
    ],
  );
}
