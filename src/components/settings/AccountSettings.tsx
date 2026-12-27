import React, { useContext, useEffect, useRef, useState } from 'react';
import { AppState, StyleSheet, Text, View } from 'react-native';
import { glassAlert } from '../glass/GlassAlert';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useSelector, useDispatch } from 'react-redux';
import { RootState } from '../../store';
import { updateProfileField } from '../../reducers/profileReducer';
import { AuthContext } from '../../contexts/AuthContext';
import { useTheme } from '../../contexts/ThemeContext';
import { useToast } from '../../contexts/ToastContext';
import api, { authAPI, clearTokenCache } from '../../lib/api';
import {
  SettingsButton,
  SettingsButtons,
  SettingsCard,
  SettingsRow,
  SettingsSwitchRow,
  SettingsTextRow,
} from './settingsUi';
import FaceCapture from '../FaceCapture';
import {
  authenticateWithDevice,
  confirmWithDeviceLock,
  explainDeviceAuthFailure,
  getDeviceSecurityStatus,
  openBiometricSetup,
  type DeviceSecurityStatus,
} from '../../lib/deviceSecurity';
import { setBiometricUnlockEnabled } from '../../lib/biometricSettings';
import { rememberSessionInUse } from '../../lib/accountVault';
import { rememberFaceDevice } from '../../lib/faceDevices';
import { registerTokenWithServer } from '../../lib/push';
import AccountsCard from './AccountsCard';
import { getAppLockEnabled, setAppLockEnabled, subscribeAppLock } from '../../lib/appLockSettings';

const getProfileEmail = (profile: any) => {
  const user = profile?.user;
  if (!user || typeof user === 'string') return '';
  return user.email || '';
};

const isValidEmail = (email: string) =>
  /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(email || '').trim());

const MIN_PASSWORD_LENGTH = 6;
const EMPTY_PASSWORDS = { currentPassword: '', newPassword: '', confirmPassword: '' };
// The server wants to see the owner before it changes the email or deletes the
// account: the password, or a sign-in a few minutes ago.
const OWNER_TIP =
  "Shows that it's you. If you sign in with Google and never made a password, leave this empty.";

