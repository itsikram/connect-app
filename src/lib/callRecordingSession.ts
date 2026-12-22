import { useSyncExternalStore } from 'react';
import {
  activeRecordingIds,
  beginRecording,
  finishRecording,
  type CallRecordingKind,
  type CallRecordingMeta,
} from './callRecordingFiles';

/*
 * Between the call screen (hooks/useCallRecording: consent, buttons) and the
 * call page (lib/agoraWebHtml: the recorder). The screen prepares a
 * recording and tells the page to start; the page's 'rec-state' messages
 * come here straight from AgoraWebEngine, which opens the file when the page
 * says 'recording' (it knows the format by then) and closes it when the page
 * says 'stopped'. Chunks go to lib/callRecordingFiles directly.
 */

export type PreparedRecording = {
  ownerId: string;
  peerId: string;
  peerName: string;
  peerPic?: string;
  kind: CallRecordingKind;
  channelName: string;
};

export type RecordingEvent =
  | { type: 'started'; id: string; meta: CallRecordingMeta }
  | { type: 'stopping'; id: string; reason: string }
  | { type: 'saved'; id: string; meta: CallRecordingMeta | null; reason: string; error?: string | null }
  | { type: 'failed'; id: string; error: string };

type PageState = {
  type: 'rec-state';
  id: string;
  state: 'recording' | 'stopping' | 'stopped' | 'failed';
  detail?: any;
  again?: boolean;
};

const prepared = new Map<string, PreparedRecording>();
const reasons = new Map<string, string>();
const listeners = new Set<(event: RecordingEvent) => void>();

const emit = (event: RecordingEvent) => {
  listeners.forEach(listener => {
    try {
      listener(event);
    } catch (error) {
      console.warn('callRecordingSession: listener failed', error);
    }
  });
};

export function onRecordingEvent(listener: (event: RecordingEvent) => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Called before the page is told to start: what the file is about. */
export function prepareRecording(id: string, info: PreparedRecording) {
  prepared.set(id, info);
}

export function forgetPreparedRecording(id: string) {
  prepared.delete(id);
}

async function close(id: string, durationMs: number | undefined, error?: string | null) {
  const reason = reasons.get(id) || 'stopped';
  reasons.delete(id);
  prepared.delete(id);
  let meta: CallRecordingMeta | null = null;
  try {
    meta = await finishRecording(id, { durationMs });
  } catch (closeError) {
    console.warn('callRecordingSession: could not close the file', closeError);
  }
  emit({ type: 'saved', id, meta, reason, error: error || null });
}

/** A 'rec-state' message from the call page. */
export function handlePageRecordingState(message: PageState) {
  const { id, state, detail } = message;
  if (!id) return;
  if (state === 'recording') {
    if (message.again) return;
    const info = prepared.get(id);
    if (!info) return;
    try {
      const meta = beginRecording({
        id,
        ...info,
        mimeType: String(detail?.mimeType || ''),
        ext: detail?.ext ? String(detail.ext) : undefined,
        startedAt: Date.now(),
      });
      emit({ type: 'started', id, meta });
    } catch (error: any) {
      console.warn('callRecordingSession: could not open the file', error);
      prepared.delete(id);
      emit({ type: 'failed', id, error: 'The recording could not be saved on this phone' });
    }
    return;
  }
  if (state === 'stopping') {
    const reason = String(detail?.reason || 'stopped');
    reasons.set(id, reason);
    emit({ type: 'stopping', id, reason });
    return;
  }
  if (state === 'stopped') {
    void close(id, typeof detail?.durationMs === 'number' ? detail.durationMs : undefined, detail?.error);
    return;
  }
  if (state === 'failed') {
    const error = String(detail?.error || 'Recording failed');
    if (activeRecordingIds().includes(id)) void close(id, undefined, error);
    else {
      prepared.delete(id);
      emit({ type: 'failed', id, error });
    }
  }
}

/** The call page died (the system closed it): keep what each recording has. */
export function handlePageGone() {
  for (const id of activeRecordingIds()) {
    reasons.set(id, 'page-gone');
    void close(id, undefined);
  }
  prepared.forEach((_, id) => emit({ type: 'failed', id, error: 'The call restarted' }));
  prepared.clear();
}

/*
 * Whether the call in progress is being recorded, for the minimized call bar
 * (it shows a small Recording badge too). Set by hooks/useCallRecording.
 */
export type RecordingIndicator = { on: boolean; byMe: boolean; startedAt: number };
const OFF: RecordingIndicator = { on: false, byMe: false, startedAt: 0 };
let indicator: RecordingIndicator = OFF;
const indicatorListeners = new Set<() => void>();

export function setRecordingIndicator(next: RecordingIndicator | null) {
  const value = next && next.on ? next : OFF;
  if (value.on === indicator.on && value.byMe === indicator.byMe && value.startedAt === indicator.startedAt) return;
  indicator = value;
  indicatorListeners.forEach(listener => listener());
}

export const useRecordingIndicator = (): RecordingIndicator =>
  useSyncExternalStore(
    listener => {
      indicatorListeners.add(listener);
      return () => {
        indicatorListeners.delete(listener);
      };
    },
    () => indicator,
    () => indicator,
  );

/** Tests only. */
export const _resetSessionForTests = () => {
  prepared.clear();
  reasons.clear();
  listeners.clear();
  indicator = OFF;
};
