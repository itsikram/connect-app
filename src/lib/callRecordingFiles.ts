import { Platform } from 'react-native';
import { Directory, File, FileMode, Paths } from 'expo-file-system';

/*
 * Call recordings on this phone, never uploaded (Send to a chat is the
 * user's own choice). One folder per account, so switching accounts shows
 * only that account's recordings:
 *
 *   <documents>/call-recordings/<ownerId>/<id>.<ext>    the recording
 *   <documents>/call-recordings/<ownerId>/<id>.json     what it is
 *
 * On iPhone they are in Library/Application Support instead: the Files app and
 * a computer can open the documents folder, also while Connect is locked.
 *
 * The call page (lib/agoraWebHtml.ts) sends a chunk every second; each is
 * appended to the file the moment it arrives, so memory stays flat and a
 * crash loses at most the last second. A recording that never finished
 * (the app was killed) is closed with what it has the next time the list or
 * a call screen looks (recoverInterrupted).
 *
 * WebM (Android) has no length written by the browser's recorder; the call
 * page leaves room for one in the first chunk and finishRecording() writes
 * the real length into those 8 bytes, in place.
 */

export type CallRecordingKind = 'audio' | 'video';

export type CallRecordingMeta = {
  id: string;
  ownerId: string;
  peerId: string;
  peerName: string;
  peerPic?: string;
  kind: CallRecordingKind;
  mimeType: string;
  ext: string;
  channelName: string;
  startedAt: number;
  finishedAt?: number;
  durationMs: number;
  bytes: number;
  chunks: number;
  status: 'recording' | 'done';
  recovered?: boolean;
  durationOffset?: number | null;
  timecodeScale?: number | null;
};

export type ChunkMessage = {
  id: string;
  seq: number;
  data: string;
  bytes?: number;
  mimeType?: string;
  durationOffset?: number;
  timecodeScale?: number;
};

const ROOT = 'call-recordings';
const CHUNK_MS = 1000;
/** Room a recording needs to start: about ten minutes of video. */
export const MIN_FREE_BYTES = 80 * 1024 * 1024;

const safeName = (value: string) => String(value || '').replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 64) || 'x';

let movedOut = false;
/** Recordings made before they left the documents folder (iPhone). */
const moveOutOfDocuments = (to: Directory) => {
  if (movedOut) return;
  movedOut = true;
  try {
    const from = new Directory(Paths.document, ROOT);
    if (!from.exists) return;
    for (const owner of from.list()) {
      if (!(owner instanceof Directory)) continue;
      const target = new Directory(to, owner.name);
      if (!target.exists) target.create({ intermediates: true, idempotent: true });
      for (const file of owner.list()) {
        if (file instanceof File) file.moveSync(new File(target, file.name));
      }
    }
    from.delete();
  } catch (error) {
    // What is left is moved the next time the app starts.
    console.warn('callRecordingFiles: could not move old recordings', error);
  }
};

const rootFolder = () => {
  if (Platform.OS !== 'ios') return new Directory(Paths.document, ROOT);
  const root = new Directory(Paths.document.parentDirectory, 'Library', 'Application Support', ROOT);
  moveOutOfDocuments(root);
  return root;
};

const ownerFolder = (ownerId: string) => new Directory(rootFolder(), safeName(ownerId));
const metaFile = (ownerId: string, id: string) => new File(ownerFolder(ownerId), `${safeName(id)}.json`);
export const recordingFile = (meta: Pick<CallRecordingMeta, 'ownerId' | 'id' | 'ext'>) =>
  new File(ownerFolder(meta.ownerId), `${safeName(meta.id)}.${safeName(meta.ext || 'webm')}`);

