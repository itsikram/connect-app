import { Platform } from 'react-native';
import { Directory, File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import api from './api';
import { allowOwnFile } from './shareIntent';

export const driveChatFile = (value?: string | null) =>
  typeof value === 'string' ? /^drive-chat:([a-f0-9]{32}):(image|file|voice)$/.exec(value) : null;

function downloadName(header: string | undefined, fallback: string) {
  const encoded = /filename\*=UTF-8''([^;]+)/i.exec(header || '');
  let name = /filename="([^"]+)"/i.exec(header || '')?.[1] || fallback;
  if (encoded) {
    try {
      name = decodeURIComponent(encoded[1]);
    } catch {
      // Keep the ASCII filename supplied by the server.
    }
  }
  const safe = name.replace(/[\\/:*?"<>|\x00-\x1f\x7f]/g, '_').trim();
  return safe && safe !== '.' && safe !== '..' ? safe : fallback;
}

export async function loadDriveChatFile(reference: string, signal?: AbortSignal) {
  const match = driveChatFile(reference);
  if (!match) throw new Error('Invalid Drive attachment');
  const [, id, kind] = match;
  const { data, headers } = await api.get(`/personal-drive/files/${id}`, {
    responseType: Platform.OS === 'web' ? 'blob' : 'arraybuffer',
    signal,
  });
  const name = downloadName(headers['content-disposition'], kind === 'voice' ? 'voice.mp3' : 'attachment');

  if (Platform.OS === 'web') {
    const uri = URL.createObjectURL(data);
    return { uri, name, dispose: () => URL.revokeObjectURL(uri) };
  }

  const directory = new Directory(Paths.cache, `drive-chat-${id}-${Date.now()}-${Math.random().toString(36).slice(2)}`);
  directory.create();
  const dispose = () => {
    try {
      directory.delete();
    } catch {
      // The operating system can clear the cache independently.
    }
  };
  try {
    const file = new File(directory, name);
    file.create();
    // SDK 58: File.write() returns a Promise.
    await file.write(new Uint8Array(data));
    return { uri: file.uri, name, dispose };
  } catch (error) {
    dispose();
    throw error;
  }
}

export async function shareDriveChatFile(file: { uri: string; name: string }) {
  if (Platform.OS === 'web') {
    const link = document.createElement('a');
    link.href = file.uri;
    link.download = file.name;
    link.click();
    return;
  }
  await allowOwnFile(file.uri);
  await Sharing.shareAsync(file.uri, { dialogTitle: file.name });
}
