// Every download in the app (YouTube, Facebook, Watch, music player) goes
// through this queue: one runs, the others wait for their turn.
//
// While there is work the queue holds backgroundWork.ts, so downloads go on
// when the app is off the screen. Downloads show in the app only: nothing
// here puts a notification on the phone.
import { holdBackground } from './backgroundWork';

export const DOWNLOAD_CANCELLED = 'Download cancelled';
/** Shown when other downloads are before the new one. */
export const QUEUED_MESSAGE = 'Added to the queue. It starts when the download before it is done.';

type Entry = {
  id: string;
  begin: () => Promise<void>;
  drop: () => void;
  /** Lets go of the background for this download. */
  release: () => void;
};

const waiting: Entry[] = [];
let running: Entry | null = null;
let idleWaiters: Array<() => void> = [];

const next = () => {
  if (running) return;
  running = waiting.shift() || null;
  if (!running) {
    const waiters = idleWaiters;
    idleWaiters = [];
    waiters.forEach(done => done());
    return;
  }
  const entry = running;
  const done = () => {
    running = null;
    entry.release();
    next();
  };
  entry.begin().then(done, done);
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
      release: holdBackground('download'),
    });
    next();
  });

/** Takes a download out of the queue. False when it runs already or is not there. */
export const cancelWaitingDownload = (id: string): boolean => {
  const index = waiting.findIndex(entry => entry.id === id);
  if (index < 0) return false;
  const [entry] = waiting.splice(index, 1);
  entry.drop();
  entry.release();
  return true;
};

export const isDownloadWaiting = (id: string) => waiting.some(entry => entry.id === id);

export const whenDownloadsIdle = (): Promise<void> =>
  running || waiting.length > 0
    ? new Promise(resolve => idleWaiters.push(resolve))
    : Promise.resolve();
