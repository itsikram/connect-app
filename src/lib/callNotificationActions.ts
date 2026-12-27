import * as Notifications from 'expo-notifications';
import {
  parseIncomingCallNotificationData,
  stopIncomingCallAlert,
  stopRingingForHandledCall,
} from './incomingCallAlerts';
import { emitIncomingCallFromPush, emitRejectCallFromPush } from './callEvents';
import { notifyCallerRinging } from './callStatus';
import { persistPendingIncomingCall } from './pendingIncomingCall';
import { wasCallHandled } from './callSession';
import api from './api';
import { isExpoGo } from './expoGo';
import { isAcceptAction, isDeclineAction } from './callActionIds';
import { isForOtherAccount, loadAccounts } from './accountVault';
import { declineCallFor } from './accountSessions';
import { thisPhonesPushToken } from './pushTokenStorage';
import { requestAccountOpen } from './accountOpen';

export { isAcceptAction, isDeclineAction };

export async function rejectIncomingCallViaApi(payload: {
  from?: string;
  callerId?: string;
  channelName?: string;
  isAudio?: boolean | string;
}): Promise<void> {
  const callerId = String(payload.from || payload.callerId || '');
  const channelName = String(payload.channelName || '');
  if (!callerId || !channelName) return;
  try {
    await api.post('/notification/call/reject-push', {
      callerId,
      channelName,
      isAudio: payload.isAudio === true || payload.isAudio === 'true' ? 'true' : 'false',
      pushToken: await thisPhonesPushToken(),
    });
  } catch (_) {}
}

export async function handleIncomingCallNotificationAction(
  data: any,
  actionId?: string | null,
): Promise<void> {
  const parsed = parseIncomingCallNotificationData(data) || {
    from: String(data?.callerId || data?.from || ''),
    channelName: String(data?.channelName || ''),
    callerName: data?.callerName,
    callerProfilePic: data?.callerProfilePic,
    isAudio: data?.isAudio === true || data?.isAudio === 'true',
    autoAccept: false,
    ringtoneId: data?.ringtoneId,
  };
  if (!parsed.from || !parsed.channelName) return;

  // For another account signed in on this phone: never this account's call
  // screen or session. Answering it opens that account first.
  await loadAccounts();
  if (isForOtherAccount(data)) {
    if (isDeclineAction(actionId)) {
      await stopIncomingCallAlert(parsed.channelName);
      await declineCallFor(data);
    } else if (actionId) {
      const autoAccept = isAcceptAction(actionId);
      await requestAccountOpen({
        accountId: String(data.accountId),
        call: { ...parsed, autoAccept, action: autoAccept ? 'accept_call' : 'open' },
      });
    }
    return;
  }

  // Answered, declined or over here already: a late push or an old
  // notification. Stop the ring it started and leave the call alone; a
  // Decline on it must not end the call in progress, an Accept must not ring
  // a call that is over.
  if (wasCallHandled(parsed.channelName)) {
    await stopRingingForHandledCall(parsed.channelName);
    return;
  }

  if (isDeclineAction(actionId)) {
    await persistPendingIncomingCall({ ...parsed, declined: true, action: 'decline_call' });
    await stopIncomingCallAlert(parsed.channelName);
    await rejectIncomingCallViaApi(parsed);
    emitRejectCallFromPush(parsed);
    if (!isExpoGo()) {
    try {
      const notifeeModule = require('@notifee/react-native');
      await notifeeModule.default?.stopForegroundService?.();
    } catch (_) {}
    }
    return;
  }

  const autoAccept = isAcceptAction(actionId);
  await persistPendingIncomingCall({
    ...parsed,
    autoAccept,
    action: autoAccept ? 'accept_call' : 'open',
  });
  notifyCallerRinging(parsed.from);
  emitIncomingCallFromPush({
    ...parsed,
    autoAccept,
  });
}

export function notifeeActionId(detail: any): string | undefined {
  return detail?.pressAction?.id || detail?.pressAction?.identifier;
}

export function expoActionId(response: Notifications.NotificationResponse): string {
  return response.actionIdentifier || '';
}
