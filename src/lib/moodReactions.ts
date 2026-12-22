/**
 * Reacts to a friend's new message with the mood on this person's face.
 *
 * While a chat is open with face mode on, the detector reports each change of
 * the face (components/ExpressionDetector.tsx). When a message arrives and the
 * face then changes to a feeling, that message gets the feeling's emoji as a
 * reaction: the smile a message causes shows on the message.
 *
 * - Only a change after the message counts. A face that was already smiling
 *   when it arrived says nothing about it.
 * - A relaxed face, or speaking without a mood, is no reaction.
 * - The newest message is the one being read: a later one takes over.
 * - A message is reacted to within the reading time only. If the mood changes
 *   again in that time (a smile turns into a laugh), the reaction follows.
 */
export const REACTION_WINDOW_MS = 10000;

type Options = {
  /** Put this emoji on the message as my reaction. */
  react: (messageId: string, emoji: string) => void;
  windowMs?: number;
  now?: () => number;
};

export function createMoodReactor({ react, windowMs = REACTION_WINDOW_MS, now = Date.now }: Options) {
  // The feeling on the face right now: its emoji, '' for none, null while the
  // detector has not said anything yet.
  let face: string | null = null;
  let waiting: { id: string; until: number } | null = null;

  return {
    /** A new message from the friend is on screen. */
    messageArrived(messageId: string) {
      if (!messageId) return;
      waiting = { id: String(messageId), until: now() + windowMs };
    },
    /** The detector reports the face: the feeling's emoji, '' for none. */
    mood(emoji: string) {
      const next = emoji || '';
      const first = face === null;
      if (next === face) return;
      face = next;
      // The first report after the camera starts is how the face already was.
      if (first || !next || !waiting) return;
      if (now() > waiting.until) {
        waiting = null;
        return;
      }
      react(waiting.id, next);
    },
    /** The camera is off, or another chat opened. */
    stop() {
      face = null;
      waiting = null;
    },
  };
}
