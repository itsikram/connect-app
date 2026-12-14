import * as React from 'react';
import { AppState } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import NetInfo from '@react-native-community/netinfo';
import api from '../lib/api';
import { resolveApiBaseUrl } from '../lib/serverUrl';
import {
  getRemoteConfig,
  setRemoteConfig,
  subscribeRemoteConfig,
  type ConnectRemoteConfig,
} from '../lib/remoteConfig';
import {
  addProgressListener,
  addStatusListener,
  canInstallPackages,
  compareVersions,
  configureAutoUpdate,
  describeUpdateError,
  downloadAndInstall,
  downloadInBackground,
  getInstalledVersion,
  getUpdateStatus,
  isAppUpdateSupported,
  openInstallPermissionSettings,
} from '../lib/appUpdate';

export type UpdatePhase =
  | 'available'
  | 'permission'
  /** Downloaded; Android needs the user's OK to install it. */
  | 'ready'
  | 'downloading'
  | 'installing'
  | 'failed';

export type UpdateCheck = 'idle' | 'checking' | 'up_to_date' | 'available' | 'error';

export type UpdatePrefs = {
  /** Download and install by itself, also while the app is closed; when off, ask before updating. */
  autoUpdate: boolean;
  /** Only download automatically on Wi-Fi (or ethernet). */
  wifiOnly: boolean;
};

export type AppUpdateState = {
  /** Update dialog. */
  visible: boolean;
  phase: UpdatePhase;
  progress: number;
  /** A download is running, with the dialog or quietly. */
  downloading: boolean;
  /** Downloaded and waiting to be installed. */
  ready: boolean;
  /** Android installs updates without a tap, once the user left the app. */
  silent: boolean;
  /** Version being offered or installed. */
  version: string;
  check: UpdateCheck;
  /** Admin's App Version; empty until the server answered. */
  latestVersion: string;
  /** When the server was last asked (ms), 0 when never. */
  lastCheckedAt: number;
  /** Plain-language reason of the last failure. */
  error: string;
  prefs: UpdatePrefs;
};

type Target = { version: string; apkUrl: string };

// Re-check admin's latest version at most this often when the app resumes.
const CHECK_INTERVAL_MS = 30 * 60 * 1000;
// Automatic attempts (downloads and prompts) per version per day,
// so a broken APK or a cancelled install does not nag on every launch.
const MAX_ATTEMPTS_PER_DAY = 3;
const ATTEMPTS_KEY = 'appUpdate.attempts';
// APK link that turned out not to be newer than the installed build.
const SKIPPED_KEY = 'appUpdate.skipped';
const PREFS_KEY = 'appUpdate.prefs';

const DEFAULT_PREFS: UpdatePrefs = { autoUpdate: true, wifiOnly: false };

const today = (): string => new Date().toISOString().slice(0, 10);

async function takeAttempt(version: string): Promise<boolean> {
  try {
    const stored = JSON.parse((await AsyncStorage.getItem(ATTEMPTS_KEY)) || '{}');
    const count =
      stored.date === today() && stored.version === version ? stored.count || 0 : 0;
    if (count >= MAX_ATTEMPTS_PER_DAY) return false;
    await AsyncStorage.setItem(
      ATTEMPTS_KEY,
      JSON.stringify({ date: today(), version, count: count + 1 }),
    );
    return true;
  } catch (_) {
    return true;
  }
}

const skipKey = ({ version, apkUrl }: Target) => `${version}|${apkUrl}`;

async function isSkipped(target: Target): Promise<boolean> {
  try {
    return (await AsyncStorage.getItem(SKIPPED_KEY)) === skipKey(target);
  } catch (_) {
    return false;
  }
}

async function isOnWifi(): Promise<boolean> {
  try {
    const net = await NetInfo.fetch();
    return net.type === 'wifi' || net.type === 'ethernet';
  } catch (_) {
    return true;
  }
}

// One shared update state, so the update dialog (App.tsx) and the About
// screen show and drive the same download.
let state: AppUpdateState = {
  visible: false,
  phase: 'downloading',
  progress: 0,
  downloading: false,
  ready: false,
  silent: false,
  version: '',
  check: 'idle',
  latestVersion: '',
  lastCheckedAt: 0,
  error: '',
  prefs: DEFAULT_PREFS,
};
const listeners = new Set<() => void>();

function setState(patch: Partial<AppUpdateState>) {
  state = { ...state, ...patch };
  listeners.forEach(listener => listener());
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};
const getState = () => state;

let target: Target | null = null;
let busy = false;
let lastCheck = 0;
let awaitingPermission = false;
// The user asked for this update, so install it right after the permission.
let installAfterPermission = false;

