// Requests made for a stored account rather than for the one in use. They
// carry that account's own token, so they can't go through lib/api.ts, which
// always sends the token of the account in use. `accountSync` tells the server
// not to count them as the person being active on that account.
import axios from 'axios';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { clearTokenCache } from './api';
import { resolveApiBaseUrl } from './serverUrl';
import { PUSH_TOKEN_STORAGE_KEY, thisPhonesPushToken } from './pushTokenStorage';
import { VOIP_TOKEN_STORAGE_KEY } from './iosVoipPush';
import {
  findAccountByProfile,
  getAccounts,
  loadAccounts,
  markExpired,
  otherUsableAccounts,
  replaceToken,
  updateAccount,
  type Account,
} from './accountVault';
import { rememberFaceDevice } from './faceDevices';

const REQUEST_TIMEOUT_MS = 15000;
const DAY_MS = 24 * 60 * 60 * 1000;
const SUMMARY_EVERY_MS = 30 * 1000;

const request = async (
  token: string,
  method: 'get' | 'post',
  path: string,
  data?: object,
): Promise<any> => {
  try {
    const response = await axios({
      method,
      url: `${await resolveApiBaseUrl()}/${path}`,
      params: { accountSync: 1 },
      data,
      headers: { Authorization: token },
      timeout: REQUEST_TIMEOUT_MS,
    });
    return response.data;
  } catch (error: any) {
    if (error?.response?.status === 401) await markExpired(token);
    throw error;
  }
};

const cardFrom = (account: any, known: Account) => ({
  name: account.name || known.name,
  username: account.username || '',
  avatar: account.profilePic || '',
  profileId: account.profileId || known.profileId,
  unread: (Number(account.unreadMessages) || 0) + (Number(account.unseenNotifications) || 0),
});

/**
 * Keeps stored accounts signed in: each one's token is replaced by a fresh one
 * about once a day. Also brings its name, picture and unread count up to date.
 */
export const renewAccounts = async (now = Date.now()) => {
  await loadAccounts();
  const due = getAccounts().accounts.filter(
    account => !account.expired && now - (account.renewedAt || 0) >= DAY_MS,
  );
  // One after the other: this runs while the app is starting.
  for (const account of due) {
    try {
      const data = await request(account.token, 'post', 'auth/session/renew', {});
      if (
        data?.accessToken &&
        (await replaceToken(account.userId, account.token, data.accessToken))
      ) {
        clearTokenCache();
      }
      await rememberFaceDevice(account.userId, data?.faceDevice);
      await updateAccount(account.userId, {
        renewedAt: now,
        ...(data?.account ? cardFrom(data.account, account) : {}),
      });
    } catch {
      // Offline, or a server without this yet: tried again next time.
    }
  }
};

let lastSummaryAt = 0;
/** Names, pictures and unread counts of the accounts that are not in use. */
export const refreshAccountSummaries = async ({ force = false, now = Date.now() } = {}) => {
  if (!force && now - lastSummaryAt < SUMMARY_EVERY_MS) return;
  lastSummaryAt = now;
  await Promise.all(
    otherUsableAccounts().map(async account => {
      try {
        const data = await request(account.token, 'get', 'auth/session');
        if (data?.account) await updateAccount(account.userId, cardFrom(data.account, account));
      } catch {
        // Keeps what it last knew.
      }
    }),
  );
};

/**
 * This phone has one push address. Registers it for the accounts that are not
 * in use too, so their messages and calls still arrive.
 */
export const registerAccountsForPush = async (now = Date.now()) => {
  const pushToken = await AsyncStorage.getItem(PUSH_TOKEN_STORAGE_KEY);
  // iPhone builds with Apple push: the address for call pushes (iosVoipPush.ts).
  const voipToken = await AsyncStorage.getItem(VOIP_TOKEN_STORAGE_KEY).catch(() => null);
  if (!pushToken && !voipToken) return;
  await Promise.all(
    otherUsableAccounts().map(async account => {
      const same =
        (account.pushToken || null) === (pushToken || null) &&
        (account.voipToken || null) === (voipToken || null);
      if (same && now - (account.pushAt || 0) < DAY_MS) return;
      try {
        if (pushToken) {
          await request(account.token, 'post', 'notification/token/register', { token: pushToken });
        }
        if (voipToken) {
          await request(account.token, 'post', 'notification/token/register', { token: voipToken });
        }
        await updateAccount(account.userId, {
          ...(pushToken ? { pushToken } : {}),
          ...(voipToken ? { voipToken } : {}),
          pushAt: now,
        });
      } catch {
        // Tried again on the next start.
      }
    }),
  );
};

/** Stops an account's notifications on this phone. Never throws. */
export const endAccountNotifications = async (account: Pick<Account, 'token'>) => {
  const pushToken = await AsyncStorage.getItem(PUSH_TOKEN_STORAGE_KEY).catch(() => null);
  const voipToken = await AsyncStorage.getItem(VOIP_TOKEN_STORAGE_KEY).catch(() => null);
  if (!account.token) return;
  if (pushToken) {
    await request(account.token, 'post', 'notification/token/unregister', {
      token: pushToken,
    }).catch(() => {});
  }
  if (voipToken) {
    await request(account.token, 'post', 'notification/token/unregister', {
      token: voipToken,
    }).catch(() => {});
  }
};

/**
 * Sends a message as an account that is not in use: the reply typed on a
 * notification that was for that account. Fails when it could not be sent.
 */
export const sendMessageFor = async (
  data: any,
  message: { receiverId: string; message: string; messageType: string; tempId: string },
) => {
  const account = findAccountByProfile(String(data?.accountId || ''));
  if (!account || account.expired) throw new Error('This account is no longer signed in here');
  await request(account.token, 'post', 'message/send', message);
};

/** Declines a call for an account that is not in use, as that account. */
export const declineCallFor = async (data: any) => {
  const account = findAccountByProfile(String(data?.accountId || ''));
  if (!account || account.expired) return;
  await request(account.token, 'post', 'notification/call/reject-push', {
    callerId: String(data.callerId || data.from || ''),
    channelName: String(data.channelName || ''),
    isAudio: data.isAudio === true || data.isAudio === 'true' ? 'true' : 'false',
    pushToken: await thisPhonesPushToken(),
  }).catch(() => {});
};
