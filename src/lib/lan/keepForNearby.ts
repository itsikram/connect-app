import { LAN_FILE_MAX } from './files';
import { keepForChat, phoneFiles } from './phoneFiles';

/** A picked photo, file or voice note that goes to a phone on this Wi-Fi: its own copy, to send now and upload later. */
export const keepForNearby = async (uri: string, name?: string | null): Promise<string> => {
  if ((await phoneFiles.size(uri)) > LAN_FILE_MAX) {
    throw Object.assign(new Error('too big'), {
      response: { data: { error: 'Without internet a chat can send files up to 25 MB. Use Connect Share for bigger ones.' } },
    });
  }
  const from = String(name || uri);
  const ext = /\.([a-z0-9]{1,8})$/i.exec(from)?.[1] || /\.([a-z0-9]{1,8})(?:[?#].*)?$/i.exec(uri)?.[1] || 'jpg';
  return keepForChat(uri, `mine-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext.toLowerCase()}`);
};
