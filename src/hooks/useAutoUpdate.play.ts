// Google Play updates the app: it may not download or install anything itself.
import type { AppUpdateState } from './useAutoUpdate';

type Original = typeof import('./useAutoUpdate');

const IDLE: AppUpdateState = {
  visible: false,
  phase: 'available',
  progress: 0,
  downloading: false,
  ready: false,
  silent: false,
  version: '',
  check: 'idle',
  latestVersion: '',
  lastCheckedAt: 0,
  error: '',
  prefs: { autoUpdate: false, wifiOnly: true },
};
const nothing = () => {};

export const useAppUpdateState: Original['useAppUpdateState'] = () => IDLE;
export const checkForUpdatesNow: Original['checkForUpdatesNow'] = async () => {};
export const updateNow: Original['updateNow'] = async () => {};
export const setUpdatePrefs: Original['setUpdatePrefs'] = async () => {};
export const allowUpdateInstalls: Original['allowUpdateInstalls'] = nothing;
export const useAutoUpdate: Original['useAutoUpdate'] = () => ({
  visible: false,
  phase: IDLE.phase,
  progress: 0,
  version: '',
  error: '',
  dismiss: nothing,
  allowInstalls: nothing,
  retry: updateNow,
  update: updateNow,
});
