// The way from the call and walkie-talkie screens to the local network
// (lib/lan/service.ts, which plugs itself in here), so those screens do not
// load all of that by themselves.
import { useCallback, useSyncExternalStore } from 'react';

export interface CallSignal {
  from: string;
  channelName: string;
  data: unknown;
  /** The other phone's address on this network. */
  ip?: string;
}
export interface LanLine {
  /** This person can only be reached phone to phone, and can be. */
  viaLan: (profileId: string) => boolean;
  subscribe: (fn: () => void) => () => void;
  isLocalCall: (channelName: string) => boolean;
  sendSignal: (channelName: string, data: unknown) => void;
  onSignal: (fn: (signal: CallSignal) => void) => () => void;
}

let line: LanLine | null = null;
const listeners = new Set<() => void>();
let unplug: (() => void) | undefined;
const tell = () => [...listeners].forEach((fn) => fn());
const plug = () => {
  unplug?.();
  unplug = listeners.size ? line?.subscribe(tell) : undefined;
};
export const setLanLine = (next: LanLine | null) => {
  line = next;
  plug();
  tell();
};

/** This call is between two phones on the same network, without the server. */
export const isLocalCall = (channelName?: string | null) => Boolean(channelName && line?.isLocalCall(String(channelName)));
export const sendCallSignal = (channelName: string, data: unknown) => line?.sendSignal(channelName, data);
export const onCallSignal = (fn: (signal: CallSignal) => void) => line?.onSignal(fn) || (() => {});

export const viaLan = (profileId?: string | null) => Boolean(profileId && line?.viaLan(String(profileId)));
const subscribe = (fn: () => void) => {
  listeners.add(fn);
  if (listeners.size === 1) plug();
  return () => {
    listeners.delete(fn);
    if (!listeners.size) plug();
  };
};
export const useViaLan = (profileId?: string | null): boolean => {
  const now = useCallback(() => viaLan(profileId), [profileId]);
  return useSyncExternalStore(subscribe, now, now);
};
