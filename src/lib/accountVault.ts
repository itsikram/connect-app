// The accounts signed in on this phone.
//
// The account in use is, as always, the session under "user" and "authToken";
// every request, the socket and the screens read those. The vault keeps a copy
// of each account's session so it can be put there again without a password.
// Switching (contexts/AuthContext.js) is: copy the session in use back into
// the vault, put another account's in its place, and start the app's code
// again, because screens, caches and the socket all hold the previous one.
//
// Kept in AsyncStorage next to the session in use: private to the app and, on
// Android, left out of backups (allowBackup=false).
import { useSyncExternalStore } from 'react';
import { NativeModules, Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { setAssistantWidgetMusic, setAssistantWidgetSession } from './assistantWidget';

export const MAX_ACCOUNTS = 5;
const STORAGE_KEY = 'connect.accounts.v1';

export type StoredAccount = {
  userId: string;
  profileId: string;
  name: string;
  username: string;
  avatar: string;
  /** Unread messages and unseen notifications, as of the last check. */
  unread: number;
  /** Empty when the server ended the session: needs to sign in again. */
  token: string;
  /** What goes under "user" when this account is opened. */
  user: Record<string, any>;
  addedAt: number;
  usedAt: number;
  renewedAt?: number;
  pushToken?: string;
  /** iPhone builds with Apple push: the address for call pushes registered for this account. */
  voipToken?: string;
  pushAt?: number;
};
export type Account = StoredAccount & { expired: boolean };
export type AccountsState = {
  accounts: Account[];
  active: Account | null;
  others: Account[];
  unreadElsewhere: number;
  canAdd: boolean;
};

const idOf = (value: any): string => {
  if (!value) return '';
  if (typeof value === 'object') return String(value._id || value.id || '');
  return String(value);
};

const decode = (token?: string | null): Record<string, any> => {
  try {
    const part = String(token).split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
    return JSON.parse(globalThis.atob(part.padEnd(Math.ceil(part.length / 4) * 4, '='))) || {};
  } catch {
    return {};
  }
};

/** Who a session belongs to. The token is what the server goes by, so it wins. */
export const sessionIds = (user: any, token?: string | null) => ({
  userId: idOf(decode(token).user_id || user?.user_id || user?._id),
  profileId: idOf(user?.profile || user?.profileId),
});

/**
 * False when a profile that just loaded is not the stored session's: accounts
 * were switched while it was loading, so it must not be saved there.
 */
export const isProfileOfSession = (user: any, profile: any): boolean => {
  const { profileId } = sessionIds(user);
  return !profileId || !idOf(profile) || profileId === idOf(profile);
};

export const isTokenUsable = (token?: string | null, now = Date.now()): boolean => {
  const { exp } = decode(token);
  return Boolean(exp) && exp * 1000 > now;
};

const PROFILE_CARD_FIELDS = ['_id', 'fullName', 'username', 'profilePic', 'isVerified'];
/** The session without the parts that are loaded again anyway. */
const slimUser = (user: any): Record<string, any> => {
  const { accessToken: _token, ...rest } = user || {};
  if (rest.profile && typeof rest.profile === 'object') {
    const { profile } = rest;
    rest.profile = Object.fromEntries(
      PROFILE_CARD_FIELDS.filter(key => profile[key] !== undefined).map(key => [key, profile[key]]),
    );
  }
  return rest;
};

const cardOf = (user: any) => {
  const profile = user?.profile && typeof user.profile === 'object' ? user.profile : {};
  return {
    name:
      profile.fullName || [user?.firstName, user?.surname].filter(Boolean).join(' ') || '',
    username: profile.username || '',
    avatar: profile.profilePic || '',
  };
};

let entries: StoredAccount[] = [];
let activeId = '';
let state: AccountsState;
let loading: Promise<void> | null = null;
let writes: Promise<unknown> = Promise.resolve();
const listeners = new Set<() => void>();

const buildState = (): AccountsState => {
  const accounts = entries.map(entry => ({ ...entry, expired: !isTokenUsable(entry.token) }));
  const others = accounts.filter(account => account.userId !== activeId);
  return {
    accounts,
    active: accounts.find(account => account.userId === activeId) || null,
    others,
    unreadElsewhere: others.reduce((sum, a) => sum + (a.expired ? 0 : a.unread || 0), 0),
    canAdd: accounts.filter(account => !account.expired).length < MAX_ACCOUNTS,
  };
};
state = buildState();

// Android rings and reads messages aloud without this code running, so it
// needs to know whose call it is and which session to answer with
// (AccountStore.kt).
const tellNative = () => {
  if (Platform.OS !== 'android') return;
  const usable = state.accounts.filter(account => !account.expired && account.profileId);
  try {
    // Loaded here: nothing else in this file needs it.
    const { default: config } = require('./config');
    NativeModules.CallNotificationModule?.saveAccounts?.(
      JSON.stringify({
        active: state.active?.profileId || '',
        api: config.API_BASE_URL,
        accounts: Object.fromEntries(
          usable.map(({ profileId, name, token }) => [profileId, { name, token }]),
        ),
      }),
    );
  } catch {
    // An older native build: notifications then work as with one account.
  }
};

const changed = () => {
  state = buildState();
  listeners.forEach(listener => listener());
  tellNative();
};

/**
 * iPhone: the home screen widgets load by themselves, so they get the session
 * in use: its token, where the server is and whose it is; '' when nobody is
 * signed in. The token is never logged.
 */
export const tellWidgetsSession = async (): Promise<void> => {
  if (Platform.OS !== 'ios') return;
  try {
    const [user, token] = await Promise.all([
      AsyncStorage.getItem('user'),
      AsyncStorage.getItem('authToken'),
    ]);
    const userId = user && token ? sessionIds(JSON.parse(user), token).profileId : '';
    const { default: config } = require('./config');
    setAssistantWidgetSession(
      userId && token
        ? JSON.stringify({ token, api: String(config.API_BASE_URL).replace(/\/+$/, ''), userId })
        : '',
    );
  } catch {
    // The widgets keep the session they have.
  }
};

/** Has to finish before anything else here is used. Safe to call again. */
export const loadAccounts = (): Promise<void> => {
  if (!loading) {
    loading = (async () => {
      try {
        const parsed = JSON.parse((await AsyncStorage.getItem(STORAGE_KEY)) || 'null');
        const list = Array.isArray(parsed?.accounts) ? parsed.accounts : [];
        entries = list.filter((entry: any) => entry?.userId && entry?.user);
        // Also right when no screen is open, e.g. for a button on a notification.
        const user = await AsyncStorage.getItem('user');
        const token = await AsyncStorage.getItem('authToken');
        if (user && token) activeId = sessionIds(JSON.parse(user), token).userId;
      } catch (error) {
        console.warn('Could not read the stored accounts:', (error as Error)?.message);
      }
      changed();
    })();
  }
  return loading;
};

const commit = (next: StoredAccount[]): Promise<unknown> => {
  entries = next;
  changed();
  const text = JSON.stringify({ v: 1, accounts: entries });
  writes = writes
    .then(() => AsyncStorage.setItem(STORAGE_KEY, text))
    .catch(error => console.warn('Could not store the accounts:', error?.message));
  return writes;
};

const patchEntry = (userId: string, patch: Partial<StoredAccount>) =>
  commit(entries.map(entry => (entry.userId === userId ? { ...entry, ...patch } : entry)));

export const getAccounts = (): AccountsState => state;

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};
/** The accounts on this phone, for screens. */
export const useAccounts = (): AccountsState =>
  useSyncExternalStore(subscribe, getAccounts, getAccounts);

