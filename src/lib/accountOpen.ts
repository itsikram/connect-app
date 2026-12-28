// Something tapped belongs to another account signed in on this phone: a call
// to answer, a chat, any notification. AccountSwitcher.tsx switches to that
// account; what was tapped is kept on the phone meanwhile and opened after it.
import { DeviceEventEmitter } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { reloadAppAsync } from 'expo';
import { getAccounts } from './accountVault';
import type { PendingIncomingCall } from './pendingIncomingCall';

const PENDING_KEY = 'connect.pendingAccountOpen';
const NOTICE_KEY = 'connect.accountSwitched';
const RESTART_KEY = 'connect.restarted';
const PENDING_MAX_AGE_MS = 10 * 60 * 1000;
const NOTICE_MAX_AGE_MS = 30 * 1000;

export const OPEN_FOR_ACCOUNT_EVENT = 'accounts:open';
export const OPEN_SWITCHER_EVENT = 'accounts:switcher';

export type AccountOpenRequest = {
  accountId: string;
  /** The notification's data, for a chat or any other tap. */
  data?: Record<string, any>;
  /** An incoming call to show (or, with autoAccept, to answer). */
  call?: PendingIncomingCall;
};

export const openAccountSwitcher = () => {
  DeviceEventEmitter.emit(OPEN_SWITCHER_EVENT);
};

const read = async (key: string, maxAgeMs: number, remove = true): Promise<any> => {
  try {
    const raw = await AsyncStorage.getItem(key);
    if (!raw) return null;
    if (remove) await AsyncStorage.removeItem(key);
    const saved = JSON.parse(raw);
    return Date.now() - Number(saved?.at) < maxAgeMs ? saved : null;
  } catch {
    return null;
  }
};
const write = (key: string, value: object) =>
  AsyncStorage.setItem(key, JSON.stringify({ ...value, at: Date.now() })).catch(() => {});

export const savePendingOpen = (accountId: string, data: Record<string, any>) =>
  write(PENDING_KEY, { accountId, data });

export const peekPendingOpen = (): Promise<{ accountId: string } | null> =>
  read(PENDING_KEY, PENDING_MAX_AGE_MS, false);

export const dropPendingOpen = () => AsyncStorage.removeItem(PENDING_KEY).catch(() => {});

/**
 * Asks for another account to be opened. Saved first: when no screen is there
 * to switch yet, the next start finds it (accountStart.ts).
 */
export const requestAccountOpen = async (request: AccountOpenRequest) => {
  const { accountId, call, data } = request;
  if (call) {
    const { persistPendingIncomingCall } = require('./pendingIncomingCall');
    await persistPendingIncomingCall({ ...call, accountId });
  } else if (data) {
    await savePendingOpen(accountId, data);
  }
  DeviceEventEmitter.emit(OPEN_FOR_ACCOUNT_EVENT, request);
};

/** What was tapped before the switch, once that account is the one in use. */
export const takePendingOpen = async (): Promise<Record<string, any> | null> => {
  const saved = await read(PENDING_KEY, PENDING_MAX_AGE_MS);
  return saved && saved.accountId === getAccounts().active?.profileId ? saved.data : null;
};

export type SwitchNotice = {
  name: string;
  /** Switched from inside the open app, so App lock was already passed. */
  unlocked: boolean;
};
export const saveSwitchNotice = (notice: SwitchNotice) => write(NOTICE_KEY, notice);
export const takeSwitchNotice = (): Promise<SwitchNotice | null> =>
  read(NOTICE_KEY, NOTICE_MAX_AGE_MS);

/** Did the app's code just start again by itself (and not because someone opened the app)? */
export const takeRestartMark = async (): Promise<boolean> =>
  Boolean(await read(RESTART_KEY, NOTICE_MAX_AGE_MS));

/**
 * Starts the app's code again. Resolves to false where that isn't possible;
 * on success nothing after it matters, so it does not resolve at all.
 */
export const restartApp = async (): Promise<boolean> => {
  try {
    if (typeof reloadAppAsync !== 'function') return false;
    await write(RESTART_KEY, {});
    await reloadAppAsync('Switched accounts');
    return await new Promise<boolean>(resolve => {
      // Still here: the reload was refused. Go on without it.
      setTimeout(() => resolve(false), 5000);
    });
  } catch (error) {
    console.warn('Could not restart after switching accounts:', (error as Error)?.message);
    return false;
  }
};
