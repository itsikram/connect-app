import { RefObject, useCallback, useEffect, useRef, useState } from 'react';
import { useSocket } from '../contexts/SocketContext';
import { useModernToast } from '../contexts/ModernToastContext';
import type { AgoraWebEngineHandle } from '../components/AgoraWebEngine';
import { freeSpace, MIN_FREE_BYTES, newRecordingId, recoverInterrupted } from '../lib/callRecordingFiles';
import {
  forgetPreparedRecording,
  onRecordingEvent,
  prepareRecording,
  setRecordingIndicator,
} from '../lib/callRecordingSession';

/*
 * Recording a call, with the other person's consent (same as the website's
 * callRecording/useCallRecording.js; the server side is the calling
 * socket's call-record-* events, sockets/callRecording.js):
 *
 *   Record -> call-record-request -> they see "<name> wants to record this
 *   call" -> Allow -> call-record-response allowed -> the call page starts
 *   recording -> call-record-state started -> both see the badge, hear a tone.
 *
 * The recording is made by the call page on this phone and saved here
 * (lib/callRecordingFiles); nothing is uploaded.
 */

export type RecordingPrompt = { from: string; channelName: string; requestId: string; kind: string; name: string };
export type RecordingNotice = { text: string; at: number };

export type CallRecordingState = {
  mine: 'idle' | 'asking' | 'starting' | 'recording' | 'saving';
  theirs: boolean;
  prompt: RecordingPrompt | null;
  notice: RecordingNotice | null;
  peer: string;
  elapsedMs: number;
  theirElapsedMs: number;
  request: () => void;
  cancel: () => void;
  stop: () => void;
  allow: () => void;
  decline: () => void;
  dismissNotice: () => void;
};

const NOTICE_MS = 4500;
// The socket away this long while I record: the recording stops (the
// server would stop it for the other person anyway).
const OFFLINE_STOP_MS = 10000;
// The page did not start recording in this time: tell the other person it's off.
const START_TIMEOUT_MS = 10000;
// The page did not say it saved in this time after Stop.
const SAVE_TIMEOUT_MS = 15000;

const firstName = (name?: string | null) => String(name || '').trim().split(/\s+/)[0] || '';

const DENIED: Record<string, (name: string) => string> = {
  declined: n => `${n} declined the recording`,
  'auto-declined': n => `${n} doesn't allow call recording`,
  timeout: n => `${n} didn't answer`,
  'other-recording': n => `${n} is already recording this call`,
  'other-asking': n => `${n} is asking to record. Answer them first`,
  'already-recording': () => 'This call is already being recorded',
  'too-soon': () => 'Wait a moment before asking again',
  'too-many': () => "You've asked too many times in this call",
  'no-call': () => 'Recording can start once the call is connected',
};

