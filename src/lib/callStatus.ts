import { AppState } from 'react-native';
import api from './api';
import { idOf } from '../utils/optimisticMessage';

export function sameProfileId(a?: any, b?: any): boolean {
  const left = idOf(a);
  const right = idOf(b);
  return Boolean(left) && left === right;
}

export function isAppFocused(): boolean {
  return AppState.currentState === 'active';
}

export type CallState = 'ringing' | 'accepted' | 'finished' | 'unknown';

/**
 * Where a call stands, asked from the server. "unknown": the server does not
 * know this call or could not be reached, so nothing may be concluded.
 */
export async function fetchCallState({ channelName, callerId }: { channelName: string; callerId?: string }): Promise<CallState> {
  try {
    const { data } = await api.post('/notification/call/state', {
      channelName: String(channelName),
      callerId: idOf(callerId),
    });
    return data?.state || 'unknown';
  } catch (_) {
    return 'unknown';
  }
}

/** Tell the caller's overlay the callee's device is ringing (works even if their socket emit is delayed). */
export async function notifyCallerRinging(callerId?: string): Promise<void> {
  const to = idOf(callerId);
  if (!to) return;
  try {
    await api.post('/notification/call/notify-ringing', { callerId: to });
  } catch (_) {}
}
