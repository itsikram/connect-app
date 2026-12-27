import AsyncStorage from '@react-native-async-storage/async-storage';

export const PUSH_TOKEN_STORAGE_KEY = 'fcmToken';

/**
 * This phone's push address, or '' without one. It goes with every answer and
 * decline of a call, so the server can tell my other phones to stop ringing
 * and leave this one out.
 */
export async function thisPhonesPushToken(): Promise<string> {
  try {
    return (await AsyncStorage.getItem(PUSH_TOKEN_STORAGE_KEY)) || '';
  } catch (_) {
    return '';
  }
}
