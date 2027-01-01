import { Platform } from 'react-native';
import { Directory, File, Paths } from 'expo-file-system';
import type { BugReport } from './reportText';

/*
 * Bug reports kept on this phone until somebody deletes them. Nothing leaves it
 * before "Copy message" is pressed. One folder per account and report:
 *
 *   <documents>/bug-reports/<ownerId>/<id>/report.json
 *                                         /shot-xxxx.jpg   as it was, without the marks
 *                                         /video.mp4
 *
 * On iPhone in Library/Application Support instead, as the call recordings: the
 * Files app can open the documents folder.
 */
const ROOT = 'bug-reports';
const META = 'report.json';
export const VIDEO_FILE = 'video.mp4';
/** Where the phone's side puts new pictures (the app's cache). */
const CACHE = 'bug-report';
const CACHE_AGE_MS = 24 * 60 * 60 * 1000;

type Key = Pick<BugReport, 'ownerId' | 'id'>;

const listeners = new Set<() => void>();
const changed = () => listeners.forEach(listener => listener());
export const onReportsChanged = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

const safeName = (value: string) => String(value || '').replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 64) || 'x';
const ownerFolder = (ownerId: string) =>
  Platform.OS === 'ios'
    ? new Directory(Paths.document.parentDirectory, 'Library', 'Application Support', ROOT, safeName(ownerId))
    : new Directory(Paths.document, ROOT, safeName(ownerId));
const folderOf = ({ ownerId, id }: Key) => new Directory(ownerFolder(ownerId), safeName(id));

const random = () => Math.random().toString(36).slice(2, 8);
export const newReportId = () => `bug-${Date.now().toString(36)}-${random()}`;
export const newShotFile = () => `shot-${random()}.jpg`;

/** Always asked for again: on iPhone the app's folder moves with every update. */
export const fileUri = (report: Key, name: string) => new File(folderOf(report), name).uri;
export const hasFile = (report: Key, name: string) => new File(folderOf(report), name).exists;

/** Saves a report; `files` = { name: uri }, only the new ones. */
export function saveReport(report: BugReport, files: Record<string, string> = {}): BugReport {
  if (!report.id || !report.ownerId) throw new Error('id and ownerId are required');
  const folder = folderOf(report);
  if (!folder.exists) folder.create({ intermediates: true, idempotent: true });
  Object.entries(files).forEach(([name, uri]) => {
    const target = new File(folder, name);
    if (target.exists) target.delete();
    new File(uri).copySync(target);
  });
  const meta = new File(folder, META);
  if (!meta.exists) meta.create({ intermediates: true, overwrite: true });
  meta.writeSync(JSON.stringify(report));
  // Pictures taken out of the report.
  const used = new Set([META, ...report.shots.map(shot => shot.file), ...(report.video ? [VIDEO_FILE] : [])]);
  folder.list().forEach(entry => {
    if (entry instanceof File && !used.has(entry.name)) entry.delete();
  });
  changed();
  return report;
}

/** This account's reports, newest first. */
export function listReports(ownerId: string): BugReport[] {
  const folder = ownerFolder(ownerId);
  if (!ownerId || !folder.exists) return [];
  const found: BugReport[] = [];
  for (const entry of folder.list()) {
    if (!(entry instanceof Directory)) continue;
    try {
      const report = JSON.parse(new File(entry, META).textSync());
      if (report?.id && report.ownerId === ownerId && Array.isArray(report.shots)) found.push(report);
    } catch {
      // Not finished (the app was closed while saving): left out.
    }
  }
  return found.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
}

export function deleteReport(report: Key): void {
  const folder = folderOf(report);
  if (folder.exists) folder.delete();
  changed();
}

/** Pictures nobody kept, a day later. */
export function clearOldCache(now = Date.now()): void {
  try {
    const folder = new Directory(Paths.cache, CACHE);
    if (!folder.exists) return;
    for (const entry of folder.list()) {
      if (entry instanceof File && now - (entry.modificationTime || 0) > CACHE_AGE_MS) entry.delete();
    }
  } catch {
    // The phone empties the cache itself when it needs room.
  }
}
