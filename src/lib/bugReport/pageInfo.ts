import { Appearance, Dimensions, Platform } from 'react-native';
import NetInfo from '@react-native-community/netinfo';
import { getAppInfo } from '../appUpdate';
import { navigationRef } from '../navigationService';

/* What a report says about the page and the phone, and the last errors. */

const MAX_ERRORS = 5;
const ERROR_AGE_MS = 5 * 60 * 1000;
let errors: Array<{ line: string; at: number }> = [];
let watching = false;

// Addresses can carry tokens after the "?".
const withoutQuery = (value: string) => value.replace(/(https?:\/\/[^\s?#]+|\/[^\s?#]*)[?#][^\s]*/g, '$1');

export function noteError(text: unknown): void {
  const line = withoutQuery(String(text || '')).replace(/\s+/g, ' ').trim().slice(0, 220);
  if (!line) return;
  errors = [...errors.filter(entry => entry.line !== line), { line, at: Date.now() }].slice(-MAX_ERRORS);
}

export const recentErrors = (now = Date.now()) =>
  errors.filter(entry => now - entry.at < ERROR_AGE_MS).map(entry => entry.line);

type Api = { interceptors: { response: { use(ok: undefined, failed: (error: any) => Promise<never>): unknown } } };

/** Remembers faults of the app while the bug button is on. */
export function watchErrors(api: Api): void {
  if (watching) return;
  watching = true;
  const utils = (globalThis as any).ErrorUtils;
  const before = utils?.getGlobalHandler?.();
  utils?.setGlobalHandler?.((error: any, fatal?: boolean) => {
    noteError(`${fatal ? 'Crash: ' : ''}${error?.message || error}`);
    before?.(error, fatal);
  });
  api.interceptors.response.use(undefined, error => {
    if (error?.code !== 'ERR_CANCELED') {
      const method = String(error?.config?.method || 'get').toUpperCase();
      noteError(`${method} ${error?.config?.url || ''}: ${error?.response?.status || error?.message || 'failed'}`);
    }
    return Promise.reject(error);
  });
}

/** "Menu > Tasks": the names the screens have in App.tsx, without what they show. */
export function pageName(): string {
  if (!navigationRef.isReady()) return 'start of the app';
  const names: string[] = [];
  let level: any = navigationRef.getRootState();
  while (level?.routes?.length) {
    const route = level.routes[level.index ?? level.routes.length - 1];
    if (names[names.length - 1] !== route.name) names.push(route.name);
    level = route.state;
  }
  return names.join(' > ') || 'start of the app';
}

const phone = () => {
  const constants = Platform.constants as any;
  return Platform.OS === 'android'
    ? [`Android ${constants?.Release || Platform.Version}`, `${constants?.Brand || ''} ${constants?.Model || ''}`.trim()]
    : [`iPhone/iPad iOS ${Platform.Version}`];
};

export async function pageInfo() {
  const page = pageName();
  const found = recentErrors();
  const { width, height } = Dimensions.get('window');
  const [info, net] = await Promise.all([
    getAppInfo().catch(() => null),
    NetInfo.fetch().catch(() => null),
  ]);
  const version = info?.versionName || require('../../../app.json').expo.version;
  const scheme = Appearance.getColorScheme();
  return {
    platform: 'App',
    page,
    device: [
      `Connect ${version}${info?.versionCode ? ` (${info.versionCode})` : ''}`,
      ...phone(),
      `window ${Math.round(width)}x${Math.round(height)}`,
      scheme ? `phone in ${scheme} mode` : '',
      net?.isConnected === false ? 'offline' : '',
    ]
      .filter(Boolean)
      .join(', '),
    errors: found,
  };
}