export const newRecordingId = () => `rec-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

/** File extension for a recorder MIME type. */
export const extensionFor = (mimeType: string, kind: CallRecordingKind) => {
  if (/webm/i.test(mimeType)) return 'webm';
  if (/ogg/i.test(mimeType)) return 'ogg';
  if (/mp4/i.test(mimeType)) return kind === 'video' ? 'mp4' : 'm4a';
  return kind === 'video' ? 'webm' : 'm4a';
};

/** A name people can read: "Call with Rahim 2026-12-22 14-05.webm". */
export function recordingFileName(meta: Pick<CallRecordingMeta, 'kind' | 'peerName' | 'startedAt' | 'ext'>) {
  const date = new Date(meta.startedAt || Date.now());
  const pad = (n: number) => String(n).padStart(2, '0');
  const when = `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}-${pad(date.getMinutes())}`;
  const who =
    String(meta.peerName || 'Connect')
      .split('')
      .filter(ch => ch.charCodeAt(0) >= 32 && !'\\/:*?"<>|'.includes(ch))
      .join('')
      .trim() || 'Connect';
  return `${meta.kind === 'video' ? 'Video call' : 'Call'} with ${who} ${when}.${meta.ext || 'webm'}`;
}

const readMeta = (file: File): CallRecordingMeta | null => {
  try {
    if (!file.exists) return null;
    const meta = JSON.parse(file.textSync());
    return meta && meta.id && meta.ownerId ? (meta as CallRecordingMeta) : null;
  } catch {
    return null;
  }
};

const writeMeta = (meta: CallRecordingMeta) => {
  const file = metaFile(meta.ownerId, meta.id);
  if (!file.exists) file.create({ intermediates: true, overwrite: true });
  file.writeSync(JSON.stringify(meta));
};

// Recordings being written in this app run: their chunks are written one at
// a time, in order.
type Active = { meta: CallRecordingMeta; chain: Promise<void> };
const active = new Map<string, Active>();

/** Starts a recording's file and its description. */
export function beginRecording(
  input: Omit<CallRecordingMeta, 'durationMs' | 'bytes' | 'chunks' | 'status' | 'ext'> & { ext?: string },
): CallRecordingMeta {
  if (!input.id || !input.ownerId) throw new Error('id and ownerId are required');
  const meta: CallRecordingMeta = {
    durationMs: 0,
    bytes: 0,
    chunks: 0,
    recovered: false,
    durationOffset: null,
    timecodeScale: null,
    ...input,
    ext: input.ext || extensionFor(input.mimeType, input.kind),
    status: 'recording',
  };
  const folder = ownerFolder(meta.ownerId);
  if (!folder.exists) folder.create({ intermediates: true, idempotent: true });
  const file = recordingFile(meta);
  file.create({ overwrite: true });
  writeMeta(meta);
  active.set(meta.id, { meta, chain: Promise.resolve() });
  return meta;
}

export const isRecordingActive = (id: string) => active.has(id);
export const activeRecordingIds = () => Array.from(active.keys());

/**
 * Appends one chunk. Resolves once it is in the file; rejects when it could
 * not be written (the call page then stops the recording).
 */
export function writeChunk(chunk: ChunkMessage): Promise<void> {
  const entry = active.get(chunk.id);
  if (!entry) return Promise.reject(new Error('This recording is not open'));
  const run = entry.chain.then(async () => {
    const { meta } = entry;
    if (chunk.seq <= meta.chunks) return; // sent twice
    // The page changed format after the file was named (it never does, but
    // a different first chunk must not end up in a file of the wrong kind).
    if (chunk.seq === 1 && chunk.mimeType && chunk.mimeType !== meta.mimeType) {
      meta.mimeType = chunk.mimeType;
    }
    const file = recordingFile(meta);
    await file.write(chunk.data, { encoding: 'base64', append: true });
    meta.chunks = chunk.seq;
    meta.bytes += chunk.bytes ?? Math.floor((chunk.data.length * 3) / 4);
    if (chunk.seq === 1 && chunk.durationOffset != null) {
      meta.durationOffset = chunk.durationOffset;
      meta.timecodeScale = chunk.timecodeScale || 1000000;
    }
    writeMeta(meta);
  });
  entry.chain = run.catch(() => {});
  return run;
}

/** The 8 bytes of a WebM Duration (float64, big-endian, TimecodeScale units). */
export function webmDurationBytes(durationMs: number, timecodeScale?: number | null) {
  const bytes = new Uint8Array(8);
  new DataView(bytes.buffer).setFloat64(0, (durationMs * 1000000) / (timecodeScale || 1000000), false);
  return bytes;
}

function patchDuration(meta: CallRecordingMeta) {
  if (meta.durationOffset == null || meta.durationOffset < 0) return;
  const file = recordingFile(meta);
  if (!file.exists || (file.size || 0) < meta.durationOffset + 8) return;
  const handle = file.open(FileMode.ReadWrite);
  try {
    handle.offset = meta.durationOffset;
    handle.writeBytesSync(webmDurationBytes(meta.durationMs, meta.timecodeScale));
  } finally {
    handle.close();
  }
}

const removeFiles = (meta: Pick<CallRecordingMeta, 'ownerId' | 'id' | 'ext'>) => {
  for (const file of [recordingFile(meta), metaFile(meta.ownerId, meta.id)]) {
    try {
      if (file.exists) file.delete();
    } catch {
      /* already gone */
    }
  }
};

function close(meta: CallRecordingMeta, durationMs: number, recovered: boolean): CallRecordingMeta | null {
  if (!meta.chunks) {
    // Nothing was recorded: no empty entry in the list.
    removeFiles(meta);
    return null;
  }
  const done: CallRecordingMeta = {
    ...meta,
    durationMs: Math.max(0, Math.round(durationMs)),
    status: 'done',
    finishedAt: Date.now(),
    recovered: recovered || meta.recovered || false,
  };
  try {
    patchDuration(done);
  } catch (error) {
    // The file still plays; players then work its length out themselves.
    console.warn('callRecordingFiles: could not write the length', error);
  }
  try {
    const size = recordingFile(done).size;
    if (size) done.bytes = size;
  } catch {
    /* keep the counted size */
  }
  writeMeta(done);
  return done;
}

/** Closes a recording with its real length, once its last chunk is written. */
export async function finishRecording(id: string, { durationMs }: { durationMs?: number } = {}) {
  const entry = active.get(id);
  if (!entry) return null;
  await entry.chain;
  active.delete(id);
  const length = durationMs ?? entry.meta.chunks * CHUNK_MS;
  return close(entry.meta, length, false);
}

/** Recordings cut off (the app was closed or crashed) are closed with what they have. */
export function recoverInterrupted(ownerId: string): string[] {
  const fixed: string[] = [];
  for (const meta of readAll(ownerId)) {
    if (meta.status !== 'recording' || active.has(meta.id)) continue;
    const done = close(meta, meta.chunks * CHUNK_MS, true);
    if (done) fixed.push(done.id);
  }
  return fixed;
}

function readAll(ownerId: string): CallRecordingMeta[] {
  if (!ownerId) return [];
  const folder = ownerFolder(ownerId);
  try {
    if (!folder.exists) return [];
    const out: CallRecordingMeta[] = [];
    for (const entry of folder.list()) {
      if (!(entry instanceof File) || !entry.uri.endsWith('.json')) continue;
      const meta = readMeta(entry);
      if (meta && String(meta.ownerId) === String(ownerId)) out.push(meta);
    }
    return out;
  } catch {
    return [];
  }
}

/** This account's finished recordings, newest first. */
export function listRecordings(ownerId: string): CallRecordingMeta[] {
  return readAll(ownerId)
    .filter(meta => meta.status === 'done' && recordingFile(meta).exists)
    .sort((a, b) => (b.startedAt || 0) - (a.startedAt || 0));
}

export function deleteRecording(meta: Pick<CallRecordingMeta, 'ownerId' | 'id' | 'ext'>) {
  active.delete(meta.id);
  removeFiles(meta);
}

/** Free space on the phone in bytes, or null when the system does not say. */
export function freeSpace(): number | null {
  try {
    const free = Paths.availableDiskSpace;
    return Number.isFinite(free) ? free : null;
  } catch {
    return null;
  }
}

/** Tests only. */
export const _resetForTests = () => {
  active.clear();
  movedOut = false;
};
