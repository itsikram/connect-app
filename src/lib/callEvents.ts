import { DeviceEventEmitter } from 'react-native';

export const CALL_EVENTS = {
  START_AUDIO: 'startAudioCall',
  START_VIDEO: 'startVideoCall',
  INCOMING_FROM_PUSH: 'incomingCallFromPush',
  REJECT_FROM_PUSH: 'rejectCallFromPush',
  LOCAL_ENDED: 'localCallEnded',
  /** Hang up the call in progress (the iPhone's call screen ended it). */
  HANG_UP: 'hangUpCall',
  /** Mute or unmute the call in progress (the iPhone's call screen). */
  SET_MUTED: 'setCallMuted',
} as const;

const PENDING_TTL_MS = 90 * 1000;

export type StartCallDetail = {
  to: string;
  channelName: string;
  calleeName?: string;
  calleeProfilePic?: string;
  /** @deprecated Use calleeName/calleeProfilePic for outgoing calls. */
  callerName?: string;
  /** @deprecated Use calleeName/calleeProfilePic for outgoing calls. */
  callerProfilePic?: string;
};

export type IncomingCallPushDetail = {
  from: string;
  channelName: string;
  callerName?: string;
  callerProfilePic?: string;
  isAudio?: boolean;
  isVideo?: boolean;
  autoAccept?: boolean;
  ringtoneId?: string;
  /** Whose call it is, when several accounts are signed in on this phone. */
  accountId?: string;
};

let lastIncoming: { detail: IncomingCallPushDetail; ts: number } | null = null;
let lastReject: { detail: IncomingCallPushDetail; ts: number } | null = null;

export function emitStartAudioCall(detail: StartCallDetail): void {
  DeviceEventEmitter.emit(CALL_EVENTS.START_AUDIO, detail);
}

export function emitStartVideoCall(detail: StartCallDetail): void {
  DeviceEventEmitter.emit(CALL_EVENTS.START_VIDEO, detail);
}

export function emitIncomingCallFromPush(detail: IncomingCallPushDetail): void {
  lastIncoming = { detail, ts: Date.now() };
  DeviceEventEmitter.emit(CALL_EVENTS.INCOMING_FROM_PUSH, detail);
}

export function emitRejectCallFromPush(detail: IncomingCallPushDetail): void {
  lastReject = { detail, ts: Date.now() };
  DeviceEventEmitter.emit(CALL_EVENTS.REJECT_FROM_PUSH, detail);
}

export function takeLastIncomingCallFromPush(): IncomingCallPushDetail | null {
  if (!lastIncoming || Date.now() - lastIncoming.ts > PENDING_TTL_MS) return null;
  return lastIncoming.detail;
}

export function takeLastRejectCallFromPush(): IncomingCallPushDetail | null {
  if (!lastReject || Date.now() - lastReject.ts > PENDING_TTL_MS) return null;
  return lastReject.detail;
}

export function emitLocalCallEnded(channelName?: string): void {
  DeviceEventEmitter.emit(CALL_EVENTS.LOCAL_ENDED, { channelName });
}

export function emitHangUpCall(channelName: string): void {
  DeviceEventEmitter.emit(CALL_EVENTS.HANG_UP, { channelName });
}

export function emitSetCallMuted(channelName: string, muted: boolean): void {
  DeviceEventEmitter.emit(CALL_EVENTS.SET_MUTED, { channelName, muted });
}
