// A face alone signs nobody in, because pictures of a face are easy to get. It
// only works on a phone where that account was signed in before: for each
// account with face login on, the server hands such a phone a token. The
// tokens stay when the person logs out, which is when they are needed.
import AsyncStorage from '@react-native-async-storage/async-storage';

const KEY = '@connect/face-devices';
const MAX_DEVICES = 20; // the server looks at no more

type FaceDevice = { userId: string; token: string };

const read = async (): Promise<FaceDevice[]> => {
  try {
    const saved = JSON.parse((await AsyncStorage.getItem(KEY)) || '[]');
    return Array.isArray(saved) ? saved.filter(entry => entry?.userId && entry?.token) : [];
  } catch {
    return [];
  }
};

/** Without a token (face login is off) the account's old one is dropped. */
export const rememberFaceDevice = async (userId?: string, token?: string) => {
  if (!userId) return;
  const before = await read();
  const others = before.filter(entry => entry.userId !== String(userId));
  if (!token && others.length === before.length) return;
  const next = token ? [{ userId: String(userId), token }, ...others] : others;
  await AsyncStorage.setItem(KEY, JSON.stringify(next.slice(0, MAX_DEVICES))).catch(() => {});
};

export const faceDeviceTokens = async () => (await read()).map(entry => entry.token);
