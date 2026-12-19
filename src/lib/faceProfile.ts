import AsyncStorage from '@react-native-async-storage/async-storage';

/**
 * What "Teach it your face" learned about this person, made by
 * buildFaceProfile in expressionClassifierSource.ts: a few numbers per
 * expression (how far the brows, eyes and mouth move), never a picture. Kept
 * only on this phone and, as one of accountData.ts's ACCOUNT_KEYS, separately
 * for each signed-in account. The classifier itself checks that a profile
 * fits its version and ignores one that does not.
 */
export const FACE_PROFILE_KEY = 'emotion_face_profile';
export const EMOTION_CHECK_KEY = 'emotion_accuracy_check';

export type FaceProfile = { version: number; at: number; faces: Record<string, number[]> };
/** The last accuracy check. */
export type EmotionCheck = {
  at: number;
  right: number;
  wrong: number;
  /** Faces it said it was not sure of, instead of guessing. */
  unsure: number;
  total: number;
  trained: boolean;
  steps: { label: string; seen: string | null; ok: boolean; unsure?: boolean; leaned?: boolean }[];
};

const read = async <T>(key: string): Promise<T | null> => {
  try {
    return JSON.parse((await AsyncStorage.getItem(key)) || 'null');
  } catch {
    return null;
  }
};

const write = async (key: string, value: unknown) => {
  try {
    if (value) await AsyncStorage.setItem(key, JSON.stringify(value));
    else await AsyncStorage.removeItem(key);
    return true;
  } catch {
    return false;
  }
};

export const loadFaceProfile = async (): Promise<FaceProfile | null> => {
  const profile = await read<FaceProfile>(FACE_PROFILE_KEY);
  return profile && profile.faces ? profile : null;
};
export const saveFaceProfile = (profile: FaceProfile | null) => write(FACE_PROFILE_KEY, profile);

export const loadLastCheck = async (): Promise<EmotionCheck | null> => {
  const check = await read<EmotionCheck>(EMOTION_CHECK_KEY);
  return check && check.total > 0 && Array.isArray(check.steps) ? check : null;
};
export const saveLastCheck = (check: EmotionCheck | null) => write(EMOTION_CHECK_KEY, check);
