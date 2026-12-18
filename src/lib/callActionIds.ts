/** The buttons of an incoming-call notification, however the system names them. */
export function isDeclineAction(actionId?: string | null): boolean {
  const id = String(actionId || '');
  return (
    id === 'reject_call' ||
    id === 'decline_call' ||
    id.endsWith('reject_call') ||
    id.endsWith('decline_call')
  );
}

export function isAcceptAction(actionId?: string | null): boolean {
  const id = String(actionId || '');
  return id === 'accept_call' || id.endsWith('accept_call');
}
