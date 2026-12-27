import { AppState, Linking, NativeEventEmitter, NativeModules, Platform } from 'react-native';

// Content other apps send to Connect from the share sheet.
//   Android: android/.../share/ShareIntentModule.kt copies the files into the
//            app cache.
//   iPhone:  the share extension that expo-sharing adds (app.json) hands them
//            over; modules/connect-share-inbox moves them into the app cache.
// Either way `uri` is a file:// path that the upload code can use, and the
// share stays with the native side until finishShare(): it is offered again
// when the app's code restarts (switching accounts) before it was dealt with.
export type SharedFile = {
  uri: string;
  name: string;
  mimeType: string;
  /** In bytes; 0 when unknown. */
  size: number;
  /** Picture of a video, when the phone could make one. */
  preview?: string;
  /**
   * Android: the file where it really is (content://), of any size and exactly
   * as it is. Only Connect Share can read it. In a share made for Connect Share,
   * and for a file too big to copy, `uri` is not a file.
   */
  original?: string;
};

export type SharedContent = {
  /** Unique per share. */
  id: string;
  text: string;
  files: SharedFile[];
  /** Files the other app offered but that could not be read. */
  skipped?: number;
  /** Picked straight from Android's share sheet: this person's chat. */
  person?: { id: string; accountId: string };
  /** "Connect Share" was picked in Android's share sheet, not "Connect". */
  target?: 'nearby';
};

/** 0 to 100 while files are being copied, -1 when the size is not known. */
export type ShareProgress = { percent: number };

type NativeShares = {
  getPendingShare: (known: string[]) => Promise<any>;
  finishShare: (id: string) => void;
  allowOwnFile?: (uri: string) => Promise<boolean>;
  setPeople?: (people: Array<{ id: string; name: string; image: string }>, accountId: string) => void;
};

const ShareIntent: NativeShares | null =
  Platform.OS === 'android' ? NativeModules.ShareIntent || null : null;

let emitter: NativeEventEmitter | null = null;
try {
  emitter = ShareIntent ? new NativeEventEmitter(ShareIntent as any) : null;
} catch (error) {
  console.warn('Share intent events unavailable:', error);
}

const buildText = (text?: string | null, subject?: string | null) => {
  const body = (text || '').trim();
  const title = (subject || '').trim();
  if (title && body && !body.includes(title)) return `${title}\n${body}`;
  return body || title;
};

// Shares handed to the listener there is now. One it did not finish is given
// to the next listener: signing in builds the app's screens anew.
const known = new Set<string>();

async function nextAndroidShare(): Promise<SharedContent | null> {
  const raw = await ShareIntent!.getPendingShare([...known]);
  if (!raw) return null;
  return {
    id: String(raw.id),
    text: buildText(raw.text, raw.subject),
    files: Array.isArray(raw.files) ? raw.files : [],
    skipped: Number(raw.skipped) || 0,
    ...(raw.personId
      ? { person: { id: String(raw.personId), accountId: String(raw.accountId || '') } }
      : {}),
    ...(raw.target === 'nearby' ? { target: 'nearby' as const } : {}),
  };
}

// ── iPhone ───────────────────────────────────────────────────────────────

type IosPayload = { value: string; shareType: string; mimeType?: string };

type ShareInbox = {
  /** Everything waiting, oldest first. */
  getShares(): Promise<Array<{ id: string; payloads: IosPayload[] }>>;
  finish(id: string): void;
};

const INBOX_ID = 'inbox:';

// Loaded on first use. Missing in Expo Go and in builds made before it: then
// expo-sharing is read directly, which only works when the app was signed with
// the app group from app.json (a sideloaded app is not).
let inbox: ShareInbox | null | undefined;
const shareInbox = (): ShareInbox | null => {
  if (inbox === undefined) {
    try {
      inbox = require('expo-modules-core').requireOptionalNativeModule('ConnectShareInbox') || null;
    } catch {
      inbox = null;
    }
  }
  return inbox || null;
};

const iosPayloads = (): IosPayload[] => {
  try {
    const list = require('expo-sharing').getSharedPayloads();
    return Array.isArray(list) ? list : [];
  } catch {
    return []; // Expo Go, or a build without the share extension
  }
};
const iosId = (payloads: IosPayload[]) =>
  `ios:${payloads.map(p => `${p.shareType}|${p.value}`).join('\n')}`;

/** Exported for tests. */
export const fromIosPayloads = (
  payloads: IosPayload[],
  sizeOf: (uri: string) => number,
): SharedContent => {
  const texts: string[] = [];
  const files: SharedFile[] = [];
  for (const { value, shareType, mimeType } of payloads) {
    if (!value) continue;
    if (shareType === 'text' || shareType === 'url') {
      // Safari gives the page's address twice: alone and in the text.
      if (!texts.some(text => text.includes(value))) texts.push(value);
      continue;
    }
    let name = value.split('/').pop() || 'shared';
    try {
      name = decodeURIComponent(name);
    } catch {
      // Keep it as it is.
    }
    files.push({ uri: value, name, mimeType: mimeType || 'application/octet-stream', size: sizeOf(value) });
  }
  return { id: iosId(payloads), text: texts.join('\n').trim(), files };
};