export const setActiveAccount = (userId: string) => {
  if (activeId === String(userId || '')) return;
  activeId = String(userId || '');
  changed();
};

export const findAccount = (userId: string) =>
  state.accounts.find(account => account.userId === String(userId || '')) || null;

export const findAccountByProfile = (profileId: string) =>
  state.accounts.find(a => a.profileId && a.profileId === String(profileId || '')) || null;

/** The other accounts that can be used right now, most recently used first. */
export const otherUsableAccounts = () =>
  state.others.filter(a => !a.expired).sort((a, b) => b.usedAt - a.usedAt);

/**
 * A notification says whose it is (`accountId`). True only for an account that
 * is signed in here and not in use; anything else is handled as always.
 */
export const isForOtherAccount = (data: any): boolean => {
  const accountId = idOf(data?.accountId);
  return Boolean(accountId) && state.others.some(a => !a.expired && a.profileId === accountId);
};

/** False when the account is new here and every place is taken. */
export const hasRoomFor = (userId: string) =>
  state.canAdd || state.accounts.some(a => a.userId === String(userId || ''));

/** Adds an account, or refreshes the stored copy of one. */
export const rememberAccount = async (
  user: any,
  token?: string | null,
  now = Date.now(),
): Promise<boolean> => {
  await loadAccounts();
  const { userId, profileId } = sessionIds(user, token);
  if (!userId || !token) return false;
  const card = cardOf(user);
  const existing = entries.find(entry => entry.userId === userId);
  if (existing) {
    await patchEntry(userId, {
      user: slimUser(user),
      token,
      profileId: profileId || existing.profileId,
      name: card.name || existing.name,
      username: card.username || existing.username,
      avatar: card.avatar || existing.avatar,
      usedAt: now,
    });
    return true;
  }
  if (!hasRoomFor(userId)) return false;
  let kept = entries;
  if (entries.length >= MAX_ACCOUNTS) {
    // One that has to sign in again anyway makes room.
    const oldest = state.accounts
      .filter(account => account.expired)
      .sort((a, b) => a.usedAt - b.usedAt)[0];
    kept = entries.filter(entry => entry.userId !== oldest?.userId);
  }
  await commit([
    ...kept,
    { userId, profileId, ...card, unread: 0, token, user: slimUser(user), addedAt: now, usedAt: now },
  ]);
  return true;
};

