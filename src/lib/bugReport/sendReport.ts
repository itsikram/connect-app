import * as Clipboard from 'expo-clipboard';
import { File } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import api from '../api';
import { allowOwnFile } from '../shareIntent';
import { drawMarks } from './native';
import { fileUri, hasFile, saveReport, VIDEO_FILE } from './reportStore';
import { reportMessage, type BugReport } from './reportText';

/*
 * "Copy message": the marked pictures and the video go to Connect's own storage
 * (the same as pictures in posts), and their links into the text. Whoever has a
 * link can open it, which is the point: one paste carries everything.
 */
const UPLOAD_TIMEOUT_MS = 5 * 60 * 1000;

async function upload(path: string, field: string, file: { uri: string; name: string; type: string }): Promise<string> {
  const form = new FormData();
  form.append(field, file as any);
  const { data } = await api.post(path, form, { timeout: UPLOAD_TIMEOUT_MS });
  const link = data?.secure_url || data?.url;
  if (!link) throw new Error('The upload gave no link.');
  return link;
}

const forget = (uri: string) => {
  try {
    new File(uri).delete();
  } catch {
    // The phone clears its cache.
  }
};

/** The report with links; what is uploaded already is not sent again. */
async function uploadReport(report: BugReport): Promise<{ report: BugReport; failed: unknown }> {
  const next: BugReport = { ...report, shots: report.shots.map(shot => ({ ...shot })) };
  let failed: unknown = null;
  const attempt = async (work: () => Promise<void>) => {
    try {
      await work();
    } catch (error) {
      console.warn('Bug report upload:', error);
      failed = error || new Error('The upload failed.');
    }
  };
  for (const [index, shot] of next.shots.entries()) {
    if (shot.link || !hasFile(report, shot.file)) continue;
    await attempt(async () => {
      const original = fileUri(report, shot.file);
      const marked = await drawMarks([{ uri: original, marks: shot.marks }]);
      try {
        shot.link = await upload('/upload/', 'image', { uri: marked, name: `${report.id}-${index + 1}.jpg`, type: 'image/jpeg' });
      } finally {
        if (marked !== original) forget(marked);
      }
    });
  }
  const { video } = next;
  if (video && !video.link && hasFile(report, VIDEO_FILE)) {
    await attempt(async () => {
      const link = await upload('/upload/video', 'attachment', {
        uri: fileUri(report, VIDEO_FILE),
        name: `${report.id}.mp4`,
        type: 'video/mp4',
      });
      next.video = { ...video, link };
    });
  }
  return { report: next, failed };
}

/** Uploads and copies one message for saved reports. */
export async function copyReports(reports: BugReport[]): Promise<{ text: string; failed: boolean }> {
  const done: BugReport[] = [];
  let failed = false;
  for (const report of reports) {
    const result = await uploadReport(report);
    // At once: a link must not get lost when a later one fails.
    saveReport(result.report);
    done.push(result.report);
    failed = failed || Boolean(result.failed);
  }
  const text = reportMessage(done);
  await Clipboard.setStringAsync(text);
  const copiedAt = Date.now();
  done.forEach(report => saveReport({ ...report, copiedAt }));
  return { text, failed };
}

const markedPicture = (report: BugReport) =>
  drawMarks(report.shots.map(shot => ({ uri: fileUri(report, shot.file), marks: shot.marks })));

/** The marked pictures themselves, to paste into a chat. Nothing is uploaded. */
export async function copyPicture(report: BugReport): Promise<void> {
  const uri = await markedPicture(report);
  await Clipboard.setImageAsync(await new File(uri).base64());
}

/** The phone's share sheet with the marked pictures or the video. */
export async function shareReport(report: BugReport, what: 'picture' | 'video'): Promise<void> {
  const uri = what === 'video' ? fileUri(report, VIDEO_FILE) : await markedPicture(report);
  await allowOwnFile(uri);
  await Sharing.shareAsync(uri, { mimeType: what === 'video' ? 'video/mp4' : 'image/jpeg' });
}