const iosFileSize = (uri: string): number => {
  try {
    const { File } = require('expo-file-system');
    return new File(uri).size || 0;
  } catch {
    return 0;
  }
};

const nextIosShare = async (): Promise<SharedContent | null> => {
  const native = shareInbox();
  if (native) {
    const next = (await native.getShares()).find(share => !known.has(INBOX_ID + share.id));
    return next ? { ...fromIosPayloads(next.payloads, iosFileSize), id: INBOX_ID + next.id } : null;
  }
  const payloads = iosPayloads();
  if (!payloads.length || known.has(iosId(payloads))) return null;
  return fromIosPayloads(payloads, iosFileSize);
};

const finishIosShare = (share: SharedContent) => {
  try {
    if (share.id.startsWith(INBOX_ID)) {
      shareInbox()?.finish(share.id.slice(INBOX_ID.length));
      return;
    }
    const waiting = iosPayloads();
    if (waiting.length && iosId(waiting) === share.id) {
      require('expo-sharing').clearSharedPayloads();
      return;
    }
    // A newer share is waiting there: only this one's files may go.
    const { File } = require('expo-file-system');
    share.files.forEach(file => {
      const copy = new File(file.uri);
      if (copy.exists) copy.delete();
    });
  } catch (error) {
    console.warn('Could not clear the shared content:', error);
  }
};

// ── Both ─────────────────────────────────────────────────────────────────

/** The next waiting share, if any, that was not given yet. */
export async function takePendingShare(): Promise<SharedContent | null> {
  try {
    const share =
      Platform.OS === 'ios' ? await nextIosShare() : ShareIntent?.getPendingShare ? await nextAndroidShare() : null;
    if (!share || known.has(share.id)) return null;
    known.add(share.id);
    return share;
  } catch (error) {
    console.warn('Could not read shared content:', error);
    return null;
  }
}

/** The share was used or cancelled: forget it and delete its copied files. */
export function finishShare(share: SharedContent) {
  if (Platform.OS === 'ios') {
    finishIosShare(share);
    // The same text can be shared again later. Shares from the inbox each have
    // an id of their own, and one being read right now must not come back.
    if (!share.id.startsWith(INBOX_ID)) known.delete(share.id);
    return;
  }
  ShareIntent?.finishShare?.(share.id);
}

/**
 * Calls `onShare` for the share that opened the app and every later one.
 * `onProgress` is called while files are being copied, and with null when
 * there is nothing more to wait for.
 */
export function subscribeToShares(
  onShare: (share: SharedContent) => void,
  onProgress?: (progress: ShareProgress | null) => void,
): () => void {
  if (Platform.OS !== 'ios' && !ShareIntent) return () => {};
  let active = true;
  let checking = false;
  let again = false;
  const given = new Set<string>();
  const check = async () => {
    if (checking) {
      again = true;
      return;
    }
    checking = true;
    do {
      again = false;
      const share = await takePendingShare();
      if (!active) {
        if (share) known.delete(share.id); // for whoever listens next
        break;
      }
      if (share) {
        given.add(share.id);
        onShare(share);
        again = true;
      }
    } while (again && active);
    checking = false;
    if (active) onProgress?.(null);
  };
  const subs = [
    emitter?.addListener('ShareIntentReceived', check),
    emitter?.addListener('ShareIntentProgress', (event: any) => {
      if (active) onProgress?.({ percent: Number(event?.percent ?? -1) });
    }),
  ];
  if (Platform.OS === 'ios') {
    // The extension opens connect://expo-sharing, which brings the app forward.
    subs.push(
      AppState.addEventListener('change', state => {
        if (state === 'active') check();
      }) as any,
      Linking.addEventListener('url', ({ url }) => {
        if (/^connect:\/\/expo-sharing/i.test(url || '')) check();
      }) as any,
    );
  }
  check();
  return () => {
    active = false;
    subs.forEach(sub => sub?.remove());
    given.forEach(id => known.delete(id));
  };
}

/**
 * Before one of Connect's own files goes to the phone's share sheet. Connect
 * and Connect Share are in that sheet too, and Android's side refuses the
 * app's own files otherwise: another app could ask for any of them.
 */
export async function allowOwnFile(uri: string): Promise<void> {
  try {
    await ShareIntent?.allowOwnFile?.(uri);
  } catch (error) {
    console.warn('Could not offer the file to Connect itself:', error);
  }
}

/** Recent chats offered in Android's own share sheet. Empty when signed out. */
export function setSharePeople(
  people: Array<{ id: string; name: string; image: string }>,
  accountId: string,
) {
  try {
    ShareIntent?.setPeople?.(people, accountId);
  } catch (error) {
    console.warn('Could not update the share sheet people:', error);
  }
}
