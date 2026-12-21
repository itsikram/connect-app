import { Platform } from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import { PLAY_STORE } from '../config/store';

/**
 * Call before opening the photo picker. Google Play only lets apps that manage
 * the whole gallery read every photo, so that version asks for nothing: the
 * phone's own picker hands over just what the person chooses.
 */
export async function requestPhotoPermission(): Promise<{ status: string; granted: boolean }> {
  if (PLAY_STORE && Platform.OS === 'android') return { status: 'granted', granted: true };
  return ImagePicker.requestMediaLibraryPermissionsAsync();
}
