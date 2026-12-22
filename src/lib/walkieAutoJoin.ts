// What to do with a walkie-talkie invite. The one place that decides on the
// JavaScript side, so the rules against other features live together (the
// website has the same file; Android's background side is WalkiePolicy.kt):
//   a call always wins                       -> "decline" (the friend sees "can't talk right now")
//   already talking with this person         -> "ignore"
//   the person joined with them before and
//   nothing else needs the speaker or mic    -> "join" (by itself, minimized, listening only)
//   everything else                          -> "ask" (the Join / Not now question)
// Joining by itself never opens the microphone: talking needs a press.
export type InviteAction = 'ignore' | 'decline' | 'ask' | 'join';

export const inviteAction = ({
  from,
  autoJoin,
  sessionPeerId,
  callBusy,
  micBusy,
  canPlaySound,
  locked,
}: {
  from: string;
  autoJoin?: boolean;
  sessionPeerId?: string | null;
  callBusy: boolean;
  micBusy: boolean;
  /** false on silent / Do Not Disturb, or while a message is being read out */
  canPlaySound: boolean;
  locked: boolean;
}): InviteAction => {
  if (sessionPeerId && String(sessionPeerId) === String(from)) return 'ignore';
  if (callBusy) return 'decline';
  if (autoJoin !== true) return 'ask';
  // In a walkie-talkie with someone else: never swap it by itself.
  if (sessionPeerId) return 'ask';
  // Recording a voice message or typing by voice: the friend's voice would
  // end up in it.
  if (micBusy) return 'ask';
  // The phone is on silent, or the app is behind its lock.
  if (!canPlaySound || locked) return 'ask';
  return 'join';
};
