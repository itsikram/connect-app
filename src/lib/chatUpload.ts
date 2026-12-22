import api from './api';
import { normalizeImageAsset } from '../utils/imageUpload';

/** Big videos on a slow line; the default of 15 to 20 s is for plain requests. */
export const UPLOAD_TIMEOUT_MS = 15 * 60 * 1000;

export type ChatFile = {
  uri: string;
  name?: string | null;
  mimeType?: string | null;
  /** Web only: the picked file itself. */
  file?: any;
};

/**
 * Uploads one file for a chat with `recipient` and returns what goes in the
 * message's `attachment`: a link, or a private Drive reference that only
 * works in that chat.
 */
export async function uploadChatFile(
  kind: 'image' | 'file',
  file: ChatFile,
  recipient: string,
  options: { onProgress?: (fraction: number) => void; signal?: AbortSignal } = {},
): Promise<string> {
  const formData: any = new FormData();
  if (file.file) {
    formData.append('file', file.file);
  } else {
    const image =
      kind === 'image'
        ? normalizeImageAsset({ uri: file.uri, fileName: file.name, mimeType: file.mimeType })
        : null;
    formData.append('file', {
      uri: file.uri,
      name: image?.fileName || file.name || 'attachment',
      type: image?.mimeType || file.mimeType || 'application/octet-stream',
    } as any);
  }
  if (recipient) formData.append('recipient', recipient);
  const response = await api.post(`/upload/chat/${kind}`, formData, {
    headers: { 'Content-Type': 'multipart/form-data' },
    timeout: UPLOAD_TIMEOUT_MS,
    signal: options.signal,
    onUploadProgress: event => {
      if (event?.total) options.onProgress?.(Math.min(1, (event.loaded || 0) / event.total));
    },
  });
  const url = response?.data?.secure_url || response?.data?.url;
  if (!url) throw new Error('Upload failed');
  return String(url);
}
