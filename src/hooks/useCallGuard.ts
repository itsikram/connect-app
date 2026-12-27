import { useCallback, useEffect, useRef } from 'react';
import { AppState } from 'react-native';
import { useSocket } from '../contexts/SocketContext';
import { fetchCallState } from '../lib/callStatus';

// The server ends an unanswered call after 60 s (CALL_RING_TIMEOUT_MS) and
// tells both sides. This is how long a call screen waits for that message
// before it closes by itself.
export const UNANSWERED_LIMIT_MS = 68 * 1000;
// Answered, but the other person never arrives in the call (their app was
// closed the moment it was answered, their network is gone).
export const CONNECT_LIMIT_MS = 45 * 1000;

export type GuardPhase = 'incoming' | 'outgoing' | 'connecting' | 'connected' | null;
export type CallOverReason = 'no_answer' | 'not_connected' | 'answered_elsewhere' | 'finished';

type Options = {
  channelName: string | null;
  peerId: string;
  phase: GuardPhase;
  /** The call on screen is over: close it. */
  onOver: (reason: CallOverReason) => void;
  /** My outgoing call was answered while this phone was offline. */
  onAnswered: () => void;
};

/**
 * Closes a call screen that would otherwise stay up for ever because a
 * message got lost: the socket was down when the other person hung up or
 * answered, or the call came from a push that arrived late. Same rules as the
 * web app's src/hooks/useCallGuard.js.
 *
 * Returns `askWhenShown()`: call it for a call that came by push. It may have
 * ended already, so the server is asked as soon as it is on screen.
 */
export default function useCallGuard(options: Options): () => void {
  const { channelName, phase } = options;
  const { on, off, isConnected } = useSocket();
  const live = useRef(options);
  live.current = options;
  const askRef = useRef(false);
  const askWhenShown = useCallback(() => { askRef.current = true; }, []);

  const checkNow = useCallback(async () => {
    const asked = live.current;
    if (!asked.channelName || (asked.phase !== 'incoming' && asked.phase !== 'outgoing')) return;
    const state = await fetchCallState({ channelName: asked.channelName, callerId: asked.peerId });
    const now = live.current;
    // Closed, connected or replaced by another call while the server was asked.
    if (now.channelName !== asked.channelName || !now.phase || now.phase === 'connected') return;
    if (state === 'finished') now.onOver('finished');
    if (state !== 'accepted' || now.phase !== asked.phase) return;
    if (now.phase === 'incoming') now.onOver('answered_elsewhere');
    else now.onAnswered();
  }, []);

  useEffect(() => {
    if (!channelName || !phase || phase === 'connected') return undefined;
    const waiting = phase === 'connecting';
    const timer = setTimeout(
      () => live.current.onOver(waiting ? 'not_connected' : 'no_answer'),
      waiting ? CONNECT_LIMIT_MS : UNANSWERED_LIMIT_MS,
    );
    if (waiting) return () => clearTimeout(timer);
    if (askRef.current) {
      askRef.current = false;
      checkNow();
    }
    // Back online, or back in the app: the phone may have slept through it.
    on('connect', checkNow);
    const appState = AppState.addEventListener('change', (state) => {
      if (state === 'active') checkNow();
    });
    return () => {
      clearTimeout(timer);
      off('connect', checkNow);
      appState.remove();
    };
  }, [channelName, phase, checkNow, on, off]);

  // The first connection of an app that this call started: it is up before
  // on('connect') can hear of it, and what the server said until then is lost.
  const wasConnected = useRef(isConnected);
  useEffect(() => {
    if (isConnected && !wasConnected.current) checkNow();
    wasConnected.current = isConnected;
  }, [isConnected, checkNow]);

  return askWhenShown;
}
