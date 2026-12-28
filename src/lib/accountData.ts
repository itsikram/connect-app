// Some screens keep their data only on this phone, under one fixed name:
// health logs, recent searches, the recovery outbox and so on. With several
// accounts signed in that data has to follow its account. When another account
// comes into use, the previous one's entries are set aside under its id and
// the new one's are put back.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { isAppCacheKey } from '../utils/cacheManager';
import { accountDataChanged } from './accountDataVersion';

const PREFIX = 'connect.accountData.';
const OWNER_KEY = `${PREFIX}owner`;

const ACCOUNT_KEYS = new Set([
  // Written by the user and stored nowhere else
  'bloodPressureReadings',
  'heartRateHistory',
  'heartRateMode',
  // What "Teach it your face" learned, and the last accuracy check (lib/faceProfile.ts)
  'emotion_face_profile',
  'emotion_accuracy_check',
  // Recovery entries waiting to be sent: they must never go out as someone else
  '@connect/recovery-outbox',
  '@connect/recovery-dashboard',
  '@connect/recovery-language',
  '@connect/recovery-checkin-reminder',
  '@connect/recovery-reminder-signature',
  '@connect/fitness-dashboard',
  // Personal choices and history
  '@app_settings',
  '@chat_background_image',
  '@connect_sounds_map',
  '@incoming_call_ringtone_id',
  '@connect/ai-provider',
  'appMenuOrder',
  '@connect/call-captions',
  'feed:topicsPromptDismissed',
  'headerRecentSearches',
  'videoPlayerCustomPlaylist',
  'videoPlayerPlaylistOrder',
  'videoPlayerPlayQueue',
  'videoPlayerPendingDownloads',
  'videoPlayerPlaybackState',
  'cached_video_player_saved',
  'cached_video_player_watches',
  '@watch_saved_meta',
  // This account's home page and chats, as last seen
  'cached_home_posts',
  'home_posts_timestamp',
  'chat_list',
]);
// parlor.games.: saved games of Chor Police, Call Break and 8 Ball Pool.
const ACCOUNT_KEY_PREFIXES = ['feedBoost:', 'parlor.games.'];

const isAccountKey = (key: string) =>
  ACCOUNT_KEYS.has(key) || ACCOUNT_KEY_PREFIXES.some(prefix => key.startsWith(prefix));

/**
 * An account that is not in use was logged out: what logging out removes goes
 * here too. The rest (such as health logs) waits for it to sign in again.
 */
export const forgetAccountCaches = async (userId: string) => {
  const mine = `${PREFIX}${userId}::`;
  const keys = await AsyncStorage.getAllKeys();
  const gone = keys.filter(key => key.startsWith(mine) && isAppCacheKey(key.slice(mine.length)));
  if (gone.length) await AsyncStorage.multiRemove(gone);
};

/**
 * Call when an account comes into use, before its screens open. Data found
 * without an owner was there before accounts could be switched and belongs to
 * whoever is signed in now.
 *
 * The steps are in this order so that the app being closed halfway loses
 * nothing and never leaves one account's data with another: the next start
 * simply does it again.
 */
export const claimAccountData = async (userId: string): Promise<boolean> => {
  const id = String(userId || '');
  if (!id) return false;
  try {
    const owner = await AsyncStorage.getItem(OWNER_KEY);
    if (owner === id) return false;
    if (!owner) {
      await AsyncStorage.setItem(OWNER_KEY, id);
      return false;
    }
    const keys = await AsyncStorage.getAllKeys();
    const leaving = keys.filter(isAccountKey);
    if (leaving.length) {
      const values = await AsyncStorage.multiGet(leaving);
      await AsyncStorage.multiSet(
        values
          .filter(([, value]) => value !== null)
          .map(([key, value]): [string, string] => [`${PREFIX}${owner}::${key}`, value as string]),
      );
      await AsyncStorage.multiRemove(leaving);
    }
    const mine = `${PREFIX}${id}::`;
    const returning = keys.filter(key => key.startsWith(mine));
    const values = returning.length ? await AsyncStorage.multiGet(returning) : [];
    await AsyncStorage.multiSet([
      ...values
        .filter(([, value]) => value !== null)
        .map(([key, value]): [string, string] => [key.slice(mine.length), value as string]),
      [OWNER_KEY, id],
    ]);
    if (returning.length) await AsyncStorage.multiRemove(returning);
    accountDataChanged();
    return true;
  } catch (error) {
    console.warn("Could not separate this account's data:", (error as Error)?.message);
    return false;
  }
};