export function useCallRecording({
  active,
  ready,
  channelName,
  peerId,
  peerName,
  peerPic,
  myId,
  kind,
  myName,
  engineRef,
}: {
  /** In an accepted call. */
  active: boolean;
  /** The call page is in the channel (it records). */
  ready: boolean;
  channelName?: string | null;
  peerId?: string | null;
  peerName?: string | null;
  peerPic?: string | null;
  myId: string;
  myName?: string | null;
  kind: 'audio' | 'video';
  engineRef: RefObject<AgoraWebEngineHandle | null>;
}): CallRecordingState {
  const { emit: socketEmit, on: onSocket, off: offSocket } = useSocket();
  const { showToast } = useModernToast();
  const [mine, setMine] = useState<CallRecordingState['mine']>('idle');
  const [theirs, setTheirs] = useState(false);
  const [prompt, setPrompt] = useState<RecordingPrompt | null>(null);
  const [notice, setNotice] = useState<RecordingNotice | null>(null);
  const [startedAt, setStartedAt] = useState(0);
  const [theirStartedAt, setTheirStartedAt] = useState(0);
  const [, setTick] = useState(0);

  const live = useRef({ channelName, peerId, peerName, peerPic, myId, myName, kind, ready });
  live.current = { channelName, peerId, peerName, peerPic, myId, myName, kind, ready };
  const mineRef = useRef<CallRecordingState['mine']>('idle');
  const requestIdRef = useRef<string | null>(null);
  const recordingIdRef = useRef<string | null>(null);
  const reasonRef = useRef('stopped');
  const offlineTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const startTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const setMineState = (next: CallRecordingState['mine']) => {
    mineRef.current = next;
    setMine(next);
  };

  const peer = firstName(peerName) || 'They';
  const showNotice = useCallback((text: string) => setNotice({ text, at: Date.now() }), []);

  useEffect(() => {
    if (!notice) return undefined;
    const timer = setTimeout(() => setNotice(null), NOTICE_MS);
    return () => clearTimeout(timer);
  }, [notice]);

  useEffect(() => {
    if (mine !== 'recording' && !theirs) return undefined;
    const id = setInterval(() => setTick(n => n + 1), 1000);
    return () => clearInterval(id);
  }, [mine, theirs]);

  const emit = useCallback(
    (event: string, payload: Record<string, unknown>) => {
      socketEmit(event, { to: String(live.current.peerId || ''), channelName: live.current.channelName, ...payload });
    },
    [socketEmit],
  );

  const tone = useCallback((which: 'start' | 'stop') => {
    engineRef.current?.send({ type: 'recordTone', kind: which });
  }, [engineRef]);

  const clearTimer = (ref: { current: ReturnType<typeof setTimeout> | null }) => {
    if (ref.current) clearTimeout(ref.current);
    ref.current = null;
  };

  /** Ends my recording (or my question); the page saves what it has. */
  const stopRecording = useCallback(
    (reason = 'stopped') => {
      const state = mineRef.current;
      if (state === 'asking') {
        if (requestIdRef.current) emit('call-record-cancel', { requestId: requestIdRef.current });
        requestIdRef.current = null;
        setMineState('idle');
        return;
      }
      if (state !== 'recording' && state !== 'starting') return;
      clearTimer(offlineTimerRef);
      clearTimer(startTimerRef);
      setMineState('saving');
      reasonRef.current = reason;
      // The badge goes at once on both sides; the file is closed after.
      emit('call-record-state', { requestId: requestIdRef.current, state: 'stopped' });
      requestIdRef.current = null;
      if (state === 'recording') tone('stop');
      engineRef.current?.send({ type: 'recordStop', reason });
      clearTimer(saveTimerRef);
      saveTimerRef.current = setTimeout(() => {
        // The page never answered (it was gone): the file is closed by the
        // next recovery; the screen moves on.
        saveTimerRef.current = null;
        if (mineRef.current === 'saving') {
          recordingIdRef.current = null;
          setStartedAt(0);
          setMineState('idle');
        }
      }, SAVE_TIMEOUT_MS);
    },
    [emit, engineRef, tone],
  );

  const startRecording = useCallback(
    (requestId: string) => {
      const ctx = live.current;
      const id = newRecordingId();
      recordingIdRef.current = id;
      requestIdRef.current = requestId;
      setMineState('starting');
      prepareRecording(id, {
        ownerId: String(ctx.myId),
        peerId: String(ctx.peerId || ''),
        peerName: String(ctx.peerName || ''),
        peerPic: ctx.peerPic ? String(ctx.peerPic) : '',
        kind: ctx.kind,
        channelName: String(ctx.channelName || ''),
      });
      engineRef.current?.send({
        type: 'recordStart',
        id,
        kind: ctx.kind,
        peerName: String(ctx.peerName || ''),
        myName: String(ctx.myName || ''),
      });
      clearTimer(startTimerRef);
      startTimerRef.current = setTimeout(() => {
        startTimerRef.current = null;
        if (mineRef.current !== 'starting' || recordingIdRef.current !== id) return;
        forgetPreparedRecording(id);
        engineRef.current?.send({ type: 'recordStop', reason: 'failed' });
        emit('call-record-state', { requestId, state: 'stopped' });
        requestIdRef.current = null;
        recordingIdRef.current = null;
        setMineState('idle');
        showNotice("Recording didn't start");
      }, START_TIMEOUT_MS);
    },
    [emit, engineRef, showNotice],
  );

  // What the call page and the file say.
  useEffect(
    () =>
      onRecordingEvent(event => {
        if (event.id !== recordingIdRef.current) return;
        if (event.type === 'started') {
          clearTimer(startTimerRef);
          if (mineRef.current !== 'starting') return;
          setStartedAt(Date.now());
          setMineState('recording');
          emit('call-record-state', { requestId: requestIdRef.current, state: 'started' });
          tone('start');
          return;
        }
        if (event.type === 'stopping') {
          // The page stopped by itself (the phone is full, a recorder error).
          if (mineRef.current === 'recording') stopRecording(event.reason);
          return;
        }
        if (event.type === 'failed') {
          clearTimer(startTimerRef);
          if (requestIdRef.current) emit('call-record-state', { requestId: requestIdRef.current, state: 'stopped' });
          requestIdRef.current = null;
          recordingIdRef.current = null;
          setStartedAt(0);
          setMineState('idle');
          showNotice(`Recording didn't start: ${event.error}`);
          return;
        }
        if (event.type === 'saved') {
          clearTimer(saveTimerRef);
          clearTimer(startTimerRef);
          const wasRecording = mineRef.current === 'recording';
          if (wasRecording) {
            emit('call-record-state', { requestId: requestIdRef.current, state: 'stopped' });
            tone('stop');
          }
          requestIdRef.current = null;
          recordingIdRef.current = null;
          setStartedAt(0);
          setMineState('idle');
          const reason = event.reason || reasonRef.current;
          if (event.meta) {
            showToast({
              type: 'success',
              title: 'Call recording saved',
              message:
                reason === 'offline'
                  ? "Connection lost, so the recording stopped. It's in Menu › Call recordings."
                  : reason === 'store-failed'
                    ? 'The phone ran out of room, so the recording stopped. What it has is in Menu › Call recordings.'
                    : 'Saved on this phone. Find it in Menu › Call recordings.',
            });
          } else {
            showNotice('The recording could not be saved');
          }
        }
      }),
    [emit, showNotice, showToast, stopRecording, tone],
  );

  /** Record tapped: ask the other person. */
  const request = useCallback(() => {
    if (mineRef.current !== 'idle' || !active) return;
    if (theirs) {
      showNotice(`${peer} is already recording this call`);
      return;
    }
    if (!live.current.ready) {
      showNotice('Recording can start once the call is connected');
      return;
    }
    const free = freeSpace();
    if (free !== null && free < MIN_FREE_BYTES) {
      showNotice('Not enough free space on this phone to record');
      return;
    }
    setMineState('asking');
    emit('call-record-request', { kind: live.current.kind });
  }, [active, theirs, peer, emit, showNotice]);

  const cancel = useCallback(() => {
    if (mineRef.current === 'asking') stopRecording('cancelled');
  }, [stopRecording]);

  const answer = useCallback(
    (allow: boolean) => {
      const current = prompt;
      if (!current) return;
      setPrompt(null);
      socketEmit('call-record-answer', {
        to: current.from,
        channelName: current.channelName,
        requestId: current.requestId,
        allow,
      });
    },
    [prompt, socketEmit],
  );

  // Socket events for this call.
  useEffect(() => {
    if (!active || !channelName) return undefined;
    const sameChannel = (payload: any) => String(payload?.channelName || '') === String(channelName);

    const onRequest = (payload: any) => {
      if (!sameChannel(payload) || String(payload.from) !== String(peerId)) return;
      setPrompt({
        from: String(payload.from),
        channelName: String(payload.channelName),
        requestId: String(payload.requestId),
        kind: String(payload.kind || ''),
        name: String(payload.name || peerName || ''),
      });
    };
    const onCancelled = (payload: any) => {
      if (!sameChannel(payload)) return;
      setPrompt(current => (current && current.requestId === payload.requestId ? null : current));
      if (payload.reason === 'timeout') showNotice('The recording request ran out of time');
    };
    const onAsked = (payload: any) => {
      if (!sameChannel(payload) || mineRef.current !== 'asking') return;
      requestIdRef.current = String(payload.requestId);
    };
    const onResponse = (payload: any) => {
      if (!sameChannel(payload) || mineRef.current !== 'asking') return;
      if (payload.requestId && requestIdRef.current && payload.requestId !== requestIdRef.current) return;
      if (payload.allowed) {
        startRecording(String(payload.requestId));
        return;
      }
      requestIdRef.current = null;
      setMineState('idle');
      const text = DENIED[payload.reason] || DENIED.declined;
      showNotice(text(firstName(peerName) || 'They'));
    };
    const onState = (payload: any) => {
      if (!sameChannel(payload)) return;
      const by = String(payload.by || payload.from || '');
      if (by && by === String(myId)) {
        // The server ended my recording (it lost me for too long).
        if (payload.state === 'stopped' && (mineRef.current === 'recording' || mineRef.current === 'starting')) {
          stopRecording('offline');
        }
        return;
      }
      const on = payload.state === 'started';
      setTheirs(was => {
        if (was !== on && (!payload.sync || on)) tone(on ? 'start' : 'stop');
        return on;
      });
      setTheirStartedAt(at => (on ? at || Date.now() : 0));
    };
    const onConnect = () => {
      clearTimer(offlineTimerRef);
      if (mineRef.current === 'recording' && requestIdRef.current) {
        emit('call-record-state', { requestId: requestIdRef.current, state: 'started' });
      }
      emit('call-record-sync', {});
    };
    const onDisconnect = () => {
      if (mineRef.current !== 'recording' || offlineTimerRef.current) return;
      offlineTimerRef.current = setTimeout(() => {
        offlineTimerRef.current = null;
        if (mineRef.current === 'recording') stopRecording('offline');
      }, OFFLINE_STOP_MS);
    };

    onSocket('call-record-request', onRequest);
    onSocket('call-record-cancelled', onCancelled);
    onSocket('call-record-asked', onAsked);
    onSocket('call-record-response', onResponse);
    onSocket('call-record-state', onState);
    onSocket('connect', onConnect);
    onSocket('disconnect', onDisconnect);
    // Joined (or came back to) a call that may already be recorded.
    emit('call-record-sync', {});
    return () => {
      offSocket('call-record-request', onRequest);
      offSocket('call-record-cancelled', onCancelled);
      offSocket('call-record-asked', onAsked);
      offSocket('call-record-response', onResponse);
      offSocket('call-record-state', onState);
      offSocket('connect', onConnect);
      offSocket('disconnect', onDisconnect);
    };
  }, [active, channelName, peerId, peerName, myId, onSocket, offSocket, emit, showNotice, startRecording, stopRecording, tone]);

  // The call ended: the page saves what was recorded (its leave stops it too).
  useEffect(() => {
    if (active) return undefined;
    setPrompt(null);
    setTheirs(false);
    setTheirStartedAt(0);
    if (mineRef.current !== 'idle' && mineRef.current !== 'saving') stopRecording('call-ended');
    return undefined;
  }, [active, channelName, stopRecording]);

  useEffect(
    () => () => {
      clearTimer(offlineTimerRef);
      clearTimer(startTimerRef);
    },
    [],
  );

  // The minimized call bar shows it too.
  useEffect(() => {
    const byMe = mine === 'recording';
    setRecordingIndicator(byMe || theirs ? { on: true, byMe, startedAt: byMe ? startedAt : theirStartedAt } : null);
  }, [mine, theirs, startedAt, theirStartedAt]);
  useEffect(() => () => setRecordingIndicator(null), []);

  // Recordings the app was closed in the middle of are closed with what they have.
  useEffect(() => {
    if (!myId) return;
    try {
      recoverInterrupted(String(myId));
    } catch {
      /* the list tries again */
    }
  }, [myId]);

  const now = Date.now();
  return {
    mine,
    theirs,
    prompt,
    notice,
    peer,
    elapsedMs: mine === 'recording' && startedAt ? now - startedAt : 0,
    theirElapsedMs: theirs && theirStartedAt ? now - theirStartedAt : 0,
    request,
    cancel,
    stop: () => stopRecording('stopped'),
    allow: () => answer(true),
    decline: () => answer(false),
    dismissNotice: () => setNotice(null),
  };
}

export const formatRecordingTime = (ms: number) => {
  const total = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return h ? `${h}:${pad(m)}:${pad(s)}` : `${pad(m)}:${pad(s)}`;
};
