// Captions written from the photos of a post. The server shows the photos to
// an AI model that can see them and stores nothing.
import api from '../lib/api';
import { normalizeImageAsset } from '../utils/imageUpload';

/** The server looks at this many photos of one post. */
export const MAX_CAPTION_PHOTOS = 4;
// Photos of several MB on a slow line, then up to 45 s for the AI.
const CAPTION_TIMEOUT_MS = 3 * 60 * 1000;

export const CAPTION_FAILED = 'AI could not write a caption right now. Try again later.';

type Photo = { uri: string; fileName?: string; mimeType?: string };

/** The caption; throws an Error whose message can be shown as it is. */
export async function captionPhotos({
  photos,
  draft = '',
  feeling = '',
  location = '',
  language = 'eng',
  signal,
}: {
  photos: Photo[];
  draft?: string;
  feeling?: string;
  location?: string;
  language?: 'eng' | 'bn';
  signal?: AbortSignal;
}): Promise<string> {
  const form = new FormData();
  photos.slice(0, MAX_CAPTION_PHOTOS).forEach(photo => {
    const { uri, fileName, mimeType } = normalizeImageAsset(photo);
    form.append('photos', { uri, name: fileName, type: mimeType } as any);
  });
  form.append('language', language);
  if (draft.trim()) form.append('draft', draft.trim());
  if (feeling) form.append('feeling', feeling);
  if (location.trim()) form.append('location', location.trim());

  let caption: unknown;
  try {
    const response = await api.post('/ai-chat/photo-caption', form, {
      timeout: CAPTION_TIMEOUT_MS,
      signal,
    });
    caption = response?.data?.caption;
  } catch (error: any) {
    const { response } = error || {};
    if (!response) throw new Error('Could not reach Connect. Check your internet and try again.');
    // These answers are written for the person; others (a 404 page) are not.
    const message = [400, 413, 422, 429, 502].includes(response.status) && response.data?.message;
    throw new Error(typeof message === 'string' && message ? message : CAPTION_FAILED);
  }
  if (typeof caption !== 'string' || !caption.trim()) throw new Error(CAPTION_FAILED);
  return caption.trim();
}
