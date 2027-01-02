import { DeviceEventEmitter } from 'react-native';

/** Calls `listener(busy)` when a call starts or ends (see lib/callSession). */
export const onCallBusyChange = (listener: (busy: boolean) => void) => {
  const subscription = DeviceEventEmitter.addListener('communication-session-active', (busy: boolean) => listener(Boolean(busy)));
  return () => subscription.remove();
};
