import AsyncStorage from '@react-native-async-storage/async-storage';
import { setAssistantWidgetHealth, takeAssistantWidgetHealth } from './assistantWidget';
import { checkBloodPressureInput, mergeBloodPressureReadings, newReadingId } from './bloodPressure';

// The newest blood pressure and heart rate, for the Health widget on the home
// screen. The readings are kept on this phone only (BloodPressureScreen,
// HeartRateScreen): they go to the widget on this phone, never to the server.
//
// The Google Play version has neither page: there healthWidget.play.ts takes
// this file's place.

// The keys the two pages save under.
const PRESSURE_KEY = 'bloodPressureReadings';
const HEART_KEY = 'heartRateHistory';

/** A reading typed into the widget, as the Blood pressure page keeps it. */
export type WidgetPressure = {
  id: string;
  at: number;
  systolic: number;
  diastolic: number;
  pulse: number | null;
  source: 'manual';
};

// Whose readings they are: the profile in use.
let account = '';
// Taken from the widget but not saved yet. The widget gives each only once.
let unsaved: WidgetPressure[] = [];

type Listener = (readings: WidgetPressure[]) => void;
const listeners = new Set<Listener>();

/** For the Blood pressure page while it is open: readings that came from the widget. */
export function onWidgetPressures(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

// Throws when the phone cannot read; a list that cannot be understood is empty.
const readList = async (key: string): Promise<any[]> => {
  const raw = await AsyncStorage.getItem(key);
  try {
    const list = raw ? JSON.parse(raw) : [];
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
};

const count = (value: unknown): number | null =>
  typeof value === 'number' && Number.isFinite(value) && value > 0 ? Math.round(value) : null;

/** What the widget gets: the newest reading of each kind (both lists are newest first). */
export function healthWidgetJson(profileId: string, pressures: any[], hearts: any[]): string {
  if (!profileId) return '';
  const pressure = pressures.find(
    one => one && count(one.systolic) && count(one.diastolic) && count(one.at),
  );
  const heart = hearts.find(one => one && count(one.bpm) && count(one.at));
  return JSON.stringify({
    account: profileId,
    pressure: pressure
      ? {
          systolic: count(pressure.systolic),
          diastolic: count(pressure.diastolic),
          pulse: count(pressure.pulse),
          at: count(pressure.at),
        }
      : null,
    heart: heart ? { bpm: count(heart.bpm), at: count(heart.at) } : null,
  });
}

/**
 * Reads what the widget hands over: [{ id, at, systolic, diastolic, pulse }].
 * Only readings the Blood pressure page would take too; the rest is skipped.
 */
export function readWidgetPressures(json: string | null, now = Date.now()): WidgetPressure[] {
  let list: unknown;
  try {
    list = json ? JSON.parse(json) : [];
  } catch {
    return [];
  }
  if (!Array.isArray(list)) return [];
  const readings: WidgetPressure[] = [];
  for (const one of list) {
    if (!one || typeof one !== 'object') continue;
    const { id, at, systolic, diastolic, pulse = null } = one as Record<string, unknown>;
    // Numbers only, and not from a time that has not come yet.
    if (typeof systolic !== 'number' || typeof diastolic !== 'number') continue;
    if (pulse !== null && typeof pulse !== 'number') continue;
    if (typeof at !== 'number' || !count(at) || at > now + 60_000) continue;
    const checked = checkBloodPressureInput({ systolic, diastolic, pulse });
    if (!checked.reading) continue;
    const own = typeof id === 'string' && /^w\d{1,16}$/.test(id) && !readings.some(r => r.id === id);
    readings.push({
      id: own ? (id as string) : newReadingId(Math.round(at)),
      at: Math.round(at),
      ...checked.reading,
      source: 'manual',
    });
  }
  return readings;
}

/** Tells the Health widget the newest readings of the account in use. */
export async function mirrorHealth(): Promise<void> {
  const whose = account;
  if (!whose) return;
  try {
    const [pressures, hearts] = await Promise.all([readList(PRESSURE_KEY), readList(HEART_KEY)]);
    if (whose === account) setAssistantWidgetHealth(healthWidgetJson(whose, pressures, hearts));
  } catch {
    // The widget keeps what it has.
  }
}

const takeNow = async (): Promise<void> => {
  const whose = account;
  if (!whose) return;
  const taken = readWidgetPressures(await takeAssistantWidgetHealth(whose));
  if (whose !== account) return;
  unsaved = unsaved.concat(taken);
  if (unsaved.length) {
    try {
      const saved = await readList(PRESSURE_KEY);
      const fresh = unsaved.filter(one => !saved.some(kept => kept?.id === one.id));
      if (fresh.length) {
        const { readings } = mergeBloodPressureReadings(saved, fresh);
        await AsyncStorage.setItem(PRESSURE_KEY, JSON.stringify(readings));
      }
      const added = unsaved;
      unsaved = [];
      listeners.forEach(listener => listener(added));
    } catch {
      // Could not be saved: they wait for the next time.
    }
  }
  await mirrorHealth();
};

let busy: Promise<void> = Promise.resolve();

/**
 * Android: blood pressure typed into the Health widget joins the readings on
 * this phone, and the widget is told the newest ones. One at a time.
 */
export function takeWidgetPressures(): Promise<void> {
  busy = busy.then(takeNow, takeNow);
  return busy;
}

/** Whose readings the widget shows; '' when nobody is signed in takes them away. */
export function setHealthWidgetAccount(profileId: string): void {
  const next = profileId || '';
  if (next !== account) unsaved = [];
  account = next;
  if (!account) setAssistantWidgetHealth('');
}