const prefsReady: Promise<void> = AsyncStorage.getItem(PREFS_KEY)
  .then(raw => {
    if (raw) setState({ prefs: { ...DEFAULT_PREFS, ...JSON.parse(raw) } });
  })
  .catch(() => {});

/** Whether the downloaded APK is still there after a failed install. */
async function refreshReady() {
  try {
    const { readyVersion } = await getUpdateStatus();
    setState({ ready: !!target && readyVersion === target.version });
  } catch (_) {}
}

async function startDownload() {
  if (!target || busy) return;
  const current = target;
  busy = true;
  setState({
    phase: state.ready ? 'installing' : 'downloading',
    progress: state.progress < 1 ? state.progress : 0,
    downloading: !state.ready,
    visible: true,
    error: '',
  });
  try {
    await downloadAndInstall(current.apkUrl, current.version);
    setState({ phase: 'installing', ready: true });
  } catch (e: any) {
    if (e?.code === 'not_newer') {
      // Admin's version is ahead of the APK it links to: wait for a new link.
      console.warn('App update skipped:', e?.message);
      AsyncStorage.setItem(SKIPPED_KEY, skipKey(current)).catch(() => {});
      target = null;
      setState({ visible: false, check: 'up_to_date' });
    } else {
      console.warn('App update failed:', e?.message);
      setState({ phase: 'failed', error: describeUpdateError(e?.message) });
      refreshReady();
    }
  } finally {
    busy = false;
    setState({ downloading: false });
  }
}

/** Passes the settings to Android's own check, which runs while the app is closed. */
async function configureNative() {
  try {
    await prefsReady;
    const { autoUpdate, wifiOnly } = state.prefs;
    await configureAutoUpdate(await resolveApiBaseUrl(), autoUpdate, wifiOnly);
  } catch (e: any) {
    console.warn('Automatic updates could not be set up:', e?.message);
  }
}

/** Automatic update: download quietly, and only ask when Android needs the user. */
async function updateByItself(current: Target) {
  const status = await getUpdateStatus();
  const ready = status.readyVersion === current.version;
  setState({ ready, silent: status.silent });

  if (status.refused === skipKey(current)) {
    if (status.refusedReason === 'not_newer') {
      // Admin's version is ahead of the APK it links to: wait for a new link.
      target = null;
      setState({ visible: false, check: 'up_to_date' });
      return;
    }
    const error = describeUpdateError(status.refusedReason || undefined);
    setState({ error, phase: 'failed' });
    if (await takeAttempt(current.version)) setState({ visible: true });
    return;
  }

  if (!ready) {
    await configureNative();
    await downloadInBackground();
  }
  if (!(await canInstallPackages())) {
    // One-time "Install unknown apps" permission for Connect.
    if (!state.visible && (await takeAttempt(current.version))) {
      setState({ phase: 'permission', visible: true });
    }
    return;
  }
  // Without a tap: Android installs it once the user left the app.
  if (ready && !status.silent && !state.visible && (await takeAttempt(current.version))) {
    setState({ phase: 'ready', visible: true });
  }
}

async function evaluateConfig(cfg: ConnectRemoteConfig | null) {
  const latest = String(cfg?.appVersion || '').trim();
  const apkUrl = String(cfg?.apkUrl || '').trim();
  if (busy) return;
  setState({ latestVersion: latest });
  try {
    await prefsReady;
    const installed = await getInstalledVersion();
    const candidate = { version: latest, apkUrl };
    if (
      !latest ||
      !apkUrl ||
      compareVersions(latest, installed) <= 0 ||
      (await isSkipped(candidate))
    ) {
      target = null;
      setState({ check: 'up_to_date', ready: false });
      return;
    }
    target = candidate;
    setState({ check: 'available', version: latest });

    const { autoUpdate, wifiOnly } = state.prefs;
    if (!autoUpdate) {
      if (!state.visible && (await takeAttempt(latest))) {
        setState({ phase: 'available', visible: true });
      }
      return;
    }
    if (wifiOnly && !(await isOnWifi())) {
      const { readyVersion } = await getUpdateStatus();
      if (readyVersion !== latest) return; // nothing to install yet
    }
    await updateByItself(candidate);
  } catch (e: any) {
    console.warn('App update check failed:', e);
    setState({ check: 'error', error: describeUpdateError(e?.message) });
  }
}

// The remote-config listener and a manual check can ask for the same config
// at once; share one evaluation instead of counting two attempts.
let evaluation: { cfg: ConnectRemoteConfig | null; promise: Promise<void> } | null = null;

function evaluate(cfg: ConnectRemoteConfig | null): Promise<void> {
  if (evaluation && evaluation.cfg === cfg) return evaluation.promise;
  const promise = evaluateConfig(cfg).finally(() => {
    if (evaluation?.promise === promise) evaluation = null;
  });
  evaluation = { cfg, promise };
  return promise;
}

