// The iPhone's own incoming call screen (CallKit) for calls that arrive while
// Connect is in the background. Answer and Decline on it take the same path as
// the Accept and Decline buttons of the call notification
// (handleIncomingCallNotificationAction), so the call overlays (AudioCall,
// VideoCall) answer or decline exactly as they do for a notification tap.
// Hanging up or muting on the iPhone's call screen does the same in the app,
// and a call that ends in the app closes the iPhone's call screen.
//
// In a build signed with a paid Apple Developer account a call can also reach
// that screen as an Apple call push, without JavaScript: the app may have been
// closed (iosVoipPush.ts). startIosCallPushes takes those calls over: one that
// still rings is treated as a call that arrived here, one the user already
// answered or declined is answered or declined.
import { DeviceEventEmitter, Platform } from 'react-native';
import { CALL_EVENTS, emitHangUpCall, emitIncomingCallFromPush, emitSetCallMuted } from './callEvents';
import {
  callKitAvailable,
  endCallKitCall,
  onCallKitAnswer,
  onCallKitEnd,
  onCallKitMute,
  onPushedCall,
  onPushedCallTimeout,
  showCallKitIncomingCall,
  takePushedCalls,
  voipPushEnabled,
  type PushedCall,
} from './iosBackground';

export type IosRingingCall = {
  callerId: string;
  callerName?: string;
  callerProfilePic?: string;
  channelName: string;
  isAudio: boolean;
  ringtoneId?: string;
  /** Whose call it is, when several accounts are signed in on this phone. */
  accountId?: string;
};

const ringing = new Map<string, IosRingingCall>();
const answered = new Set<string>();
// Calls whose Answer or Decline was passed on to the app: never twice (a call
// from a push reports it as an event and again when its state is read).
const passedOn = new Set<string>();
let listening = false;
let pushesStarted = false;

function notificationData(call: IosRingingCall) {
  return {
    type: 'incoming_call',
    callerId: call.callerId,
    callerName: call.callerName || '',
    callerProfilePic: call.callerProfilePic || '',
    channelName: call.channelName,
    isAudio: call.isAudio ? 'true' : 'false',
    ringtoneId: call.ringtoneId,
    ...(call.accountId ? { accountId: call.accountId } : {}),
  };
}

async function act(call: IosRingingCall, actionId: 'accept_call' | 'reject_call') {
  // Loaded late: callNotificationActions imports incomingCallAlerts, which imports this file.
  const { handleIncomingCallNotificationAction } = require('./callNotificationActions') as typeof import('./callNotificationActions');
  await handleIncomingCallNotificationAction(notificationData(call), actionId);
}

function passOn(call: IosRingingCall, actionId: 'accept_call' | 'reject_call') {
  if (passedOn.has(call.channelName)) return;
  passedOn.add(call.channelName);
  act(call, actionId).catch((error) => console.warn(`[iosCallScreen] ${actionId} failed`, error));
}

function listen() {
  if (listening) return;
  listening = true;

  onCallKitAnswer((channelName) => {
    const call = ringing.get(channelName);
    ringing.delete(channelName);
    answered.add(channelName);
    if (call) passOn(call, 'accept_call');
  });

  onCallKitEnd((channelName, wasAnswered) => {
    const call = ringing.get(channelName);
    ringing.delete(channelName);
    answered.delete(channelName);
    if (wasAnswered) {
      emitHangUpCall(channelName);
    } else if (call) {
      passOn(call, 'reject_call');
    }
  });

  onCallKitMute((channelName, muted) => emitSetCallMuted(channelName, muted));

  DeviceEventEmitter.addListener(CALL_EVENTS.LOCAL_ENDED, (detail?: { channelName?: string }) => {
    const channel = detail?.channelName;
    const over = channel ? [channel] : Array.from(answered);
    over.forEach((id) => {
      answered.delete(id);
      ringing.delete(id);
      endCallKitCall(id, 'remote').catch(() => {});
    });
  });
}

/** Rings on the iPhone's call screen. False: not available or refused (then ring the old way). */
export async function showIosCallScreen(call: IosRingingCall): Promise<boolean> {
  if (Platform.OS !== 'ios' || !call.channelName || !callKitAvailable()) return false;
  listen();
  if (ringing.has(call.channelName) || answered.has(call.channelName)) return true;
  ringing.set(call.channelName, call);
  const shown = await showCallKitIncomingCall(call.channelName, call.callerName || 'Someone', !call.isAudio);
  if (!shown) ringing.delete(call.channelName);
  return shown;
}

export function isIosCallScreenRinging(channelName?: string | null): boolean {
  return channelName ? ringing.has(channelName) : ringing.size > 0;
}

/** The call stopped ringing here (answered in the app, declined, cancelled, missed). */
export async function closeIosCallScreenRinging(channelName?: string | null): Promise<void> {
  const ids = channelName ? [channelName] : Array.from(ringing.keys());
  await Promise.all(
    ids
      .filter((id) => ringing.has(id))
      .map((id) => {
        ringing.delete(id);
        return endCallKitCall(id, 'remote');
      }),
  );
}

