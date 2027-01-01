/*
 * The message of a bug report: what somebody pastes into a chat or a task so
 * the fault can be found and fixed without asking back. Plain text only.
 *
 * The website writes the same message (web: src/bugReport/reportText.js).
 * Keep the two in step.
 */

/** Fractions (0..1) of the picture, so a mark fits it at any size. */
export type Box = { x: number; y: number; w: number; h: number };
export type Mark = Box & {
  text: string;
  /** What the mark is on: button "Send". */
  on?: string;
};
export type Shot = {
  /** File name in the report's folder. */
  file: string;
  w: number;
  h: number;
  marks: Mark[];
  /** Moment in the video this picture is from. */
  timeMs?: number;
  link?: string;
};
export type BugReport = {
  id: string;
  ownerId: string;
  platform: string;
  page: string;
  title?: string;
  device: string;
  createdAt: number;
  note: string;
  errors: string[];
  shots: Shot[];
  video?: { durationMs: number; link?: string };
  copiedAt?: number | null;
};

const percent = (value?: number) => `${Math.round((Number(value) || 0) * 100)}%`;

export const clock = (ms?: number) => {
  const seconds = Math.max(0, Math.round((Number(ms) || 0) / 1000));
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
};

/** "top left", "middle", "bottom right"... of the middle of a mark. */
export const placeOf = ({ x = 0, y = 0, w = 0, h = 0 }: Partial<Box>) => {
  const third = (value: number, names: string[]) => names[value < 1 / 3 ? 0 : value < 2 / 3 ? 1 : 2];
  const row = third(y + h / 2, ['top', 'middle', 'bottom']);
  const column = third(x + w / 2, ['left', '', 'right']);
  return `${row} ${column}`.trim();
};

const oneLine = (value?: string) => String(value || '').replace(/\s+/g, ' ').trim();
// Keeps the lines a person typed, set in under the line they belong to.
const typed = (value: string, indent: string) =>
  String(value || '')
    .split(/\r?\n/)
    .map(line => line.trim())
    .filter(Boolean)
    .join(`\n${indent}`);

const when = (at: number) => {
  const date = new Date(at || Date.now());
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
};

/** Everything a person typed, for the list: the note, else the first marks. */
export const reportSummary = (report: BugReport) =>
  [report.note, ...(report.shots || []).flatMap(shot => (shot.marks || []).map(mark => mark.text))]
    .map(oneLine)
    .filter(Boolean)
    .join(' · ');

export const markCount = (report: BugReport) =>
  (report.shots || []).reduce((sum, shot) => sum + (shot.marks || []).length, 0);

function reportLines(report: BugReport): string[] {
  const lines: string[] = [];
  const page = oneLine(report.page) || 'unknown page';
  const title = oneLine(report.title);
  lines.push(`Where: ${report.platform || 'App'}, ${page}${title ? ` (${title})` : ''}`);
  if (report.note) lines.push(`Problem: ${typed(report.note, '  ')}`);

  const shots = report.shots || [];
  shots.forEach((shot, index) => {
    const name = shots.length > 1 ? `Picture ${index + 1}` : 'Picture';
    const at = shot.timeMs != null ? ` (video at ${clock(shot.timeMs)})` : '';
    lines.push(`${name}${at}: ${shot.link || 'not uploaded, I attach it by hand'}`);
    (shot.marks || []).forEach((mark, number) => {
      lines.push(`  Mark ${number + 1}: ${typed(mark.text, '    ') || '(no text, see the picture)'}`);
      const on = oneLine(mark.on);
      lines.push(
        `    Area: ${placeOf(mark)}, left ${percent(mark.x)}, top ${percent(mark.y)}, ${percent(mark.w)} wide, ${percent(mark.h)} high${on ? `; on ${on}` : ''}`,
      );
    });
  });
  if (report.video) {
    lines.push(
      `Video (${clock(report.video.durationMs)}): ${report.video.link || 'not uploaded, I attach it by hand'}`,
    );
  }
  const errors = (report.errors || []).map(oneLine).filter(Boolean);
  if (errors.length) {
    lines.push('Errors just before:');
    errors.forEach(error => lines.push(`  ${error}`));
  }
  lines.push(`Device: ${[oneLine(report.device), when(report.createdAt)].filter(Boolean).join(', ')}`);
  return lines;
}

// For whoever gets the message, a person or an AI.
const HOW_TO_LOOK = 'Open the picture links to see it: the numbered marks are drawn on the pictures.';

/** One message for one or more reports, oldest first. */
export function reportMessage(input: BugReport | BugReport[]): string {
  const reports = (Array.isArray(input) ? input : [input])
    .filter(Boolean)
    .sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
  if (!reports.length) return '';
  const help = reports.some(report => (report.shots || []).some(shot => shot.link)) ? [HOW_TO_LOOK] : [];
  if (reports.length === 1) {
    return ['Connect bug report. Please fix this.', ...help, '', ...reportLines(reports[0])].join('\n');
  }
  return [
    `Connect bug reports (${reports.length}). Please fix these.`,
    ...help,
    ...reports.flatMap((report, index) => ['', `--- Bug ${index + 1} ---`, ...reportLines(report)]),
  ].join('\n');
}
