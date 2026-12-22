// Every download in the app (YouTube, Facebook, Watch, music player) goes
// through this queue: one runs, the others wait for their turn.
//
// On Android a service (DownloadService.kt) runs while there is work, so
// downloads go on when the app is off the screen. Downloads show in the app
// only: nothing here puts a notification on the phone.
import { AppState, NativeModules, Platform } from 'react-native';

export const DOWNLOAD_CANCELLED = 'Download cancelled';
/** Shown when other downloads are before the new one. */
export const QUEUED_MESSAGE = 'Added to the queue. It starts when the download before it is done.';

type NativeDownloads = {
  start: () => void;
  stop: () => void;
};

type Entry = {
  id: string;
  begin: () => Promise<void>;
  drop: () => void;
};

const waiting: Entry[] = [];
let running: Entry | null = null;
let idleWaiters: Array<() => void> = [];

const service = (): NativeDownloads | null =>
  Platform.OS === 'android' ? (NativeModules.ConnectDownloads as NativeDownloads) || null : null;

const next = () => {
  if (running) return;
  running = waiting.shift() || null;
  if (!running) {
    service()?.stop();
    const waiters = idleWaiters;
    idleWaiters = [];
    waiters.forEach(done => done());
    return;
  }
  const done = () => {
    running = null;
    next();
  };
  running.begin().then(done, done);
};

/**
 * Runs `run` when all downloads added before it are done, right away when
 * there are none. Settles like `run`; rejects with DOWNLOAD_CANCELLED when it
 * is cancelled before its turn.
 */
export const enqueueDownload = <T>(id: string, run: () => Promise<T>): Promise<T> =>
  new Promise<T>((resolve, reject) => {
    waiting.push({
      id,
      begin: async () => {
        try {
          resolve(await run());
        } catch (error) {
          reject(error);
        }
      },
      drop: () => reject(new Error(DOWNLOAD_CANCELLED)),
    });
    // Asked every time: Android may have refused or ended it earlier.
    service()?.start();
    next();
  });

/** Takes a download out of the queue. False when it runs already or is not there. */
export const cancelWaitingDownload = (id: string): boolean => {
  const index = waiting.findIndex(entry => entry.id === id);
  if (index < 0) return false;
  const [entry] = waiting.splice(index, 1);
  entry.drop();
  return true;
};

export const isDownloadWaiting = (id: string) => waiting.some(entry => entry.id === id);

export const whenDownloadsIdle = (): Promise<void> =>
  running || waiting.length > 0
    ? new Promise(resolve => idleWaiters.push(resolve))
    : Promise.resolve();

// Android ends the service of an app that is long off the screen. Back on the
// screen with work left, it is started again for the next time the app leaves.
AppState.addEventListener('change', state => {
  if (state === 'active' && (running || waiting.length > 0)) service()?.start();
});

/** Lasts as long as the queue has work: while it runs, timers work off the screen. */
export const downloadsHeadlessTask = async () => {
  await whenDownloadsIdle();
  // The queue may have been done before the service was up.
  if (!running) service()?.stop();
};
