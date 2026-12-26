/** What a call screen says for a moment after the call closed, by its reason. */
export function endedLabelFor(reason?: string): string {
  switch (reason) {
    case 'busy':
      return 'On another call';
    case 'declined':
    case 'rejected':
      return 'Declined';
    case 'timeout':
    case 'no_answer':
      return 'No answer';
    case 'failed':
      return 'Call failed';
    case 'not_connected':
      return "Couldn't connect";
    case 'answered_elsewhere':
      return 'Answered on another device';
    default:
      return 'Call ended';
  }
}