async function fetchConfig(force: boolean) {
  if (!force && Date.now() - lastCheck < CHECK_INTERVAL_MS) return;
  lastCheck = Date.now();
  if (force) setState({ check: 'checking', error: '' });
  try {
    const res = await api.get('/connect/');
    setState({ lastCheckedAt: Date.now() });
    if (res?.data && typeof res.data === 'object') {
      setRemoteConfig(res.data);
      await evaluate(getRemoteConfig());
    } else if (force) {
      setState({ check: 'up_to_date' });
    }
  } catch (_) {
    lastCheck = 0;
    if (force) {
      setState({
        check: 'error',
        error: 'Could not reach the server. Check your internet connection.',
      });
    }
  }
}

/** "Check for updates" on the About screen. */
export const checkForUpdatesNow = (): Promise<void> => fetchConfig(true);

/** "Update now": installs the available update regardless of the preferences. */
export async function updateNow(): Promise<void> {
  if (!target || busy) return;
  try {
    if (!(await canInstallPackages())) {
      installAfterPermission = true;
      setState({ phase: 'permission', visible: true });
      return;
    }
  } catch (_) {}
  startDownload();
}

export function allowUpdateInstalls() {
  awaitingPermission = true;
  openInstallPermissionSettings().catch(() => {
    awaitingPermission = false;
  });
}

export async function setUpdatePrefs(patch: Partial<UpdatePrefs>) {
  await prefsReady;
  const prefs = { ...state.prefs, ...patch };
  setState({ prefs });
  AsyncStorage.setItem(PREFS_KEY, JSON.stringify(prefs)).catch(() => {});
  await configureNative();
  // Turned automatic updates on, or allowed mobile data: act on it now.
  if (patch.autoUpdate === true || patch.wifiOnly === false) {
    evaluate(getRemoteConfig());
  }
}

export const getAppUpdateState = getState;

export function useAppUpdateState(): AppUpdateState {
  return React.useSyncExternalStore(subscribe, getState, getState);
}

const dismiss = () => {
  installAfterPermission = false;
  setState({ visible: false });
};

/** Back from the "Install unknown apps" screen. */
async function continueAfterPermission() {
  awaitingPermission = false;
  const installNow = installAfterPermission;
  installAfterPermission = false;
  try {
    if (!(await canInstallPackages())) return;
    if (installNow) {
      startDownload();
      return;
    }
    setState({ visible: false });
    await evaluate(getRemoteConfig());
  } catch (_) {}
}

/**
 * Android auto-update: when admin's App Version is higher than the installed
 * versionName, downloads the admin's APK URL and installs it. Android does the
 * same by itself while the app is closed (AppUpdateJobService). Mount once (App).
 */
export function useAutoUpdate() {
  const current = useAppUpdateState();

  React.useEffect(() => {
    if (!isAppUpdateSupported()) return;
    configureNative();
    const initial = getRemoteConfig();
    if (initial) evaluate(initial);
    const unsubscribeConfig = subscribeRemoteConfig(evaluate);
    const removeProgress = addProgressListener(progress =>
      setState({ progress, downloading: progress < 1 }),
    );
    const removeStatus = addStatusListener((status, message, code) => {
      if (status === 'failed') {
        setState({ phase: 'failed', error: describeUpdateError(message, code) });
        refreshReady();
      } else if (status === 'success') {
        setState({ visible: false });
      } else if (status === 'paused') {
        setState({ downloading: busy });
      } else if (status === 'ready' || status === 'refused') {
        setState({ downloading: busy });
        // Android's check may have found a newer version than this screen knows.
        lastCheck = 0;
        fetchConfig(false);
      } else {
        setState({ phase: 'installing' });
      }
    });
    // Waiting for Wi-Fi: start once the phone joins one.
    const removeNetInfo = NetInfo.addEventListener(net => {
      if (
        state.check === 'available' &&
        state.prefs.wifiOnly &&
        (net.type === 'wifi' || net.type === 'ethernet')
      ) {
        evaluate(getRemoteConfig());
      }
    });

    fetchConfig(false);
    const appStateSub = AppState.addEventListener('change', appState => {
      if (appState !== 'active') return;
      if (awaitingPermission) {
        continueAfterPermission();
        return;
      }
      fetchConfig(false);
    });

    return () => {
      unsubscribeConfig();
      removeProgress();
      removeStatus();
      removeNetInfo();
      appStateSub.remove();
    };
  }, []);

  return {
    visible: current.visible,
    phase: current.phase,
    progress: current.progress,
    version: current.version,
    error: current.error,
    dismiss,
    allowInstalls: allowUpdateInstalls,
    retry: startDownload,
    update: updateNow,
  };
}
