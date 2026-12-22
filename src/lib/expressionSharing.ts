/**
 * Kept in step with web/src/utils/expressionSharing.js, except for 'text'
 * (the app also shares a mood it only leans to, as "Maybe happy").
 *
 * Sends this person's expression to the friend whose chat is open.
 *
 * - Only changes are sent, the first at once, and the latest always goes out
 *   (quick ones are joined, at most one per interval).
 * - Nothing is queued while offline: a backlog of old expressions is worth
 *   nothing to the friend. They get the current one after the reconnect.
 * - When sharing ends (a call, the setting, another chat, the app in the
 *   background) the friend is told with emotion_stop, so an old expression never looks live.
 */
export const SHARE_INTERVAL_MS = 200;

export type SharedExpression = {
  label: string;
  expression: string;
  emoji: string;
  confidence: number;
  /** What the friend reads when it is not the label itself ("Maybe happy"). */
  text?: string;
};
export type ShareTarget = { profileId?: string; connectId?: string };
type ShareSocket = {
  readonly connected: boolean;
  emit: (event: string, data: any, ack?: (result: any) => void) => void;
};

const keyOf = (item: SharedExpression) => `${item.text || item.label}|${item.expression}`;

export function createExpressionSharer(
  socket: ShareSocket,
  { intervalMs = SHARE_INTERVAL_MS }: { intervalMs?: number } = {},
) {
  let latest: SharedExpression | null = null; // what the camera shows now
  let target: ShareTarget | null = null;
  let sentKey: string | null = null;
  let sentTo: string | null = null; // the friend who sees an expression of ours
  let sentAt = 0;
  let timer: ReturnType<typeof setTimeout> | null = null;

  const clearTimer = () => {
    if (timer) clearTimeout(timer);
    timer = null;
  };

  const takeBack = () => {
    // Kept by the socket service while offline and sent first after the reconnect.
    if (sentTo) socket.emit('emotion_stop', { connectId: sentTo });
    sentTo = null;
    sentKey = null;
  };

  const send = () => {
    if (!latest || !target?.profileId || !target?.connectId || !socket.connected) return;
    if (sentTo && sentTo !== target.connectId) takeBack();
    if (keyOf(latest) === sentKey) return;
    sentKey = keyOf(latest);
    sentTo = target.connectId;
    sentAt = Date.now();
    const confidence = Math.round((Number(latest.confidence) || 0) * 100) / 100;
    const text = latest.text || latest.label;
    socket.emit(
      'emotion_change',
      {
        profileId: target.profileId,
        connectId: target.connectId,
        emotion: `${latest.emoji} ${text}`,
        emotionText: text,
        emoji: latest.emoji,
        confidence,
        quality: confidence,
        expression: latest.expression || 'none',
        source: 'device',
      },
      (ack: any) => {
        if (!ack?.ok) {
          console.warn('[expressions] the friend did not get this expression:', ack?.error || ack);
        }
      },
    );
  };

  return {
    /** A new expression of mine: { label, expression, emoji, confidence }. */
    share(item: SharedExpression, nextTarget: ShareTarget) {
      latest = item;
      target = nextTarget;
      if (timer) return;
      const wait = intervalMs - (Date.now() - sentAt);
      if (wait <= 0) {
        send();
        return;
      }
      timer = setTimeout(() => {
        timer = null;
        send();
      }, wait);
    },
    /** The face-service fallback sent one itself: take it back on stop. */
    sentElsewhere(connectId: string) {
      sentTo = connectId;
    },
    /** Another chat opened on the same screen: that friend gets it now. */
    moveTo(nextTarget: ShareTarget) {
      target = nextTarget;
      send();
    },
    /** The server may have ended the sharing while we were offline. */
    reconnected() {
      sentKey = null;
      send();
    },
    /** The camera is off. */
    stop() {
      clearTimer();
      takeBack();
      latest = null;
      sentAt = 0;
    },
  };
}
