// Work that must go on when Connect leaves the screen: downloads, uploads and
// Connect Share. Whoever does such work holds this for as long as it lasts.
//
// Android: a service (DownloadService.kt) runs while anything is held. It
// keeps the app's code and its timers running off the screen, and the phone
// awake. iPhone: iOS is asked for extra time (about 30 seconds, not more);
// what is not done by then goes on when Connect is opened again.
import { AppState, NativeModules, Platform } from 'react-native';

export type BackgroundKind = 'download' | 'upload' | 'share';

type AndroidService = {
  start: () => void;
  stop: () => void;
  /** Which kinds are held, for the one line Android shows off the screen. */
  setKinds?: (downloads: boolean, uploads: boolean, sharing: boolean) => void;
};

type IosModule = { setBackgroundWork?: (active: boolean) => void };

const counts: Record<BackgroundKind, number> = { download: 0, upload: 0, share: 0 };
let idleWaiters: Array<() => void> = [];
let toldKinds = '';
let iosModule: IosModule | null | undefined;

const total = () => counts.download + counts.upload + counts.share;

const android = (): AndroidService | null =>
  Platform.OS === 'android' ? (NativeModules.ConnectDownloads as AndroidService) || null : null;

const ios = (): IosModule | null => {
  if (Platform.OS !== 'ios') return null;
  if (iosModule === undefined) {
    try {
      // Builds without the module (Expo Go) get null.
      const core = require('expo-modules-core') as typeof import('expo-modules-core');
      iosModule = core.requireOptionalNativeModule<IosModule>('ConnectNearbyShare');
    } catch {
      iosModule = null;
    }
  }
  return iosModule || null;
};

const tellKinds = () => {
  const kinds = [counts.download > 0, counts.upload > 0, counts.share > 0] as const;
  const key = kinds.join();
  if (key === toldKinds) return;
  toldKinds = key;
  android()?.setKinds?.(...kinds);
};

const begin = () => {
  tellKinds();
  // Asked every time: Android may have refused or ended the service earlier.
  android()?.start();
  try {
    ios()?.setBackgroundWork?.(true);
  } catch {
    /* an older build */
  }
};

const end = () => {
  // Nothing to say about work that is over; the next one says what it is.
  toldKinds = '';
  android()?.stop();
  try {
    ios()?.setBackgroundWork?.(false);
  } catch {
    /* an older build */
  }
  const waiters = idleWaiters;
  idleWaiters = [];
  waiters.forEach(done => done());
};

/**
 * Keeps the app working off the screen until the returned function is
 * called. `lingerMs` holds on a little longer, for the request that follows
 * (the post after its photos); `maxMs` lets go by itself, for a caller that
 * may never come back.
 */
export const holdBackground = (
  kind: BackgroundKind,
  options: { lingerMs?: number; maxMs?: number } = {},
): (() => void) => {
  counts[kind] += 1;
  begin();
  let released = false;
  let cap: ReturnType<typeof setTimeout> | null = null;
  const drop = () => {
    counts[kind] = Math.max(0, counts[kind] - 1);
    if (total() === 0) end();
    else tellKinds();
  };
  const release = () => {
    if (released) return;
    released = true;
    if (cap) clearTimeout(cap);
    if (options.lingerMs) setTimeout(drop, options.lingerMs);
    else drop();
  };
  if (options.maxMs) cap = setTimeout(release, options.maxMs);
  return release;
};

export const isBackgroundHeld = (kind?: BackgroundKind) => (kind ? counts[kind] > 0 : total() > 0);

export const whenBackgroundIdle = (): Promise<void> =>
  total() > 0 ? new Promise(resolve => idleWaiters.push(resolve)) : Promise.resolve();

// Android ends the service of an app that is long off the screen. Back on the
// screen with work left, it is started again for the next time the app leaves.
AppState.addEventListener('change', state => {
  if (state === 'active' && total() > 0) begin();
});

/** Lasts as long as anything is held: while it runs, timers work off the screen. */
export const backgroundWorkHeadlessTask = async () => {
  await whenBackgroundIdle();
  // The work may have been done before the service was up.
  if (total() === 0) android()?.stop();
};
