// The Health widget's readings (src/lib/healthWidget.ts): the newest blood
// pressure and heart rate go to the widget on this phone, and what was typed
// into the widget (Android) joins the readings after the checks the Blood
// pressure page makes itself.
import { DeviceEventEmitter, NativeModules, Platform } from 'react-native';

jest.mock('@react-native-async-storage/async-storage', () => require('../__mocks__/accountSession').asyncStorageMock);

const fs = require('fs');
const path = require('path');
const initialOS = Platform.OS;

const PRESSURE_KEY = 'bloodPressureReadings';
const HEART_KEY = 'heartRateHistory';

const load = (os: 'android' | 'ios' = 'android') => {
  jest.resetModules();
  jest.doMock('react-native', () => ({ DeviceEventEmitter, NativeModules, Platform }));
  // What the widget hands over, each only once.
  const outbox: string[] = [];
  const native = {
    takeLaunch: jest.fn(async () => null),
    setHealth: jest.fn(),
    takeHealth: jest.fn(async (_account: string) => outbox.shift() ?? null),
  };
  jest.doMock('expo-modules-core', () => ({
    requireOptionalNativeModule: () => (os === 'ios' ? native : null),
  }));
  (Platform as any).OS = os;
  NativeModules.AssistantWidget = os === 'android' ? native : undefined;
  const { asyncStorageMock, phoneStorage } = require('../__mocks__/accountSession');
  phoneStorage.clear();
  const save = (key: string, list: object[]) => phoneStorage.set(key, JSON.stringify(list));
  const saved = (key: string): any[] => JSON.parse(phoneStorage.get(key) || '[]');
  return {
    health: require('../src/lib/healthWidget') as typeof import('../src/lib/healthWidget'),
    native,
    outbox,
    save,
    saved,
    storage: asyncStorageMock.default,
    /** Everything the widget was told, in order. */
    told: () => native.setHealth.mock.calls.map(([json]) => (json ? JSON.parse(json) : json)),
  };
};

afterAll(() => {
  (Platform as any).OS = initialOS;
  delete NativeModules.AssistantWidget;
});

const minutesAgo = (minutes: number) => Date.now() - minutes * 60_000;
const cuff = (at: number) => ({ id: 'c1', at, systolic: 131, diastolic: 84, pulse: 66, source: 'cuff', device: 'Cuff', cuffTime: true });
const typed = (at: number) => ({ id: `w${at}`, at, systolic: 118, diastolic: 76, pulse: null });