const AccountSettings = () => {
  const { colors: themeColors } = useTheme();
  const { showSuccess, showError } = useToast();
  const dispatch = useDispatch();
  const {
    logout,
    user,
    updateUser,
    deviceLoginAccount,
    enableDeviceLogin,
    disableDeviceLogin,
  } = useContext(AuthContext);
  const [deviceStatus, setDeviceStatus] = useState<DeviceSecurityStatus | null>(null);
  const [isTogglingDevice, setIsTogglingDevice] = useState(false);
  const myUserId = String((user as any)?.user_id || (user as any)?._id || '');
  const deviceLoginOn = Boolean(
    deviceLoginAccount && myUserId && deviceLoginAccount.userId === myUserId,
  );

  useEffect(() => {
    let alive = true;
    const refresh = () =>
      getDeviceSecurityStatus().then((status) => {
        if (alive) setDeviceStatus(status);
      });
    refresh();
    // Back from the phone's settings, where a fingerprint may have been added.
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') refresh();
    });
    return () => {
      alive = false;
      sub.remove();
    };
  }, []);

  const [biometricsBusy, setBiometricsBusy] = useState(false);
  const biometricName = deviceStatus?.biometricName || 'fingerprint';

  const handleBiometricsToggle = async (value: boolean) => {
    if (biometricsBusy) return;
    setBiometricsBusy(true);
    try {
      // Asks the way Connect is set now: turning it on needs the PIN, so
      // nobody can let their own finger in on an unlocked phone.
      const unlock = await authenticateWithDevice(
        `Unlock to turn ${value ? 'on' : 'off'} ${biometricName} unlock`,
      );
      if (!unlock.ok) {
        explainDeviceAuthFailure(`Unlock with ${biometricName}`, unlock);
        return;
      }
      await setBiometricUnlockEnabled(value);
      setDeviceStatus(await getDeviceSecurityStatus());
      showSuccess(
        value
          ? `Connect now unlocks with your ${biometricName}`
          : "Connect now asks for this phone's PIN, pattern or password",
      );
    } catch {
      showError("Couldn't save this setting");
    } finally {
      setBiometricsBusy(false);
    }
  };

  const handleToggleDeviceLogin = async () => {
    if (isTogglingDevice) return;
    setIsTogglingDevice(true);
    try {
      if (deviceLoginOn) {
        await disableDeviceLogin();
        showSuccess('Device sign-in turned off on this phone');
        return;
      }
      const result = await enableDeviceLogin();
      if (result.success) {
        showSuccess(`You can now sign in with your ${(deviceStatus?.label || 'screen lock').toLowerCase()}`);
      } else if (result.unlock && !result.unlock.ok) {
        explainDeviceAuthFailure('Device sign-in', result.unlock);
      } else {
        showError(result.error || "Couldn't turn on device sign-in");
      }
    } finally {
      setIsTogglingDevice(false);
    }
  };

  const [appLockOn, setAppLockOn] = useState(false);
  const [appLockBusy, setAppLockBusy] = useState(false);
  useEffect(() => {
    let alive = true;
    getAppLockEnabled().then((value) => {
      if (alive) setAppLockOn(value);
    });
    const unsubscribe = subscribeAppLock(setAppLockOn);
    return () => {
      alive = false;
      unsubscribe();
    };
  }, []);

  const handleAppLockToggle = async (value: boolean) => {
    if (appLockBusy) return;
    setAppLockBusy(true);
    try {
      const unlock = await authenticateWithDevice(
        value ? 'Unlock to turn on app lock' : 'Unlock to turn off app lock',
      );
      // Without a screen lock there is nothing to lock the app with, but it
      // can still be turned off.
      if (!unlock.ok && (value || unlock.reason !== 'no_lock')) {
        explainDeviceAuthFailure('App lock', unlock);
        return;
      }
      await setAppLockEnabled(value);
      showSuccess(value ? 'App lock is on' : 'App lock is off');
    } catch {
      showError("Couldn't save the app lock setting");
    } finally {
      setAppLockBusy(false);
    }
  };

  const toggleFaceCapture = async () => {
    if (showFaceCapture) {
      setShowFaceCapture(false);
      return;
    }
    if (await confirmWithDeviceLock('Unlock to change face login', 'Face login')) {
      setShowFaceCapture(true);
    }
  };

  const currentProfile = useSelector((state: RootState) => state.profile);
  const currentEmail = getProfileEmail(currentProfile);
  const emailFetchAttempted = useRef(false);

  const [email, setEmail] = useState('');
  const [passwords, setPasswords] = useState(EMPTY_PASSWORDS);
  const [showPasswords, setShowPasswords] = useState(false);
  const [editing, setEditing] = useState<'email' | 'password' | 'delete' | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [isRegisteringFace, setIsRegisteringFace] = useState(false);
  const [isRemovingFace, setIsRemovingFace] = useState(false);
  const [showFaceCapture, setShowFaceCapture] = useState(false);
  const [isFaceRegistered, setIsFaceRegistered] = useState(
    Boolean(
      (currentProfile?.user as any)?.faceLoginEnabled ||
        (user as any)?.faceLoginEnabled,
    ),
  );

  useEffect(() => {
    setIsFaceRegistered(
      Boolean(
        (currentProfile?.user as any)?.faceLoginEnabled ||
          (user as any)?.faceLoginEnabled,
      ),
    );
  }, [
    (currentProfile?.user as any)?.faceLoginEnabled,
    (user as any)?.faceLoginEnabled,
  ]);

  useEffect(() => {
    const profileId =
      currentProfile?._id ||
      (typeof (user as any)?.profile === 'string'
        ? (user as any).profile
        : (user as any)?.profile?._id);
    if (!profileId || emailFetchAttempted.current) return;
    emailFetchAttempted.current = true;

    let cancelled = false;
    (async () => {
      try {
        const res = await api.get('/profile', {
          params: { profileId, _ts: Date.now() },
        });
        if (!cancelled && res.data) {
          setIsFaceRegistered(
            Boolean(
              res.data?.user?.faceLoginEnabled ||
                (user as any)?.faceLoginEnabled,
            ),
          );
          dispatch(
            updateProfileField({
              field: 'user',
              value: {
                ...(typeof currentProfile.user === 'object' ? currentProfile.user : {}),
                ...(res.data?.user || {}),
              },
            })
          );
        }
      } catch (error) {
        console.error('Error loading account email:', error);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [
    currentEmail,
    currentProfile?._id,
    dispatch,
    (user as any)?.faceLoginEnabled,
    (user as any)?.profile,
  ]);

  const applyFaceLogin = async (faceLoginEnabled: boolean, faceDevice?: string) => {
    setIsFaceRegistered(faceLoginEnabled);
    await updateUser({ faceLoginEnabled });
    await rememberFaceDevice(myUserId, faceDevice);
    setShowFaceCapture(false);
    dispatch(updateProfileField({
      field: 'user',
      value: {
        ...(typeof currentProfile.user === 'object' ? currentProfile.user : {}),
        faceLoginEnabled,
      },
    }));
  };

  const handleFaceCapture = async (frames: string[]) => {
    setIsRegisteringFace(true);
    try {
      const { data } = await authAPI.faceRegister({ frames });
      await applyFaceLogin(true, data?.faceDevice);
      showSuccess('Face login registered successfully');
      return { success: true };
    } catch (error: any) {
      // Say what actually went wrong instead of blaming the capture.
      const status = error?.response?.status;
      const message =
        error?.response?.data?.message ||
        (!error?.response
          ? "Couldn't reach the server. Check your internet connection and try again."
          : `Face registration failed on the server (error ${status}). Please try again in a moment.`);
      const code = error?.response?.data?.code;
      // The camera panel shows blink / framing problems and retries them
      // itself; a toast on top of that is noise.
      if (code !== 'liveness_failed' && code !== 'no_face') showError(message);
      // Lets the camera panel show the reason and a retry in place.
      return { success: false, error: message, code };
    } finally {
      setIsRegisteringFace(false);
    }
  };

  const handleRemoveFace = async () => {
    if (isRemovingFace || isRegisteringFace) return;
    glassAlert('Remove face login', 'You can add it again later from this screen.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Remove',
        style: 'destructive',
        onPress: async () => {
          if (!(await confirmWithDeviceLock('Unlock to remove face login', 'Face login'))) return;
          setIsRemovingFace(true);
          try {
            await authAPI.faceRemove();
            await applyFaceLogin(false);
            showSuccess('Face login removed');
          } catch (error: any) {
            showError(error?.response?.data?.message || 'Could not remove face login');
          } finally {
            setIsRemovingFace(false);
          }
        },
      },
    ]);
  };

  const persistAuthPayload = async (payload: any, email?: string) => {
    if (!payload && !email) return;
    const stored = await AsyncStorage.getItem('user');
    const userData = stored ? JSON.parse(stored) : {};
    // Accounts were switched while the server was answering.
    if (payload?.user_id && userData.user_id && String(payload.user_id) !== String(userData.user_id)) return;
    const savedEmail = email || payload?.email || userData.email;
    const nextProfile =
      payload?.profile && typeof payload.profile === 'object' && payload.profile._id
        ? payload.profile
        : userData.profile;
    const profileWithEmail =
      nextProfile && typeof nextProfile === 'object' && savedEmail
        ? {
            ...nextProfile,
            user: {
              ...(typeof nextProfile.user === 'object' ? nextProfile.user : {}),
              email: savedEmail,
            },
          }
        : nextProfile;

    const nextUser = {
      ...userData,
      firstName: payload?.firstName ?? userData.firstName,
      surname: payload?.surname ?? userData.surname,
      user_id: payload?.user_id ?? userData.user_id,
      faceLoginEnabled:
        payload?.faceLoginEnabled ?? userData.faceLoginEnabled,
      profile: profileWithEmail,
      email: savedEmail,
    };
    const pairs: [string, string][] = [['user', JSON.stringify(nextUser)]];
    if (payload?.accessToken) {
      pairs.push(['authToken', payload.accessToken]);
      clearTokenCache();
    }
    await AsyncStorage.multiSet(pairs);
    await rememberSessionInUse();
  };

  const applyEmailToProfile = (email: string) => {
    dispatch(
      updateProfileField({
        field: 'user',
        value: {
          ...(typeof currentProfile?.user === 'object' ? currentProfile.user : {}),
          email,
        },
      })
    );
  };

  const edit = (what: 'email' | 'password' | 'delete' | null) => {
    setEmail(currentEmail);
    setPasswords(EMPTY_PASSWORDS);
    setShowPasswords(false);
    setEditing(what);
  };

  const saveEmail = async () => {
    const nextEmail = email.trim().toLowerCase();
    if (!isValidEmail(nextEmail)) {
      showError('Please enter a valid email address');
      return;
    }
    if (nextEmail === currentEmail.toLowerCase()) {
      edit(null);
      return;
    }
    setIsSaving(true);
    try {
      if (!(await confirmWithDeviceLock('Unlock to change your email', 'Change email'))) return;
      const response = await api.post('auth/changeEmail', {
        email: nextEmail,
        currentPassword: passwords.currentPassword,
      });
      const savedEmail = response.data?.email || nextEmail;
      await persistAuthPayload(response.data, savedEmail);
      applyEmailToProfile(savedEmail);
      edit(null);
      showSuccess('Email changed');
    } catch (error: any) {
      showError(error?.response?.data?.message || "Your email didn't change. Please try again.");
    } finally {
      setIsSaving(false);
    }
  };

  const savePassword = async () => {
    const { currentPassword, newPassword, confirmPassword } = passwords;
    if (!currentPassword || !newPassword || !confirmPassword) {
      showError('Please fill in all three boxes');
      return;
    }
    if (newPassword.length < MIN_PASSWORD_LENGTH) {
      showError(`Your new password needs at least ${MIN_PASSWORD_LENGTH} characters`);
      return;
    }
    if (newPassword !== confirmPassword) {
      showError('The two new passwords are not the same');
      return;
    }
    setIsSaving(true);
    try {
      if (!(await confirmWithDeviceLock('Unlock to change your password', 'Change password'))) return;
      // `pushAgain`: messages and calls stop on every phone, this one registers again.
      const response = await api.post('auth/changePass', { ...passwords, pushAgain: true });
      await persistAuthPayload(response.data);
      registerTokenWithServer().catch(() => {});
      const faceWasOn = isFaceRegistered;
      const faceIsOff = response.data?.faceLoginEnabled === false;
      if (faceIsOff) await applyFaceLogin(false);
      // The server ends device sign-in on every phone when the password
      // changes; set it up again on this one, which the user is holding.
      if (deviceLoginOn) {
        enableDeviceLogin({ alreadyUnlocked: true }).catch(() => {});
      }
      edit(null);
      showSuccess(
        faceWasOn && faceIsOff
          ? 'Password changed. Set up face login again if you want to keep using it.'
          : 'Password changed',
      );
    } catch (error: any) {
      showError(error?.response?.data?.message || "Your password didn't change. Please try again.");
    } finally {
      setIsSaving(false);
    }
  };

  const deleteAccount = async () => {
    if (!(await confirmWithDeviceLock('Unlock to delete your account', 'Delete account'))) return;
    setIsDeleting(true);
    try {
      const { status, data } = await api.post('auth/delete', {
        currentPassword: passwords.currentPassword,
      });
      if (status === 200) {
        showSuccess(data?.message || 'Account deleted');
        if (deviceLoginOn) await disableDeviceLogin();
        await logout();
      }
    } catch (error: any) {
      showError(error?.response?.data?.message || 'Failed to delete account');
    } finally {
      setIsDeleting(false);
    }
  };

  const faceBusy = isRegisteringFace || isRemovingFace;
  const lockName = (deviceStatus?.label || 'screen lock').toLowerCase();
  const noLock = "Set up a fingerprint, face, PIN or pattern in this phone's own settings first.";

  const passwordRow = (id: keyof typeof EMPTY_PASSWORDS, label: string, tip?: string) => (
    <SettingsTextRow
      label={label}
      tip={tip}
      value={passwords[id]}
      onChangeText={value => setPasswords(prev => ({ ...prev, [id]: value }))}
      secureTextEntry={!showPasswords}
      autoCapitalize="none"
      voiceEnabled={false}
    />
  );

  const formButtons = (title: string, onSave: () => Promise<void>) => (
    <SettingsButtons>
      <SettingsButton title="Cancel" onPress={() => edit(null)} disabled={isSaving} />
      <SettingsButton
        title={isSaving ? 'Saving…' : title}
        tone="primary"
        onPress={onSave}
        disabled={isSaving}
      />
    </SettingsButtons>
  );

  return (
    <>
      <AccountsCard />

      <SettingsCard title="Sign in">
        {editing === 'email' ? (
          <View>
            <SettingsTextRow
              label="New email"
              tip="You sign in with this address, and password resets go there."
              value={email}
              onChangeText={setEmail}
              keyboardType="email-address"
              autoCapitalize="none"
            />
            {passwordRow('currentPassword', 'Current password', OWNER_TIP)}
            {formButtons('Save email', saveEmail)}
          </View>
        ) : (
          <SettingsRow
            label="Email"
            tip="You sign in with this address, and password resets go there."
            note={currentEmail || 'Not set'}
          >
            <SettingsButton
              title="Change"
              accessibilityLabel="Change email"
              onPress={() => edit('email')}
            />
          </SettingsRow>
        )}

        {editing === 'password' ? (
          <View>
            {passwordRow('currentPassword', 'Current password')}
            {passwordRow(
              'newPassword',
              'New password',
              `At least ${MIN_PASSWORD_LENGTH} characters. A few words together are easy to remember and hard to guess.`,
            )}
            {passwordRow('confirmPassword', 'New password again')}
            <SettingsSwitchRow
              label="Show passwords"
              value={showPasswords}
              onValueChange={setShowPasswords}
            />
            {formButtons('Save password', savePassword)}
          </View>
        ) : (
          <SettingsRow
            label="Password"
            tip="You need your current password to change it. If you forgot it, sign out and choose Forgot password."
          >
            <SettingsButton
              title="Change"
              accessibilityLabel="Change password"
              onPress={() => edit('password')}
            />
          </SettingsRow>
        )}

        <SettingsRow
          label="Face login"
          tip="Sign in by looking at your camera instead of typing a password. One face works for one Connect account only."
        >
          <View style={styles.pair}>
            {isFaceRegistered && !showFaceCapture ? (
              <SettingsButton
                title={isRemovingFace ? 'Removing…' : 'Remove'}
                accessibilityLabel="Remove face login"
                onPress={handleRemoveFace}
                disabled={faceBusy}
              />
            ) : null}
            <SettingsButton
              title={showFaceCapture ? 'Close camera' : isFaceRegistered ? 'Scan again' : 'Set up'}
              accessibilityLabel={
                showFaceCapture ? 'Close camera' : isFaceRegistered ? 'Scan face again' : 'Set up face login'
              }
              onPress={toggleFaceCapture}
              disabled={faceBusy}
            />
          </View>
        </SettingsRow>
        {showFaceCapture ? (
          <View style={styles.face}>
            <FaceCapture
              mode="register"
              onCapture={handleFaceCapture}
              disabled={faceBusy}
              actionLabel={isFaceRegistered ? 'Update my face' : 'Register my face'}
            />
          </View>
        ) : null}
      </SettingsCard>

      {deviceStatus?.supported ? (
        <SettingsCard title="This phone">
          {!deviceStatus.canChooseBiometrics ? null : deviceStatus.hasBiometrics ? (
            <SettingsSwitchRow
              label={`Unlock with ${biometricName}`}
              focusName="Unlock"
              tip={`Used everywhere Connect asks for this phone's lock: opening the app, secure messages, signing in and account changes. The ${biometricName} reader starts at once, and you can always use your PIN, pattern or password instead. Turn it off to be asked only for those.`}
              value={deviceStatus.usesBiometrics}
              onValueChange={handleBiometricsToggle}
              disabled={biometricsBusy}
            />
          ) : (
            <SettingsRow
              label={`Unlock with ${biometricName}`}
              focusName="Unlock"
              tip="Used everywhere Connect asks for this phone's lock: opening the app, secure messages, signing in and account changes."
              note={
                deviceStatus.hasBiometricHardware
                  ? `No ${biometricName} added to this phone yet`
                  : 'This phone has no fingerprint or face reader that apps can use'
              }
            >
              {deviceStatus.hasBiometricHardware ? (
                <SettingsButton
                  title="Set up"
                  accessibilityLabel={`Add a ${biometricName} to this phone`}
                  onPress={() => void openBiometricSetup()}
                />
              ) : null}
            </SettingsRow>
          )}
          <SettingsSwitchRow
            label={`Sign in with ${lockName}`}
            focusName="Phone lock sign-in"
            tip="Use this phone's lock instead of typing your password. Changing your password turns this off on your other phones."
            value={deviceLoginOn}
            onValueChange={() => void handleToggleDeviceLogin()}
            disabled={isTogglingDevice || (!deviceStatus.hasLock && !deviceLoginOn)}
          />
          <SettingsSwitchRow
            label="Lock Connect"
            tip="Asks for your fingerprint, face or PIN when Connect opens, and after 30 seconds away from it. Calls still ring and can be answered."
            value={appLockOn}
            onValueChange={handleAppLockToggle}
            disabled={appLockBusy}
          />
          {!deviceStatus.hasLock ? (
            <Text style={[styles.note, { color: themeColors.text.secondary }]}>{noLock}</Text>
          ) : null}
        </SettingsCard>
      ) : null}

      <SettingsCard>
        <SettingsRow
          label="Delete account"
          tip="Removes your profile, posts and chats for good. This can't be undone."
          note={editing === 'delete' ? 'Your profile, posts and chats will be gone for good.' : undefined}
        >
          {editing === 'delete' ? null : (
            <SettingsButton
              title="Delete"
              accessibilityLabel="Delete account"
              tone="danger"
              onPress={() => edit('delete')}
            />
          )}
        </SettingsRow>
        {editing === 'delete' ? (
          <View>
            {passwordRow('currentPassword', 'Current password', OWNER_TIP)}
            <SettingsButtons>
              <SettingsButton title="Cancel" onPress={() => edit(null)} disabled={isDeleting} />
              <SettingsButton
                title={isDeleting ? 'Deleting…' : 'Delete my account'}
                tone="danger"
                onPress={() => void deleteAccount()}
                disabled={isDeleting}
              />
            </SettingsButtons>
          </View>
        ) : null}
      </SettingsCard>
    </>
  );
};

const styles = StyleSheet.create({
  pair: {
    flexDirection: 'row',
    gap: 8,
  },
  face: {
    paddingVertical: 12,
  },
  note: {
    fontSize: 14,
    lineHeight: 20,
    paddingVertical: 12,
  },
});

export default AccountSettings;
