// My own profile, kept on the phone so its page opens without internet.
//
// One folder per profile: data.json (the profile and what its page had loaded,
// as last seen) and the two pictures at the top of the page. Saved as the page
// is used, so it is always the latest one seen; removed when that account is
// logged out. Keyed by profile id: one account never gets another's.

export type SavedPicture = { url: string; file: string };
export type ProfileCache = {
  profileId: string;
  savedAt: number;
  profile?: any;
  posts?: any[];
  connects?: any[];
  videos?: any[];
  images?: string[];
  cover?: SavedPicture;
  avatar?: SavedPicture;
};
export type PictureSlot = 'cover' | 'avatar';

// Enough to scroll through offline, small enough to read at once.
const LIMITS = { posts: 40, connects: 200, videos: 40, images: 80 } as const;

// Loaded when first used: tests and the web build of the app have no file system.
const fs = (): any => {
  try {
    const module = require('expo-file-system/legacy');
    return module?.documentDirectory ? module : null;
  } catch {
    return null;
  }
};

const safeId = (id: string) => String(id || '').replace(/[^A-Za-z0-9_-]/g, '');
const rootOf = (files: any, id: string) => `${files.documentDirectory}profile-cache/${safeId(id)}/`;

const memory = new Map<string, ProfileCache>();
// Raised on log out: what was still loading for that account is not saved.
const generations = new Map<string, number>();
let queue: Promise<unknown> = Promise.resolve();
const inTurn = <T,>(work: () => Promise<T>): Promise<T> => {
  const next = queue.then(work, work);
  queue = next.catch(() => {});
  return next;
};

const load = async (profileId: string): Promise<ProfileCache | null> => {
  const id = safeId(profileId);
  if (!id) return null;
  const known = memory.get(id);
  if (known) return known;
  const files = fs();
  if (!files) return null;
  try {
    const root = rootOf(files, id);
    const data = JSON.parse(await files.readAsStringAsync(`${root}data.json`)) as ProfileCache;
    if (safeId(data?.profileId) !== id) return null;
    // A picture that is gone is not offered.
    for (const slot of ['cover', 'avatar'] as const) {
      const saved = data[slot];
      if (saved && !(await files.getInfoAsync(saved.file)).exists) delete data[slot];
    }
    memory.set(id, data);
    return data;
  } catch {
    return null;
  }
};

const store = async (files: any, id: string, data: ProfileCache) => {
  const root = rootOf(files, id);
  await files.makeDirectoryAsync(root, { intermediates: true }).catch(() => {});
  // Written beside and moved over: a half-written file never replaces a good one.
  await files.writeAsStringAsync(`${root}data.tmp`, JSON.stringify(data));
  await files.deleteAsync(`${root}data.json`, { idempotent: true });
  await files.moveAsync({ from: `${root}data.tmp`, to: `${root}data.json` });
};

const trimmed = (patch: Partial<ProfileCache>) => {
  const next: any = { ...patch };
  (Object.keys(LIMITS) as (keyof typeof LIMITS)[]).forEach(key => {
    if (Array.isArray(next[key])) next[key] = next[key].slice(0, LIMITS[key]);
  });
  return next;
};

const hash = (text: string) => {
  let h = 5381;
  for (let i = 0; i < text.length; i += 1) h = ((h * 33) ^ text.charCodeAt(i)) >>> 0;
  return h.toString(36);
};

/**
 * The saved profile of one account. Make a new handle when the screen or the
 * account changes: after that account logs out, an old handle saves nothing.
 */
export const openProfileCache = (profileId: string) => {
  const id = safeId(profileId);
  const generation = generations.get(id) || 0;
  const gone = () => !id || (generations.get(id) || 0) !== generation;

  const write = (patch: Partial<ProfileCache>) =>
    inTurn(async () => {
      const files = fs();
      if (!files || gone()) return;
      try {
        const data: ProfileCache = { ...(await load(id)), ...trimmed(patch), profileId: id, savedAt: Date.now() };
        if (gone()) return;
        memory.set(id, data);
        await store(files, id, data);
      } catch (error) {
        console.warn('Could not save the profile for offline use:', (error as Error)?.message);
      }
    });

  return {
    read: () => (gone() ? Promise.resolve(null) : load(id)),
    write,
    /**
     * Keeps a copy of a picture of the page. `url` is the picture as the
     * profile names it, `from` the address actually shown for it.
     */
    async keepPicture(slot: PictureSlot, url: string, from: string, headers?: Record<string, string>) {
      const files = fs();
      if (!files || gone() || !/^https?:/i.test(url || '') || !/^https?:/i.test(from || '')) return;
      const before = (await load(id))?.[slot];
      if (before?.url === url) return;
      const file = `${rootOf(files, id)}${slot}-${hash(url)}.img`;
      try {
        await files.makeDirectoryAsync(rootOf(files, id), { intermediates: true }).catch(() => {});
        const result = await files.downloadAsync(from, file, headers ? { headers } : undefined);
        if (gone() || result.status !== 200) {
          await files.deleteAsync(file, { idempotent: true });
          return;
        }
        await write({ [slot]: { url, file } });
        if (before && before.file !== file) await files.deleteAsync(before.file, { idempotent: true });
      } catch {
        await files.deleteAsync(file, { idempotent: true }).catch(() => {});
      }
    },
  };
};

/** That account logged out: its saved profile goes. */
export const forgetProfileCache = async (profileId: string | undefined | null) => {
  const id = safeId(String(profileId || ''));
  if (!id) return;
  generations.set(id, (generations.get(id) || 0) + 1);
  memory.delete(id);
  const files = fs();
  if (!files) return;
  await inTurn(async () => {
    await files.deleteAsync(rootOf(files, id), { idempotent: true }).catch(() => {});
    memory.delete(id);
  });
};

/** A request that never got an answer: no internet, or the server cannot be reached. */
export const isOfflineError = (error: any) =>
  Boolean(error) && !error.response && Boolean(error.request || /network|timeout|abort/i.test(String(error.message || error.code || '')));
