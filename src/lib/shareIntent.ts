import { NativeEventEmitter, NativeModules, Platform } from 'react-native';

// Content other apps send to Connect from the Android share sheet
// (android/.../share/ShareIntentModule.kt). Files are already copied into the
// app cache, so `uri` is a file:// path that the upload code can use.
export type SharedFile = {
  uri: string;
  name: string;
  mimeType: string;
  size: number;
};

export type SharedContent = {
  /** Unique per share, so a chat screen applies it only once. */
  id: string;
  text: string;
  files: SharedFile[];
};

const ShareIntent =
  Platform.OS === 'android' ? NativeModules.ShareIntent : null;

let emitter: NativeEventEmitter | null = null;
try {
  emitter = ShareIntent ? new NativeEventEmitter(ShareIntent) : null;
} catch (error) {
  console.warn('Share intent events unavailable:', error);
}

const buildText = (text?: string | null, subject?: string | null) => {
  const body = (text || '').trim();
  const title = (subject || '').trim();
  if (title && body && !body.includes(title)) return `${title}\n${body}`;
  return body || title;
};

/** Takes the waiting share, if any. Each share is returned only once. */
export async function takePendingShare(): Promise<SharedContent | null> {
  if (!ShareIntent?.getPendingShare) return null;
  try {
    const raw = await ShareIntent.getPendingShare();
    if (!raw) return null;
    const files: SharedFile[] = Array.isArray(raw.files) ? raw.files : [];
    const text = buildText(raw.text, raw.subject);
    if (!text && files.length === 0) return null;
    return {
      id: `share-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      text,
      files,
    };
  } catch (error) {
    console.warn('Could not read shared content:', error);
    return null;
  }
}

/** Calls `onShare` for the share that opened the app and every later one. */
export function subscribeToShares(
  onShare: (share: SharedContent) => void,
): () => void {
  if (!ShareIntent) return () => {};
  let active = true;
  const check = () => {
    takePendingShare().then(share => {
      if (active && share) onShare(share);
    });
  };
  const sub = emitter?.addListener('ShareIntentReceived', check);
  check();
  return () => {
    active = false;
    sub?.remove();
  };
}
