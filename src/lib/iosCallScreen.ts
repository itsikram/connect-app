// The iPhone's own incoming call screen (CallKit) for calls that arrive while
// Connect is in the background. Answer and Decline on it take the same path as
// the Accept and Decline buttons of the call notification
// (handleIncomingCallNotificationAction), so the call overlays (AudioCall,
// VideoCall) answer or decline exactly as they do for a notification tap.
// Hanging up or muting on the iPhone's call screen does the same in the app,
// and a call that ends in the app closes the iPhone's call screen.
import { DeviceEventEmitter, Platform } from 'react-native';
import { CALL_EVENTS, emitHangUpCall, emitSetCallMuted } from './callEvents';
import {
  callKitAvailable,
  endCallKitCall,
  onCallKitAnswer,
  onCallKitEnd,
  onCallKitMute,
  showCallKitIncomingCall,
} from './iosBackground';

export type IosRingingCall = {
  callerId: string;
  callerName?: string;
  callerProfilePic?: string;
  channelName: string;
  isAudio: boolean;
  ringtoneId?: string;
};

const ringing = new Map<string, IosRingingCall>();
const answered = new Set<string>();
let listening = false;

function notificationData(call: IosRingingCall) {
  return {
    type: 'incoming_call',
    callerId: call.callerId,
    callerName: call.callerName || '',
    callerProfilePic: call.callerProfilePic || '',
    channelName: call.channelName,
    isAudio: call.isAudio ? 'true' : 'false',
    ringtoneId: call.ringtoneId,
  };
}

async function act(call: IosRingingCall, actionId: 'accept_call' | 'reject_call') {
  // Loaded late: callNotificationActions imports incomingCallAlerts, which imports this file.
  const { handleIncomingCallNotificationAction } = require('./callNotificationActions') as typeof import('./callNotificationActions');
  await handleIncomingCallNotificationAction(notificationData(call), actionId);
}

function listen() {
  if (listening) return;
  listening = true;

  onCallKitAnswer((channelName) => {
    const call = ringing.get(channelName);
    ringing.delete(channelName);
    answered.add(channelName);
    if (call) act(call, 'accept_call').catch((error) => console.warn('[iosCallScreen] answer failed', error));
  });

  onCallKitEnd((channelName, wasAnswered) => {
    const call = ringing.get(channelName);
    ringing.delete(channelName);
    answered.delete(channelName);
    if (wasAnswered) {
      emitHangUpCall(channelName);
    } else if (call) {
      act(call, 'reject_call').catch((error) => console.warn('[iosCallScreen] decline failed', error));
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