// ------------------------------------------------ calls from an Apple call push

function fromPush(pushed: PushedCall): IosRingingCall | null {
  const channelName = String(pushed?.channelName || pushed?.id || '');
  const callerId = String(pushed?.callerId || '');
  if (!channelName || !callerId) return null;
  return {
    callerId,
    callerName: pushed.callerName || 'Someone',
    callerProfilePic: pushed.callerProfilePic || '',
    channelName,
    isAudio: String(pushed.isAudio) === 'true',
    ringtoneId: pushed.ringtoneId,
    ...(pushed.accountId ? { accountId: String(pushed.accountId) } : {}),
  };
}

/**
 * Asks the server about a call that rings here because of a push. The caller
 * may have hung up, or the call may have been answered on another device,
 * before this phone was connected: nothing would tell it. An older server has
 * no answer (then the call rings until it times out).
 */
async function callIsOver(call: IosRingingCall): Promise<boolean> {
  try {
    const api = (require('./api') as typeof import('./api')).default;
    const response = await api.post('/notification/call/state', {
      channelName: call.channelName,
      callerId: call.callerId,
    });
    const state = response?.data?.state;
    return state === 'finished' || state === 'accepted';
  } catch {
    return false;
  }
}

async function ringPushedCall(call: IosRingingCall): Promise<void> {
  // Loaded late: these files import this one.
  const { isForOtherAccount, loadAccounts } = require('./accountVault') as typeof import('./accountVault');
  await loadAccounts();
  // For another account signed in on this phone: the iPhone's call screen is
  // all there is to it. Answer and Decline there go through that account.
  if (isForOtherAccount(notificationData(call))) return;

  const alerts = require('./incomingCallAlerts') as typeof import('./incomingCallAlerts');
  const { notifyCallerRinging } = require('./callStatus') as typeof import('./callStatus');
  // The same as for a call that arrives as an ordinary push: the app's ringing
  // state and call screen. In the background the iPhone's call screen goes on
  // ringing (showIosCallScreen sees it); in the app, the app's own takes over.
  await alerts.startIncomingCallAlert({
    callerId: call.callerId,
    callerName: call.callerName,
    callerProfilePic: call.callerProfilePic,
    channelName: call.channelName,
    isAudio: call.isAudio,
    ringtoneId: call.ringtoneId,
  });
  emitIncomingCallFromPush({
    from: call.callerId,
    channelName: call.channelName,
    callerName: call.callerName,
    callerProfilePic: call.callerProfilePic,
    isAudio: call.isAudio,
    ringtoneId: call.ringtoneId,
  });
  notifyCallerRinging(call.callerId).catch(() => {});

  if (!answered.has(call.channelName) && (await callIsOver(call)) && !answered.has(call.channelName)) {
    ringing.delete(call.channelName);
    await endCallKitCall(call.channelName, 'remote');
    await alerts.stopRingingForHandledCall(call.channelName);
  }
}

async function adoptPushedCall(pushed: PushedCall): Promise<void> {
  const call = fromPush(pushed);
  if (!call) {
    // Nothing the app can act on; do not leave the iPhone ringing.
    if (pushed?.id && pushed.state === 'ringing') await endCallKitCall(String(pushed.id), 'failed');
    return;
  }
  const id = call.channelName;
  listen();

  if (pushed.state === 'answered') {
    ringing.delete(id);
    answered.add(id);
    passOn(call, 'accept_call');
    return;
  }
  if (pushed.state === 'declined') {
    ringing.delete(id);
    passOn(call, 'reject_call');
    return;
  }
  if (ringing.has(id) || answered.has(id) || passedOn.has(id)) return;

  const { wasCallHandled } = require('./callSession') as typeof import('./callSession');
  if (wasCallHandled(id)) {
    // Answered, declined or over in the app already: a late push.
    await endCallKitCall(id, 'remote');
    return;
  }
  ringing.set(id, call);
  await ringPushedCall(call);
}

/**
 * Call once when the app's code starts (App.tsx). Takes over the calls that
 * arrived as an Apple call push, also those from before JavaScript was running.
 * Does nothing in builds without Apple call pushes.
 */
export function startIosCallPushes(): void {
  if (pushesStarted || Platform.OS !== 'ios' || !voipPushEnabled()) return;
  pushesStarted = true;
  listen();
  const adopt = (pushed: PushedCall) =>
    adoptPushedCall(pushed).catch((error) => console.warn('[iosCallScreen] call from push failed', error));

  onPushedCall(adopt);
  onPushedCallTimeout((channelName) => {
    if (!ringing.has(channelName)) return;
    ringing.delete(channelName);
    const alerts = require('./incomingCallAlerts') as typeof import('./incomingCallAlerts');
    alerts.stopRingingForHandledCall(channelName).catch(() => {});
  });
  takePushedCalls()
    .then((calls) => calls.forEach(adopt))
    .catch(() => {});
}
