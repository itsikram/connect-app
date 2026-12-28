// Who this phone knows on a local network, for each account: this phone's own
// lasting key (in the phone's secure storage), and the keys of the people whose
// phones were compared with this one.
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SecureStore from 'expo-secure-store';
import { native as phone } from '../connectShare/native';
import { fromBase64, sha256, toBase64, utf8 } from './crypto';
import type { LanPerson } from './hub';
import { newKeyPair, type KeyPair, type RandomBytes } from './secureLink';

const keyName = (profileId: string) => `connect.lanKey.${profileId.replace(/[^\w.-]/g, '')}`;
export const lanPeopleKey = (profileId: string) => `@connect/lan-people:${profileId}`;
const MAX_PEOPLE = 500;

/** From the phone's secure random source; null where there is none. */
export const secureRandom: RandomBytes = (length) => {
  const web = (globalThis as any).crypto;
  if (web?.getRandomValues) return web.getRandomValues(new Uint8Array(length));
  try {
    const text = phone.randomText?.(64) || '';
    // 64 letters and digits hold more than the 256 bits that are taken from them.
    return text.length >= 64 && length <= 32 ? sha256(utf8(text)).slice(0, length) : null;
  } catch {
    return null;
  }
};

export const loadKeys = async (profileId: string): Promise<KeyPair | null> => {
  const name = keyName(profileId);
  const kept = await SecureStore.getItemAsync(name);
  const secret = kept ? fromBase64(kept) : null;
  if (secret?.length === 32) return newKeyPair(() => secret);
  const made = newKeyPair(secureRandom);
  if (!made) return null;
  await SecureStore.setItemAsync(name, toBase64(made.secret), { keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY });
  return made;
};

export const loadPeople = async (profileId: string): Promise<Map<string, LanPerson>> => {
  try {
    const list = JSON.parse((await AsyncStorage.getItem(lanPeopleKey(profileId))) || '[]');
    return new Map(
      (Array.isArray(list) ? list : [])
        .filter((one: any) => typeof one?.key === 'string' && typeof one.profileId === 'string')
        .map((one: any) => [one.key, { profileId: one.profileId, name: String(one.name || ''), pic: String(one.pic || '') }]),
    );
  } catch {
    return new Map();
  }
};

export const savePeople = (profileId: string, people: Map<string, LanPerson>) =>
  AsyncStorage.setItem(
    lanPeopleKey(profileId),
    JSON.stringify([...people].slice(-MAX_PEOPLE).map(([key, person]) => ({ key, ...person }))),
  );
