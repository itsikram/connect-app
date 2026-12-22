// People nearby: a popup when someone new on Connect is close.
//
// While the app is open and the feature is on, it tells the server where
// this phone is every few minutes. The server answers with a person only
// when someone the user does not know yet (and who also has the feature on)
// is close; the same answer can arrive over the socket when the other person
// is the one who just came near. Positions are not stored and the other
// person never learns where anyone is, only "nearby".
//
// The location is read in the foreground only, and never in the Google Play
// version (it is built without location, see src/config/store.ts).
import api from './api';

// The location and storage modules are loaded when first used: the Settings
// screens import this file for their switch, and must open (and be tested)
// without touching either.
const locationModule = (): typeof import('expo-location') => require('expo-location');

export type NearbyMode = 'on' | 'off' | 'ask';

export type NearbyPerson = {
  _id: string;
  fullName: string;
  username: string;
  profilePic: string;
  bio: string;
  isVerified: boolean;
  mutualConnects: number;
};

export type NearbyPosition = { lat: number; lon: number; acc: number };

export const NEARBY_EVENT = 'nearby:person';
/** The row in Settings › Privacy (its label, used to open and light it up). */
export const NEARBY_SETTING_LABEL = 'People nearby';
export const REPORT_EVERY_MS = 3 * 60 * 1000;
/** Coming back to the app reports again, but not more often than this. */
export const REPORT_MIN_GAP_MS = 60 * 1000;
/** The question "turn on People nearby?" waits until the person has settled in. */
export const INTRO_DELAY_MS = 25 * 1000;
/** Closed without an answer: ask again after this long. */
export const INTRO_SNOOZE_MS = 7 * 24 * 60 * 60 * 1000;
const POSITION_TIMEOUT_MS = 15000;
/** The server ignores anything rougher than this, so a rougher last-known fix is no use. */
const USABLE_ACCURACY_M = 250;

const snoozeKey = (profileId: string) => `@nearby_intro_snooze_${profileId}`;
const storage = () => {
  const loaded = require('@react-native-async-storage/async-storage');
  return loaded.default || loaded;
};

/** 'on' | 'off' | 'ask' | null (not known yet, or a server that has no such setting). */
export const modeOf = (value: unknown): NearbyMode | null => {
  if (value === true || value === 'on') return 'on';
  if (value === false || value === 'off') return 'off';
  if (value === 'ask') return 'ask';
  return null;
};

export const isIntroSnoozed = async (profileId: string, now: number = Date.now()): Promise<boolean> => {
  try {
    return Number((await storage().getItem(snoozeKey(profileId))) || 0) > now;
  } catch {
    return false;
  }
};

export const snoozeIntro = async (profileId: string, now: number = Date.now()): Promise<void> => {
  try {
    await storage().setItem(snoozeKey(profileId), String(now + INTRO_SNOOZE_MS));
  } catch {
    /* it will simply ask again next time */
  }
};

/** The server's current answer, not the settings kept on the phone. */
export const fetchMode = async (): Promise<NearbyMode | null> => {
  const { data } = await api.get('/nearby');
  return modeOf(data?.mode);
};

/** True when the app may read the location without putting a question on screen. */
export const hasLocationPermission = async (): Promise<boolean> => {
  try {
    const { status } = await locationModule().getForegroundPermissionsAsync();
    return status === 'granted';
  } catch {
    return false;
  }
};

/** Shows the system's own location question (call it only after a tap). */
export const requestLocationPermission = async (): Promise<boolean> => {
  try {
    const { status } = await locationModule().requestForegroundPermissionsAsync();
    return status === 'granted';
  } catch {
    return false;
  }
};

const toPosition = (fix: any): NearbyPosition | null => {
  const lat = Number(fix?.coords?.latitude);
  const lon = Number(fix?.coords?.longitude);
  const acc = Number(fix?.coords?.accuracy);
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || !Number.isFinite(acc)) return null;
  return { lat, lon, acc };
};

/** Where this phone is, or null. Never asks for permission. */
export const readPosition = async (): Promise<NearbyPosition | null> => {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let Location: typeof import('expo-location');
  try {
    Location = locationModule();
  } catch {
    return null;
  }
  try {
    const fix = await Promise.race([
      Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High }),
      new Promise<null>((resolve) => {
        timer = setTimeout(() => resolve(null), POSITION_TIMEOUT_MS);
      }),
    ]);
    const position = toPosition(fix);
    if (position) return position;
  } catch {
    /* location turned off, or no fix: try the last one */
  } finally {
    if (timer) clearTimeout(timer);
  }
  try {
    return toPosition(
      await Location.getLastKnownPositionAsync({ maxAge: 60000, requiredAccuracy: USABLE_ACCURACY_M }),
    );
  } catch {
    return null;
  }
};

/** Keeps only what the popup shows; null when it is not a usable person. */
export function cleanPerson(person: any): NearbyPerson | null {
  const id = person?._id || person?.id;
  if (!id) return null;
  return {
    _id: String(id),
    fullName: String(person.fullName || 'Connect user'),
    username: String(person.username || ''),
    profilePic: String(person.profilePic || ''),
    bio: String(person.bio || ''),
    isVerified: Boolean(person.isVerified),
    mutualConnects: Math.max(0, Number(person.mutualConnects) || 0),
  };
}

/**
 * Tells the server where this phone is. Answers the person to show, or null.
 * The body says lat / lon / acc: `latitude` and `longitude` would be saved by
 * the server as the profile's last location, and these must not be stored.
 */
export const reportHere = async (position: NearbyPosition): Promise<NearbyPerson | null> => {
  const { data } = await api.post('/nearby/here', {
    lat: position.lat,
    lon: position.lon,
    acc: position.acc,
  });
  return cleanPerson(data?.person);
};

/** The popup about this person is on screen: the server never sends them again. */
export const confirmSeen = (profileId: string): Promise<unknown> =>
  api.post('/nearby/seen', { profileId: String(profileId) }).catch(() => {});
