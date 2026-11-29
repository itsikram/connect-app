// App lock: when it's on (Settings → Account), Connect asks for the phone's
// own lock (Face ID, fingerprint, PIN) when it opens and when it comes back
// after a while in the background. Off by default.
//
// Calls are never blocked: while a call rings or is in progress the lock
// steps aside, and comes back once the call ends.
import React, { useCallback, useContext, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  AppState,
  DeviceEventEmitter,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import Icon from 'react-native-vector-icons/MaterialIcons';
import { AuthContext } from '../contexts/AuthContext';
import { getAppLockEnabled, subscribeAppLock } from '../lib/appLockSettings';
import { isCallBusy } from '../lib/callSession';
import { requireDeviceUnlock } from '../lib/deviceUnlock';

// Coming back sooner than this (e.g. from the share sheet, a photo picker or
// the unlock prompt itself) doesn't lock again.
export const APP_LOCK_GRACE_MS = 30 * 1000;

export default function AppLock() {
  const auth: any = useContext(AuthContext);
  const signedIn = Boolean(auth?.user);
  const [enabled, setEnabled] = useState<boolean | null>(null);
  const [locked, setLocked] = useState(false);
  const [inCall, setInCall] = useState(isCallBusy());
  const [unlocking, setUnlocking] = useState(false);
  const [error, setError] = useState('');
  const backgroundAt = useRef<number | null>(null);
  const lockedOnce = useRef(false);

  useEffect(() => {
    let alive = true;
    getAppLockEnabled().then(value => {
      if (alive) setEnabled(value);
    });
    const unsubscribe = subscribeAppLock(value => {
      setEnabled(value);
      // Turning it on in Settings doesn't lock the screen the user is on.
      if (!value) setLocked(false);
    });
    return () => {
      alive = false;
      unsubscribe();
    };
  }, []);

  // Lock once on start (cold open) when it's on and someone is signed in.
  // Someone who just signed in has already proved who they are.
  const authLoading = Boolean(auth?.isInitializing);
  useEffect(() => {
    if (!authLoading && !signedIn) lockedOnce.current = true;
  }, [authLoading, signedIn]);

  useEffect(() => {
    if (enabled && signedIn && !lockedOnce.current) {
      lockedOnce.current = true;
      setLocked(true);
    }
    if (!signedIn) setLocked(false);
  }, [enabled, signedIn]);

  useEffect(() => {
    const sub = AppState.addEventListener('change', state => {
      if (state === 'background') {
        if (backgroundAt.current == null) backgroundAt.current = Date.now();
        return;
      }
      if (state !== 'active') return;
      const since = backgroundAt.current;
      backgroundAt.current = null;
      if (since != null && Date.now() - since >= APP_LOCK_GRACE_MS) {
        setLocked(true);
      }
    });
    return () => sub.remove();
  }, []);

  useEffect(() => {
    const sub = DeviceEventEmitter.addListener(
      'communication-session-active',
      (active: boolean) => setInCall(Boolean(active)),
    );
    return () => sub.remove();
  }, []);

  const show = Boolean(enabled && signedIn && locked && !inCall);

  const unlock = useCallback(async () => {
    setUnlocking(true);
    setError('');
    try {
      await requireDeviceUnlock('Unlock Connect');
      setLocked(false);
    } catch (e: any) {
      if (e?.code !== 'cancelled') setError(e?.message || "Couldn't unlock");
    } finally {
      setUnlocking(false);
    }
  }, []);

  // Ask straight away when the lock appears (and the app is in front).
  useEffect(() => {
    if (show && AppState.currentState === 'active') void unlock();
  }, [show, unlock]);

  if (!show) return null;

  return (
    <View style={styles.overlay} accessibilityViewIsModal>
      <View style={styles.badge}>
        <Icon name="lock" size={36} color="#67e8f9" />
      </View>
      <Text style={styles.title}>Connect is locked</Text>
      <Text style={styles.body}>
        Use Face ID, your fingerprint or your phone's PIN to continue.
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
    </View>
  );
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
    backgroundColor: 'rgba(0,212,255,0.14)',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 18,
  },
  title: { color: '#f1f5f9', fontSize: 20, fontWeight: '700' },
  body: {
    color: 'rgba(241,245,249,0.7)',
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
    backgroundColor: '#22d3ee',
    alignItems: 'center',
  },
  buttonText: { color: '#0b1220', fontSize: 15, fontWeight: '800' },
});