describe('what the widget is told', () => {
  it('is the newest reading of each kind, and only what it shows', () => {
    const { healthWidgetJson } = load().health;
    const pressures = [cuff(2000), { ...cuff(1000), id: 'c0', systolic: 150 }];
    const hearts = [{ bpm: 64.4, quality: 0.9, at: 1500, mode: 'finger' }, { bpm: 90, quality: 0.5, at: 900 }];
    expect(JSON.parse(healthWidgetJson('p-ann', pressures, hearts))).toEqual({
      account: 'p-ann',
      pressure: { systolic: 131, diastolic: 84, pulse: 66, at: 2000 },
      heart: { bpm: 64, at: 1500 },
    });
  });

  it('says so when nothing was measured, or the cuff gave no pulse', () => {
    const { healthWidgetJson } = load().health;
    expect(JSON.parse(healthWidgetJson('p-ann', [], []))).toEqual({ account: 'p-ann', pressure: null, heart: null });
    expect(JSON.parse(healthWidgetJson('p-ann', [{ ...cuff(2000), pulse: null }], [])).pressure.pulse).toBeNull();
    // A broken entry is passed over.
    expect(JSON.parse(healthWidgetJson('p-ann', [null, { at: 5 }, cuff(2000)], [{ at: 9 }, { bpm: 70, at: 8 }]))).toMatchObject({
      pressure: { at: 2000 },
      heart: { bpm: 70, at: 8 },
    });
    expect(healthWidgetJson('', [cuff(2000)], [])).toBe('');
  });

  it('comes from what is saved on the phone, for the account in use only', async () => {
    const app = load();
    app.save(PRESSURE_KEY, [cuff(2000)]);
    app.save(HEART_KEY, [{ bpm: 72, quality: 1, at: 3000 }]);
    await app.health.mirrorHealth();
    expect(app.native.setHealth).not.toHaveBeenCalled();

    app.health.setHealthWidgetAccount('p-ann');
    await app.health.mirrorHealth();
    expect(app.told()).toEqual([
      { account: 'p-ann', pressure: { systolic: 131, diastolic: 84, pulse: 66, at: 2000 }, heart: { bpm: 72, at: 3000 } },
    ]);

    // Signed out: the widget shows nobody's readings.
    app.health.setHealthWidgetAccount('');
    await app.health.mirrorHealth();
    expect(app.told().pop()).toBe('');
  });

  it('reaches the iPhone widget too', async () => {
    const app = load('ios');
    app.save(HEART_KEY, [{ bpm: 58, quality: 1, at: 3000 }]);
    app.health.setHealthWidgetAccount('p-ann');
    await app.health.takeWidgetPressures();
    expect(app.told()).toEqual([{ account: 'p-ann', pressure: null, heart: { bpm: 58, at: 3000 } }]);
    // Typing a reading into the widget is Android's.
    expect(app.native.takeHealth).not.toHaveBeenCalled();
  });

  it('never leaves the phone', () => {
    const source: string = fs.readFileSync(path.join(__dirname, '..', 'src/lib/healthWidget.ts'), 'utf8');
    const imports = [...source.matchAll(/from '([^']+)'/g)].map(m => m[1]);
    expect(imports.sort()).toEqual([
      './assistantWidget',
      './bloodPressure',
      '@react-native-async-storage/async-storage',
    ]);
    expect(source).not.toMatch(/\bfetch\(|XMLHttpRequest|axios/);
  });
});

describe('a reading typed into the widget', () => {
  it('is checked like one typed into the Blood pressure page', () => {
    const { readWidgetPressures } = load().health;
    const now = 1_800_000_000_000;
    const good = { id: 'w1799999990000', at: 1_799_999_990_000, systolic: 120, diastolic: 80, pulse: 72 };
    const bad = [
      { ...good, systolic: 261 },
      { ...good, systolic: 59 },
      { ...good, diastolic: 29 },
      { ...good, diastolic: 161, systolic: 200 },
      { ...good, systolic: 80, diastolic: 80 },
      { ...good, pulse: 29 },
      { ...good, pulse: 231 },
      { ...good, systolic: '120' },
      { ...good, diastolic: null },
      { ...good, pulse: '72' },
      { ...good, systolic: NaN },
      { ...good, at: undefined },
      { ...good, at: '1799999990000' },
      { ...good, at: -5 },
      { ...good, at: now + 3_600_000 },
      null,
      'reading',
      7,
      [good],
    ];
    const list = [good, ...bad, { ...good, id: 'w2', at: good.at - 60_000, systolic: 120.4, pulse: null }, { at: good.at, systolic: 135, diastolic: 85 }];
    const read = readWidgetPressures(JSON.stringify(list), now);
    expect(read).toEqual([
      { id: 'w1799999990000', at: good.at, systolic: 120, diastolic: 80, pulse: 72, source: 'manual' },
      { id: 'w2', at: good.at - 60_000, systolic: 120, diastolic: 80, pulse: null, source: 'manual' },
      { id: expect.any(String), at: good.at, systolic: 135, diastolic: 85, pulse: null, source: 'manual' },
    ]);
  });

  it('gets an id of its own when the one it came with is not the widget\'s, or is there twice', () => {
    const { readWidgetPressures } = load().health;
    const at = minutesAgo(5);
    const read = readWidgetPressures(JSON.stringify([typed(at), typed(at), { ...typed(at), id: '../../x' }, { ...typed(at), id: 12 }]));
    expect(read).toHaveLength(4);
    expect(new Set(read.map(r => r.id)).size).toBe(4);
    expect(read[0].id).toBe(`w${at}`);
    for (const reading of read.slice(1)) expect(reading.id).not.toMatch(/^w\d+$|\.\./);
  });

  it('is nothing when the widget hands over anything but a list', () => {
    const { readWidgetPressures } = load().health;
    for (const json of [null, '', 'not json', '{"id":"w1"}', '"w1"', '7']) {
      expect([json, readWidgetPressures(json)]).toEqual([json, []]);
    }
  });

  it('joins the readings on the phone, and the widget is told the newest again', async () => {
    const app = load();
    const old = cuff(minutesAgo(600));
    const fresh = typed(minutesAgo(2));
    app.save(PRESSURE_KEY, [old]);
    app.health.setHealthWidgetAccount('p-ann');
    const heard: string[] = [];
    const stop = app.health.onWidgetPressures(readings => heard.push(...readings.map(r => r.id)));
    app.outbox.push(JSON.stringify([fresh, { ...fresh, id: 'w7', systolic: 400 }]));

    await app.health.takeWidgetPressures();
    expect(app.native.takeHealth.mock.calls).toEqual([['p-ann']]);
    expect(app.saved(PRESSURE_KEY)).toEqual([{ ...fresh, source: 'manual' }, old]);
    expect(heard).toEqual([fresh.id]);
    expect(app.told()).toEqual([
      { account: 'p-ann', pressure: { systolic: 118, diastolic: 76, pulse: null, at: fresh.at }, heart: null },
    ]);

    // Handed over again by mistake: it is not saved twice.
    app.outbox.push(JSON.stringify([fresh]));
    await app.health.takeWidgetPressures();
    expect(app.saved(PRESSURE_KEY)).toHaveLength(2);
    stop();
  });

  it('waits for the next time when the phone could not save it', async () => {
    const app = load();
    const fresh = typed(minutesAgo(2));
    app.health.setHealthWidgetAccount('p-ann');
    app.outbox.push(JSON.stringify([fresh]));
    app.storage.setItem.mockRejectedValueOnce(new Error('disk full'));
    await app.health.takeWidgetPressures();
    expect(app.saved(PRESSURE_KEY)).toEqual([]);

    // The widget gives nothing more, yet the reading is not lost.
    await app.health.takeWidgetPressures();
    expect(app.saved(PRESSURE_KEY)).toEqual([{ ...fresh, source: 'manual' }]);
  });

  it('is left with the widget while nobody is signed in', async () => {
    const app = load();
    app.outbox.push(JSON.stringify([typed(minutesAgo(2))]));
    await app.health.takeWidgetPressures();
    expect(app.native.takeHealth).not.toHaveBeenCalled();
    expect(app.outbox).toHaveLength(1);
  });
});

it('does nothing at all in the Google Play version', async () => {
  const app = load();
  const play = require('../src/lib/healthWidget.play') as typeof import('../src/lib/healthWidget');
  app.save(PRESSURE_KEY, [cuff(2000)]);
  app.outbox.push(JSON.stringify([typed(minutesAgo(2))]));
  play.setHealthWidgetAccount('p-ann');
  await play.takeWidgetPressures();
  await play.mirrorHealth();
  play.onWidgetPressures(() => {})();
  play.setHealthWidgetAccount('');
  expect(app.native.setHealth).not.toHaveBeenCalled();
  expect(app.native.takeHealth).not.toHaveBeenCalled();
  expect(app.storage.getItem).not.toHaveBeenCalled();
});
