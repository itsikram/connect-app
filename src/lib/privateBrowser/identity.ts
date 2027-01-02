/**
 * What the Private Browser tells sites about the phone. Every identity is a
 * common phone model with its own seed; the seed also shifts what drawing and
 * sound tests measure. Place, time zone and language stay the person's own.
 */

export type DeviceProfile = {
  model: string;
  label: string;
  /** Android version, as Chrome reports it in its client hints. */
  platformVersion: string;
  gpuVendor: string;
  gpuRenderer: string;
  /** All 8, as on most phones: a page's background workers tell the real number. */
  cores: number;
  /** navigator.deviceMemory, in GB; browsers never report more than 8. */
  memory: number;
  screenHeight: number;
  pixelRatio: number;
};

export type Identity = {
  /** Names the identity's own storage on the phone. */
  id: string;
  seed: number;
  /** Place in DEVICES. */
  device: number;
};

const device = (
  label: string,
  model: string,
  android: number,
  gpuVendor: string,
  gpuRenderer: string,
  cores: number,
  memory: number,
  screenHeight: number,
  pixelRatio: number,
): DeviceProfile => ({
  label,
  model,
  platformVersion: `${android}.0.0`,
  gpuVendor,
  gpuRenderer,
  cores,
  memory,
  screenHeight,
  pixelRatio,
});

export const DEVICES: DeviceProfile[] = [
  device('Galaxy A54', 'SM-A546E', 14, 'ARM', 'Mali-G68', 8, 8, 892, 2.625),
  device('Galaxy A34', 'SM-A346E', 14, 'ARM', 'Mali-G68', 8, 8, 892, 2.625),
  device('Galaxy A15', 'SM-A155F', 14, 'ARM', 'Mali-G57 MC2', 8, 4, 892, 2.625),
  device('Galaxy S23 Ultra', 'SM-S918B', 15, 'Qualcomm', 'Adreno (TM) 740', 8, 8, 883, 3),
  device('Galaxy S23', 'SM-S911B', 15, 'Qualcomm', 'Adreno (TM) 740', 8, 8, 780, 3),
  device('Galaxy A73', 'SM-A736B', 14, 'Qualcomm', 'Adreno (TM) 642L', 8, 8, 915, 2.625),
  device('Redmi Note 11', '2201117TG', 13, 'Qualcomm', 'Adreno (TM) 610', 8, 4, 873, 2.75),
  device('Redmi Note 12', '23021RAA2Y', 14, 'Qualcomm', 'Adreno (TM) 610', 8, 4, 873, 2.75),
  device('Pixel 6a', 'Pixel 6a', 15, 'ARM', 'Mali-G78', 8, 8, 915, 2.625),
  device('Pixel 7', 'Pixel 7', 15, 'ARM', 'Mali-G710', 8, 8, 915, 2.625),
];

/** Storage names start with this; the native side only ever erases these. */
export const ID_PREFIX = 'connect-private-';

export function newIdentity(previous?: Identity | null, random: () => number = Math.random): Identity {
  const part = () => Math.floor(random() * 0xffffffff) >>> 0;
  let next = Math.floor(random() * DEVICES.length) % DEVICES.length;
  // Never the same phone twice in a row.
  if (previous && next === previous.device) next = (next + 1) % DEVICES.length;
  return {
    id: `${ID_PREFIX}${part().toString(36)}${part().toString(36)}`,
    seed: part(),
    device: next,
  };
}

export function isIdentity(value: any): value is Identity {
  return (
    !!value &&
    typeof value.id === 'string' &&
    value.id.startsWith(ID_PREFIX) &&
    Number.isInteger(value.seed) &&
    Number.isInteger(value.device) &&
    value.device >= 0 &&
    value.device < DEVICES.length
  );
}

/**
 * Android Chrome sends the same words on every phone ("Android 10; K"). The
 * version is the phone's real engine: a false one breaks pages and stands out.
 */
export function androidUserAgent(chromeVersion: string): string {
  const major = parseInt(chromeVersion, 10) || 140;
  return `Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${major}.0.0.0 Mobile Safari/537.36`;
}

/** Safari's own words, without the part that names an app's web view. */
export function iphoneUserAgent(iosVersion: string): string {
  const major = parseInt(iosVersion, 10) || 18;
  // From iOS 26 Safari freezes the system version at 18_6 and only moves its own.
  const system = major >= 26 ? '18_6' : iosVersion.split('.').slice(0, 2).join('_');
  const safari = iosVersion.split('.').slice(0, 2).join('.');
  return `Mozilla/5.0 (iPhone; CPU iPhone OS ${system} like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/${safari} Mobile/15E148 Safari/604.1`;
}
