// Every download in the app (YouTube, Facebook, Watch, music player) goes
// through this queue: one runs, the others wait for their turn.
//
// On Android a foreground service (DownloadService.kt) runs while there is
// work, so downloads go on when the app is off the screen.
import { NativeModules, Platform } from 'react-native';

export const DOWNLOAD_CANCELLED = 'Download cancelled';
/** Shown when other downloads are before the new one. */
export const QUEUED_MESSAGE = 'Added to the queue. It starts when the download before it is done.';

const NOTIFY_EVERY_MS = 1000;

type NativeDownloads = {
  start: (title: string) => void;
  /** percent below 0: not known yet. */
  update: (title: string, text: string, percent: number) => void;
  stop: () => void;
};

type Entry = {
  id: string;
  title: string;
  begin: () => Promise<void>;
  drop: () => void;
};

const waiting: Entry[] = [];
let running: Entry | null = null;
let idleWaiters: Array<() => void> = [];
let lastNotifiedAt = 0;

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
  lastNotifiedAt = 0;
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
export const enqueueDownload = <T>(id: string, title: string, run: () => Promise<T>): Promise<T> =>
  new Promise<T>((resolve, reject) => {
    waiting.push({
      id,
      title,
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
    service()?.start(title);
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

/**
 * Shows how far the running download is in the service's notification.
 * Returns false where there is no service and the caller has to notify itself.
 */
export const reportDownloadProgress = (title: string, percent: number, stage = '', force = false): boolean => {
  const native = service();
  if (!native) return false;
  const now = Date.now();
  if (!force && now - lastNotifiedAt < NOTIFY_EVERY_MS) return true;
  lastNotifiedAt = now;
  const pct = Math.round(Number(percent) || 0);
  const text = [stage, waiting.length > 0 ? `${waiting.length} waiting` : ''].filter(Boolean).join(' · ');
  native.update(`${pct > 0 ? `${pct}% · ` : ''}${title}`, text, pct > 0 ? pct : -1);
  return true;
};

/** Lasts as long as the queue has work: while it runs, timers work off the screen. */
export const downloadsHeadlessTask = async () => {
  await whenDownloadsIdle();
  // The queue may have been done before the service was up.
  if (!running) service()?.stop();
};
