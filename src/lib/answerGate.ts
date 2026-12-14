/**
 * Answering a call that also rings on my other devices (the web app in a
 * browser tab, another phone). The server lets only the first answer
 * through: it confirms that device with a "call-accepted" echo and tells every
 * other device "<type>-call-cancelled" (reason answered_elsewhere). All my
 * devices join Agora under the same uid (a hash of my profile id, see
 * agoraUid), and the native video viewer under the same screen-share uid, so a
 * device that joined before hearing back would push the device that really
 * answered out of the call. The call screens join only once this resolves to
 * something other than "cancelled".
 *
 * Same rules as the web app's src/rtc/answerGate.js.
 */

export type AnswerOutcome = 'confirmed' | 'cancelled' | 'timeout';

type Handler = (data?: any) => void;
type SocketLike = {
  on: (event: string, handler: Handler) => void;
  off: (event: string, handler: Handler) => void;
  emit: (event: string, data?: any) => void;
};

export const ANSWER_CONFIRM_TIMEOUT_MS = 4000;

/**
 * Sends `answer-call` and resolves with "confirmed" (this device answered),
 * "cancelled" (another device answered first, or the call ended meanwhile;
 * the call screen's own cancel/end listener closes it) or "timeout" (no reply
 * in time: join anyway rather than leave the caller waiting).
 */
export function answerAndWaitForConfirm(
  socket: SocketLike,
  { to, channelName, isAudio }: { to: string; channelName: string; isAudio: boolean },
  { timeoutMs = ANSWER_CONFIRM_TIMEOUT_MS }: { timeoutMs?: number } = {},
): Promise<AnswerOutcome> {
  const type = isAudio ? 'audio' : 'video';
  const channel = String(channelName);
  let settle: (outcome: AnswerOutcome) => void = () => {};
  const result = new Promise<AnswerOutcome>((resolve) => { settle = resolve; });
  let timer: ReturnType<typeof setTimeout> | null = null;
  let done = false;

  const onAccepted: Handler = (data = {}) => {
    if (String(data?.channelName) === channel) finish('confirmed');
  };
  const onClosed: Handler = (data = {}) => {
    if (!data?.channelName || String(data.channelName) === channel) finish('cancelled');
  };
  const events: Array<[string, Handler]> = [
    ['call-accepted', onAccepted],
    [`${type}-call-cancelled`, onClosed],
    [`${type}-call-ended`, onClosed],
  ];
  function finish(outcome: AnswerOutcome) {
    if (done) return;
    done = true;
    if (timer) clearTimeout(timer);
    events.forEach(([event, handler]) => socket.off(event, handler));
    settle(outcome);
  }

  // Listen before sending, so a fast reply is never missed.
  events.forEach(([event, handler]) => socket.on(event, handler));
  timer = setTimeout(() => finish('timeout'), timeoutMs);
  socket.emit('answer-call', { to: String(to), channelName, isAudio: !!isAudio });
  return result;
}