/** Changes what is stored about an account (name, picture, unread count...). */
export const updateAccount = async (userId: string, patch: Partial<StoredAccount>) => {
  await loadAccounts();
  const entry = entries.find(e => e.userId === userId);
  if (!entry) return;
  const keys = Object.keys(patch) as (keyof StoredAccount)[];
  if (keys.some(key => entry[key] !== patch[key])) await patchEntry(userId, patch);
};

export const forgetAccount = async (userId: string) => {
  await loadAccounts();
  await commit(entries.filter(entry => entry.userId !== userId));
};

/** The server refused this token: the account stays listed but must sign in again. */
export const markExpired = async (token: string) => {
  await loadAccounts();
  const entry = token ? entries.find(e => e.token === token) : null;
  if (entry) await patchEntry(entry.userId, { token: '', unread: 0 });
};

/**
 * Puts a renewed token in place of the one it was made from, wherever that one
 * is still in use. A sign-in that happened meanwhile is left alone.
 */
export const replaceToken = async (userId: string, oldToken: string, token: string) => {
  await loadAccounts();
  if (entries.find(e => e.userId === userId)?.token === oldToken) {
    await patchEntry(userId, { token });
  }
  if ((await AsyncStorage.getItem('authToken')) !== oldToken) return false;
  await AsyncStorage.setItem('authToken', token);
  // The iPhone widgets use this session too.
  await tellWidgetsSession();
  return true;
};

/**
 * Copies the session in use into the vault. Screens change it on their own (a
 * new password gives it a new token), so this runs before it is left.
 */
export const rememberSessionInUse = async () => {
  const [user, token] = await Promise.all([
    AsyncStorage.getItem('user'),
    AsyncStorage.getItem('authToken'),
  ]);
  if (!user || !token) return;
  const parsed = JSON.parse(user);
  // Only if it is still listed: logging out removes it first.
  if (entries.some(entry => entry.userId === sessionIds(parsed, token).userId)) {
    await rememberAccount(parsed, token);
  }
};

/** Makes a stored account the one in use. The app has to start again after it. */
export const activateAccount = async (userId: string): Promise<boolean> => {
  await loadAccounts();
  const target = findAccount(userId);
  if (!target || target.expired) return false;
  const leaving = activeId !== target.userId;
  if (leaving) await rememberSessionInUse().catch(() => {});
  try {
    await AsyncStorage.multiSet([
      ['user', JSON.stringify({ ...target.user, accessToken: target.token })],
      ['authToken', target.token],
    ]);
  } catch (error) {
    console.warn('Could not open the account:', (error as Error)?.message);
    return false;
  }
  activeId = target.userId;
  // The Music widget still has the list of the account that was in use.
  if (leaving) setAssistantWidgetMusic('');
  await patchEntry(target.userId, { usedAt: Date.now(), unread: 0 });
  return true;
};

/** Tests only: forget what is in memory. */
export const resetAccountsForTests = () => {
  entries = [];
  activeId = '';
  loading = null;
  state = buildState();
};
