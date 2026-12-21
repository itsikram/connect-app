import api from './api';

export type ReportKind = 'profile' | 'comment' | 'story' | 'watch' | 'message' | 'ai';

export type ReportTarget = {
  kind: ReportKind;
  /** The person who wrote or posted it. Nobody did for an AI answer. */
  profileId?: string;
  /** Their name, for the "Block" button. */
  name?: string;
  contentId?: string;
  /** What it says, so our team can judge it. */
  text?: string;
};

export const REPORT_KIND_NAMES: Record<ReportKind, string> = {
  profile: 'profile',
  comment: 'comment',
  story: 'story',
  watch: 'video',
  message: 'message',
  ai: 'AI answer',
};

/** Sends a report to our team. Reporting the same thing twice is fine. */
export async function sendReport(target: ReportTarget, reason: string): Promise<void> {
  const { kind, profileId, contentId } = target;
  const text = String(target.text || '').trim().slice(0, 400);
  const accept = (error: any) => {
    if (error?.response?.status !== 409) throw error;
  };

  if (kind !== 'profile') {
    try {
      await api.post('/report/content', { kind, contentId, profileId, reason, details: text });
      return;
    } catch (error: any) {
      // 404: a server that only knows reports about people.
      if (error?.response?.status !== 404 || !profileId) return accept(error);
    }
  }
  const about = kind === 'profile' ? '' : `${REPORT_KIND_NAMES[kind]} ${contentId || ''}: ${text}`;
  await api.post('/report/profile', { profileId, reason, details: about.trim() }).catch(accept);
}
