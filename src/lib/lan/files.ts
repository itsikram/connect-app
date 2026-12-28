// Photos, voice notes and small files of a chat, sent through the private line
// in pieces before the message that shows them. Big files belong to Connect Share.
//
//   {k:'file', id, n, d}   piece n (from 0), base64
// and in the message itself: file: {id, ext, size, parts}
import { fromBase64, toBase64 } from './crypto';

export const LAN_FILE_MAX = 25 * 1024 * 1024;
const PIECE = 48 * 1024;
const MAX_OPEN = 4; // files coming in from one phone at the same time
const EXT = /^(jpe?g|png|gif|webp|heic|heif|mp4|mov|m4v|webm|3gp|m4a|mp3|aac|wav|ogg|opus|caf|pdf|docx?|xlsx?|pptx?|txt|csv|zip)$/i;

export interface LanFileSystem {
  size(uri: string): Promise<number>;
  read(uri: string, at: number, length: number): Promise<Uint8Array>;
  /** A new empty file in the app's own folder. */
  create(name: string): Promise<string>;
  append(uri: string, bytes: Uint8Array): Promise<void>;
  /** Gives it its real name; resolves the new address. */
  rename(uri: string, name: string): Promise<string>;
  remove(uri: string): Promise<void>;
}
interface Coming {
  peer: string;
  uri: Promise<string>;
  next: number;
  size: number;
  work: Promise<unknown>;
  broken: boolean;
}

const extOf = (uri: string) => {
  const ext = /\.([a-z0-9]{1,8})(?:[?#].*)?$/i.exec(uri)?.[1] || '';
  return EXT.test(ext) ? ext.toLowerCase() : 'bin';
};

export const createLanFiles = ({
  fs,
  send,
  newId,
}: {
  fs: LanFileSystem;
  send: (peer: string, message: object) => Promise<boolean>;
  newId: () => string;
}) => {
  const coming = new Map<string, Coming>();
  const forget = (key: string, remove: boolean) => {
    const file = coming.get(key);
    coming.delete(key);
    if (file && remove) void file.work.then(() => file.uri.then(fs.remove)).catch(() => {});
  };

  return {
    /** Resolves what the message says about the file, or null when it did not go out. */
    async send(peer: string, uri: string) {
      const size = await fs.size(uri).catch(() => 0);
      if (!size || size > LAN_FILE_MAX) return null;
      const id = newId();
      const parts = Math.ceil(size / PIECE);
      for (let n = 0; n < parts; n += 1) {
        const piece = await fs.read(uri, n * PIECE, Math.min(PIECE, size - n * PIECE));
        if (!(await send(peer, { k: 'file', id, n, d: toBase64(piece) }))) return null;
      }
      return { id, ext: extOf(uri), size, parts };
    },
    /** A piece from the other phone. They come in order. */
    receive(peer: string, raw: any) {
      const id = typeof raw?.id === 'string' && /^[\w-]{6,40}$/.test(raw.id) ? raw.id : '';
      if (!id || typeof raw.d !== 'string') return;
      const key = `${peer}:${id}`;
      let file = coming.get(key);
      if (!file) {
        if (raw.n !== 0) return;
        const mine = [...coming].filter(([, one]) => one.peer === peer);
        if (mine.length >= MAX_OPEN) forget(mine[0][0], true);
        file = { peer, uri: fs.create(`${id}.part`), next: 0, size: 0, work: Promise.resolve(), broken: false };
        file.uri.catch(() => {});
        coming.set(key, file);
      }
      const piece = fromBase64(raw.d);
      if (raw.n !== file.next || !piece || piece.length > PIECE || file.size + piece.length > LAN_FILE_MAX) {
        file.broken = true;
        return;
      }
      file.next += 1;
      file.size += piece.length;
      const target = file;
      file.work = file.work
        .then(async () => fs.append(await target.uri, piece))
        .catch(() => {
          target.broken = true;
        });
    },
    /** The file a message speaks of: its address on this phone, or undefined when it is not whole. */
    async take(peer: string, about: any): Promise<string | undefined> {
      const key = `${peer}:${about?.id}`;
      const file = coming.get(key);
      if (!file) return undefined;
      await file.work;
      if (file.broken || file.size !== about.size || file.next !== about.parts) {
        forget(key, true);
        return undefined;
      }
      coming.delete(key);
      const ext = EXT.test(String(about.ext)) ? String(about.ext).toLowerCase() : 'bin';
      return fs.rename(await file.uri, `${about.id}.${ext}`);
    },
    /** The line is gone: half files go too. */
    drop(peer: string) {
      [...coming].filter(([, file]) => file.peer === peer).forEach(([key]) => forget(key, true));
    },
  };
};
export type LanFiles = ReturnType<typeof createLanFiles>;
