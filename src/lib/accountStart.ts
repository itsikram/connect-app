// What the app was opened for, when that belongs to another account signed in
// on this phone. AuthContext asks before it shows any screen, so a call or
// notification for another account opens that account straight away.
import { NativeModules, Platform } from 'react-native';
import { parseIncomingCallNotificationData } from './incomingCallAlerts';
import { consumePendingIncomingCall, persistPendingIncomingCall } from './pendingIncomingCall';
import { isAcceptAction, isDeclineAction } from './callActionIds';
import { isAndroidExpoGo } from './expoGo';
import { isForOtherAccount } from './accountVault';
import { declineCallFor } from './accountSessions';
import { peekPendingOpen, savePendingOpen } from './accountOpen';
import { REPLY_ACTION } from './messageReply';

const STALE_CALL_MS = 90 * 1000;

const receivedAt = (notification: any): number => {
  const date = Number(notification?.date) || Date.parse(notification?.date) || 0;
  return date < 1e12 ? date * 1000 : date;
};

// The notification that was tapped to open the app, if Expo drew it.
const fromTappedNotification = async (): Promise<string | null> => {
  if (Platform.OS === 'web' || isAndroidExpoGo()) return null;
  const Notifications = require('expo-notifications');
  const response = await Notifications.getLastNotificationResponseAsync();
  const data = response?.notification?.request?.content?.data;
  if (!isForOtherAccount(data)) return null;
  // A reply typed on the notification: useNotifications sends it as that
  // account; the account in use stays as it is.
  if (response.actionIdentifier === REPLY_ACTION) return null;
  // Dealt with here; useNotifications.ts must not open it a second time.
  await Notifications.clearLastNotificationResponseAsync().catch(() => {});
  const accountId = String(data.accountId);
  if (data.type !== 'incoming_call') {
    await savePendingOpen(accountId, data);
    return accountId;
  }
  const call = parseIncomingCallNotificationData(data);
  const age = Date.now() - receivedAt(response.notification);
  if (!call?.from || !call.channelName || age > STALE_CALL_MS) return null;
  if (isDeclineAction(response.actionIdentifier)) {
    await declineCallFor(data);
    return null;
  }
  const autoAccept = isAcceptAction(response.actionIdentifier);
  await persistPendingIncomingCall({
    ...call,
    autoAccept,
    action: autoAccept ? 'accept_call' : 'open',
  });
  return accountId;
};

/** The profile id of the account to open, or null to stay with the last one. */
export const findAccountToOpen = async (): Promise<string | null> => {
  // A call comes first, also before a notification tapped for something else.
  const call = await consumePendingIncomingCall();
  if (call && !(call.declined && isForOtherAccount(call))) {
    // Put back for the call screens, which read it once they are open.
    await persistPendingIncomingCall(call);
    return isForOtherAccount(call) ? String(call.accountId) : null;
  }

  const native = await NativeModules.CallNotificationModule?.consumePendingAccountOpen?.();
  if (native) {
    const data = JSON.parse(native);
    if (isForOtherAccount(data)) await savePendingOpen(String(data.accountId), data);
  }
  const tapped = await fromTappedNotification();
  if (tapped) return tapped;
  const waiting = await peekPendingOpen();
  return waiting && isForOtherAccount(waiting) ? waiting.accountId : null;
};
