import { DeviceEventEmitter, NativeModules, Platform } from 'react-native';

/**
 * Android only: the service that carries a walkie-talkie on while the app is
 * not on screen (android/.../walkie/WalkieService.kt). Only one of the two is
 * ever in a session: the app's page while the app is on screen, the service
 * otherwise. Everything here is a no-op on iOS and in Expo Go.
 */
const native = Platform.OS === 'android' ? NativeModules.ConnectWalkie : null;

export type NativeWalkieState = {
  accountId: string;
  peerId: string;
  peerName: string;
  peerPic: string;
  /** the app's page owns the session; the service only keeps the app alive */
  standby: boolean;
  auto: boolean;
  talking: '' | 'me' | 'them';
};

export type WalkieTarget = { accountId: string; peerId: string; peerName?: string; peerPic?: string };

const parse = <T,>(json: unknown): T | null => {
  if (typeof json !== 'string' || !json) return null;
  try {
    return JSON.parse(json) as T;
  } catch {
    return null;
  }
};

export const hasWalkieService = () => Boolean(native);

export const walkieStandby = (t: WalkieTarget) => {
  native?.standby?.(t.accountId, t.peerId, t.peerName || '', t.peerPic || '').catch?.(() => {});
};

export const walkieTakeOver = async (t: WalkieTarget, auto: boolean): Promise<boolean> => {
  if (!native?.takeOver) return false;
  try {
    return (await native.takeOver(t.accountId, t.peerId, t.peerName || '', t.peerPic || '', auto)) === true;
  } catch {
    return false;
  }
};

export const walkieHandBack = () => {
  try {
    native?.handBack?.();
  } catch {
    /* not running */
  }
};

export const getNativeWalkieState = async (): Promise<NativeWalkieState | null> => {
  if (!native?.getState) return null;
  try {
    return parse<NativeWalkieState>(await native.getState());
  } catch {
    return null;
  }
};

export const onNativeWalkieState = (listener: (state: NativeWalkieState | null) => void) => {
  if (!native) return () => {};
  const sub = DeviceEventEmitter.addListener('ConnectWalkieState', (json: unknown) =>
    listener(parse<NativeWalkieState>(json)),
  );
  return () => sub.remove();
};

/** Android: Leave was tapped on the notification while the app's page has the session. */
export const onNativeWalkieLeave = (listener: () => void) => {
  if (!native) return () => {};
  const sub = DeviceEventEmitter.addListener('ConnectWalkieLeave', () => listener());
  return () => sub.remove();
};

/** '' when a session may join by itself now, else why not: call | quiet | spoken. */
export const walkieAutoJoinBlock = async (): Promise<string> => {
  if (!native?.autoJoinBlock) return '';
  try {
    return String((await native.autoJoinBlock()) || '');
  } catch {
    return '';
  }
};

/** The app was opened from a walkie-talkie notification: who to open, once. */
export const consumeWalkieOpen = async (): Promise<WalkieTarget | null> => {
  if (!native?.consumePendingOpen) return null;
  try {
    return parse<WalkieTarget>(await native.consumePendingOpen());
  } catch {
    return null;
  }
};

export const onWalkieOpen = (listener: (target: WalkieTarget | null) => void) => {
  if (!native) return () => {};
  const sub = DeviceEventEmitter.addListener('ConnectWalkieOpen', (json: unknown) => {
    // Read and cleared natively too, so a later mount does not open it again.
    native.consumePendingOpen?.().catch?.(() => {});
    listener(parse<WalkieTarget>(json));
  });
  return () => sub.remove();
};

export const dismissWalkieInvite = (accountId: string, peerId: string) => {
  try {
    native?.dismissInvite?.(accountId, peerId);
  } catch {
    /* nothing shown */
  }
};

export const isBatteryUnrestricted = async (): Promise<boolean> => {
  if (!native?.isBatteryUnrestricted) return true;
  try {
    return (await native.isBatteryUnrestricted()) === true;
  } catch {
    return true;
  }
};

export const openBatterySettings = () => {
  native?.openBatterySettings?.().catch?.(() => {});
};
