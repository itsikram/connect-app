// App lock: when it's on (Settings → Account), Connect asks for the phone's
// own lock (Face ID, fingerprint, PIN) when it opens and when it comes back
// after a while in the background. Off by default.
//
// Calls are never blocked: while the screen of a call shows, the lock steps
// aside. It comes back once the call ends or is made small, with a way back to
// the call: otherwise calling a locked phone would open it.
import React, { useCallback, useContext, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  AppState,
  BackHandler,
  DeviceEventEmitter,
  Keyboard,
  Modal,
  NativeModules,
  Platform,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import Icon from 'react-native-vector-icons/MaterialIcons';
import { AuthContext } from '../contexts/AuthContext';
import { useCallMinimize } from '../contexts/CallMinimizeContext';
import { getAppLockEnabled, subscribeAppLock } from '../lib/appLockSettings';
import { setAppLockDecided, setAppLockShown } from '../lib/appLockState';
import { isCallBusy } from '../lib/callSession';
import {
  authenticateWithDevice,
  dismissDevicePrompt,
  passedDeviceLockWithin,
} from '../lib/deviceSecurity';

// Coming back sooner than this (e.g. from the share sheet, a photo picker or
// the unlock prompt itself) doesn't lock again.
export const APP_LOCK_GRACE_MS = 30 * 1000;
// Android's PIN screen can count as leaving the app. Coming back from it,
// having just passed it, must not lock again.
const JUST_UNLOCKED_MS = 5 * 1000;

export default function AppLock() {
  const auth: any = useContext(AuthContext);
  const signedIn = Boolean(auth?.user);
  const [enabled, setEnabled] = useState<boolean | null>(null);
  const [locked, setLocked] = useState(false);
  // How often it was put up: a new number reports the decision to the rest.
  const [lockCount, setLockCount] = useState(0);
  const [inCall, setInCall] = useState(isCallBusy);
  const { minimizedCalls, restoreCall } = useCallMinimize();
  const smallCall = minimizedCalls[0];
  const [unlocking, setUnlocking] = useState(false);
  const [error, setError] = useState('');
  const unlockingRef = useRef(false);
  const backgroundAt = useRef<number | null>(null);
  const lockedOnce = useRef(false);
  const guarded = useRef(false);
  guarded.current = Boolean(enabled && signedIn);
  const lock = useCallback(() => {
    setLocked(true);
    setLockCount(count => count + 1);
  }, []);

  useEffect(() => {
    let alive = true;
    getAppLockEnabled().then(value => {
      if (alive) setEnabled(value);
    });
    const unsubscribe = subscribeAppLock(value => {
      setEnabled(value);
      // Changed in Settings, after an unlock: don't lock the screen the user
      // is on.
      lockedOnce.current = true;
      setLocked(false);
    });
    return () => {
      alive = false;
      unsubscribe();
    };
  }, []);

  // Android's list of recent apps shows no picture of the last chat.
  const hidden = Boolean(enabled && signedIn);
  useEffect(() => {
    if (Platform.OS === 'android') NativeModules.DirectUnlock?.hideInRecents?.(hidden);
  }, [hidden]);

  // Lock once on start (cold open) when it's on and someone is signed in.
  // Someone who just signed in has already proved who they are.
  const authLoading = Boolean(auth?.isInitializing);
  // Switching accounts starts the app's code again; whoever did it from inside
  // the app was already past this lock.
  const justSwitched = Boolean(auth?.switchNotice?.unlocked);
  useEffect(() => {
    if ((!authLoading && !signedIn) || justSwitched) lockedOnce.current = true;
  }, [authLoading, signedIn, justSwitched]);

  useEffect(() => {
    if (enabled && signedIn && !lockedOnce.current) {
      lockedOnce.current = true;
      lock();
    } else if (enabled !== null && !authLoading) {
      setAppLockDecided(true);
    }
    if (!signedIn) setLocked(false);
  }, [enabled, signedIn, authLoading, lock]);

  useEffect(() => {
    const sub = AppState.addEventListener('change', async state => {
      if (state === 'background') {
        if (backgroundAt.current == null) backgroundAt.current = Date.now();
        setAppLockDecided(false);
        return;
      }
      if (state !== 'active') return;
      const since = backgroundAt.current;
      backgroundAt.current = null;
      const away = since != null && Date.now() - since >= APP_LOCK_GRACE_MS;
      if (away && guarded.current && !(await passedDeviceLockWithin(JUST_UNLOCKED_MS)) && guarded.current) {
        lock();
      } else if (backgroundAt.current == null) {
        // Unless it was left again meanwhile.
        setAppLockDecided(true);
      }
    });
    return () => sub.remove();
  }, [lock]);

  useEffect(() => {
    const sub = DeviceEventEmitter.addListener(
      'communication-session-active',
      (active: boolean) => {
        setInCall(Boolean(active));
        // Our prompt must not cover the call screen.
        if (active && unlockingRef.current) dismissDevicePrompt();
      },
    );
    return () => sub.remove();
  }, []);

  const show = Boolean(enabled && signedIn && locked && (!inCall || smallCall));

  const unlock = useCallback(async () => {
    if (unlockingRef.current) return;
    unlockingRef.current = true;
    setUnlocking(true);
    setError('');
    try {
      const result = await authenticateWithDevice('Unlock Connect');
      // The phone's screen lock was removed since: there is nothing left to
      // ask for, and staying locked would shut its owner out for good.
      if (result.ok || result.reason === 'no_lock') setLocked(false);
      else if (result.reason !== 'cancelled') setError(result.message || "Couldn't unlock");
    } finally {
      unlockingRef.current = false;
      setUnlocking(false);
    }
  }, []);

  useEffect(() => {
    setAppLockShown(show);
    if (!show) return undefined;
    Keyboard.dismiss();
    // Ask straight away when the lock appears (and the app is in front).
    if (AppState.currentState === 'active') void unlock();
    return () => setAppLockShown(false);
  }, [show, unlock]);

  // After the effect above, so nothing sees "decided" before "shown". During a
  // call the lock comes later; until then it is not decided.
  useEffect(() => {
    if (lockCount && show) setAppLockDecided(true);
  }, [lockCount, show]);

  if (!show) return null;

  const screen = (
    <View style={styles.overlay} accessibilityViewIsModal>
      <View style={styles.badge}>
        <Icon name="lock" size={36} color="#9be6f6" />
      </View>
      <Text style={styles.title}>Connect is locked</Text>
      <Text style={styles.body}>
        Use your fingerprint, face or your phone's PIN to continue.
      </Text>
      {error ? <Text style={styles.error}>{error}</Text> : null}
      <TouchableOpacity
        style={styles.button}
        onPress={unlock}
        disabled={unlocking}
        accessibilityRole="button"
        accessibilityLabel="Unlock Connect"
      >
        {unlocking ? (
          <ActivityIndicator color="#0b1220" />
        ) : (
          <Text style={styles.buttonText}>Unlock</Text>
        )}
      </TouchableOpacity>
      {smallCall ? (
        <TouchableOpacity
          style={styles.callButton}
          onPress={() => {
            if (unlockingRef.current) dismissDevicePrompt();
            restoreCall(smallCall.id);
          }}
          accessibilityRole="button"
        >
          <Text style={styles.callButtonText}>Back to the call</Text>
        </TouchableOpacity>
      ) : null}
    </View>
  );

  // Android: a window of its own, so it also covers sheets and dialogs that
  // were left open, and Back leaves the app instead of moving the screens
  // behind the lock. iOS can't present a second modal over an open one (and it
  // would hold up the call screen, also a modal), so there it stays a view.
  if (Platform.OS === 'android') {
    return (
      <Modal
        visible
        transparent
        animationType="none"
        statusBarTranslucent
        navigationBarTranslucent
        onRequestClose={() => BackHandler.exitApp()}
      >
        {screen}
      </Modal>
    );
  }
  return screen;
}

const styles = StyleSheet.create({
  overlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    zIndex: 10000,
    elevation: 10000,
    backgroundColor: '#0b1220',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  badge: {
    width: 76,
    height: 76,
    borderRadius: 38,
    backgroundColor: 'rgba(18,200,234,0.14)',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 18,
  },
  title: { color: '#f2f6f8', fontSize: 20, fontWeight: '700' },
  body: {
    color: 'rgba(242,246,248,0.7)',
    fontSize: 14,
    textAlign: 'center',
    marginTop: 8,
    maxWidth: 300,
  },
  error: { color: '#fca5a5', fontSize: 13, marginTop: 12, textAlign: 'center' },
  button: {
    marginTop: 24,
    minWidth: 160,
    paddingVertical: 12,
    paddingHorizontal: 24,
    borderRadius: 999,
    backgroundColor: '#12c8ea',
    alignItems: 'center',
  },
  buttonText: { color: '#0b1220', fontSize: 15, fontWeight: '800' },
  callButton: { marginTop: 12, paddingVertical: 12, paddingHorizontal: 24 },
  callButtonText: { color: '#9be6f6', fontSize: 15, fontWeight: '700' },
});
