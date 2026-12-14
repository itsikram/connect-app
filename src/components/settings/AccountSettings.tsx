import React, { useCallback, useContext, useEffect, useRef, useState } from 'react';
import {
  Alert,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import Icon from 'react-native-vector-icons/MaterialIcons';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useSelector, useDispatch } from 'react-redux';
import { RootState } from '../../store';
import { updateProfileField } from '../../reducers/profileReducer';
import { AuthContext } from '../../contexts/AuthContext';
import { useTheme } from '../../contexts/ThemeContext';
import { useToast } from '../../contexts/ToastContext';
import api, { authAPI, clearTokenCache, userAPI } from '../../lib/api';
import {
  SettingsSectionHeader,
  SettingsField,
  SettingsInput,
  SettingsPrimaryButton,
  SettingsSwitchRow,
  SettingsDangerButton,
  SettingsSecondaryButton,
} from './settingsUi';
import FaceCapture from '../FaceCapture';
import { glassHairline } from '../../theme/glass';
import {
  authenticateWithDevice,
  confirmWithDeviceLock,
  explainDeviceAuthFailure,
  getDeviceSecurityStatus,
  type DeviceSecurityStatus,
} from '../../lib/deviceSecurity';
import { getAppLockEnabled, setAppLockEnabled, subscribeAppLock } from '../../lib/appLockSettings';

const getProfileEmail = (profile: any) => {
  const user = profile?.user;
  if (!user || typeof user === 'string') return '';
  return user.email || '';
};

const isValidEmail = (email: string) =>
  /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(email || '').trim());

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
    getDeviceSecurityStatus().then((status) => {
      if (alive) setDeviceStatus(status);
    });
    return () => {
      alive = false;
    };
  }, []);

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

  const [data, setData] = useState({
    userEmail: currentEmail,
    currentPassword: '',
    newPassword: '',
    confirmPassword: '',
  });
  const [banglaName, setBanglaName] = useState(currentProfile?.banglaName || '');
  const [editEmail, setEditEmail] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [isSavingBangla, setIsSavingBangla] = useState(false);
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
    setBanglaName(currentProfile?.banglaName || '');
    if (!editEmail) {
      setData((prev) => ({ ...prev, userEmail: currentEmail }));
    }
  }, [currentProfile?.banglaName, currentEmail, editEmail]);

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

  const handleSaveBanglaName = async () => {
    const trimmedName = banglaName.trim();
    if (!trimmedName) {
      showError('Bengali name cannot be empty');
      return;
    }
    setIsSavingBangla(true);
    try {
      const res = await api.post('/profile/update/bangla-name', { banglaName: trimmedName });
      if (res.status === 200) {
        dispatch(updateProfileField({ field: 'banglaName', value: trimmedName }));
        showSuccess('Bengali name updated successfully');
      }
    } catch (error: any) {
      showError(error?.response?.data?.message || 'Failed to update Bengali name');
    } finally {
      setIsSavingBangla(false);
    }
  };

  const handleFaceCapture = async (frames: string[]) => {
    setIsRegisteringFace(true);
    try {
      await authAPI.faceRegister({ frames });
      setIsFaceRegistered(true);
      await updateUser({ faceLoginEnabled: true });
      setShowFaceCapture(false);
      dispatch(updateProfileField({
        field: 'user',
        value: {
          ...(typeof currentProfile.user === 'object' ? currentProfile.user : {}),
          faceLoginEnabled: true,
        },
      }));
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
    Alert.alert('Remove face login', 'You can add it again later from this screen.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Remove',
        style: 'destructive',
        onPress: async () => {
          if (!(await confirmWithDeviceLock('Unlock to remove face login', 'Face login'))) return;
          setIsRemovingFace(true);
          try {
            await authAPI.faceRemove();
            setIsFaceRegistered(false);
            await updateUser({ faceLoginEnabled: false });
            setShowFaceCapture(false);
            dispatch(updateProfileField({
              field: 'user',
              value: {
                ...(typeof currentProfile.user === 'object' ? currentProfile.user : {}),
                faceLoginEnabled: false,
              },
            }));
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

  const handleSubmit = async () => {
    setIsSaving(true);
    try {
      const nextEmail = String(data.userEmail || '').trim().toLowerCase();
      if (nextEmail && nextEmail !== currentEmail.toLowerCase()) {
        if (!isValidEmail(nextEmail)) {
          showError('Please enter a valid email address');
          return;
        }
        if (!(await confirmWithDeviceLock('Unlock to change your email', 'Change email'))) return;
        const emailChangeRes = await api.post('auth/changeEmail', { email: nextEmail });
        if (emailChangeRes.status === 200) {
          const savedEmail = emailChangeRes.data?.email || nextEmail;
          await persistAuthPayload(emailChangeRes.data, savedEmail);
          applyEmailToProfile(savedEmail);
          setData((prev) => ({ ...prev, userEmail: savedEmail }));
          setEditEmail(false);
          showSuccess('Email updated successfully');
          return;
        }
      }

      if (!data.newPassword && !data.confirmPassword && !data.currentPassword) {
        return;
      }

      if (!data.currentPassword || !data.newPassword || !data.confirmPassword) {
        showError('Please fill in all password fields');
        return;
      }

      if (data.newPassword.length < 6) {
        showError('New password must be at least 6 characters');
        return;
      }

      if (data.newPassword !== data.confirmPassword) {
        showError('Your new password and confirm password do not match');
        return;
      }

      if (!(await confirmWithDeviceLock('Unlock to change your password', 'Change password'))) return;
      const res = await api.post('auth/changePass', data);
      if (res.status === 400) {
        showError('Your current password is invalid');
        return;
      }
      if (res.status === 200 || res.status === 202) {
        await persistAuthPayload(res.data);
        // The server ends device sign-in on every phone when the password
        // changes; set it up again on this one, which the user is holding.
        if (deviceLoginOn) {
          enableDeviceLogin({ alreadyUnlocked: true }).catch(() => {});
        }
        showSuccess('Password updated successfully');
        setData((prev) => ({
          ...prev,
          currentPassword: '',
          newPassword: '',
          confirmPassword: '',
        }));
      }
    } catch (error: any) {
      showError(error?.response?.data?.message || 'Failed to update account settings');
    } finally {
      setIsSaving(false);
    }
  };

  const deleteAccount = useCallback(() => {
    Alert.alert(
      'Delete Account',
      'Delete your account permanently? This cannot be undone.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: async () => {
            if (!(await confirmWithDeviceLock('Unlock to delete your account', 'Delete account'))) return;
            setIsDeleting(true);
            try {
              const deletedAccountRes = await api.post('auth/delete');
              if (deletedAccountRes.status === 200) {
                showSuccess(deletedAccountRes.data?.message || 'Account deleted');
                if (deviceLoginOn) await disableDeviceLogin();
                await logout();
              }
            } catch (error: any) {
              showError(error?.response?.data?.message || 'Failed to delete account');
            } finally {
              setIsDeleting(false);
            }
          },
        },
      ]
    );
  }, [deviceLoginOn, disableDeviceLogin, logout, showError, showSuccess]);

  return (
    <View style={styles.container}>
      <SettingsSectionHeader
        title="Account Settings"
        description="Manage your email, password, and Bengali name."
      />

      {deviceStatus?.supported ? (
        <View style={[styles.banglaBlock, { borderBottomColor: glassHairline(themeColors) }]}>
          <Text style={[styles.subTitle, { color: themeColors.text.primary }]}>
            Device sign-in ({deviceStatus.label})
          </Text>
          <Text style={[styles.muted, { color: themeColors.text.secondary }]}>
            {!deviceStatus.hasLock
              ? 'Set up a screen lock (fingerprint, face, PIN, pattern or password) on this phone to sign in with it. Secure messages also need a screen lock to open.'
              : deviceLoginOn
                ? `On. You can sign in on this phone with your ${deviceStatus.label.toLowerCase()} instead of your password. Changing your password turns it off on other phones.`
                : `Sign in on this phone with your ${deviceStatus.label.toLowerCase()} instead of typing your password. Secure messages always ask for it before they open.`}
          </Text>
          {deviceStatus.hasLock ? (
            deviceLoginOn ? (
              <SettingsDangerButton
                title={isTogglingDevice ? 'Turning off…' : 'Turn off device sign-in'}
                onPress={handleToggleDeviceLogin}
                disabled={isTogglingDevice}
                loading={isTogglingDevice}
              />
            ) : (
              <SettingsPrimaryButton
                title={`Turn on ${deviceStatus.label} sign-in`}
                loadingTitle="Turning on…"
                onPress={handleToggleDeviceLogin}
                loading={isTogglingDevice}
              />
            )
          ) : null}
        </View>
      ) : null}

      {deviceStatus?.supported ? (
        <View style={[styles.banglaBlock, { borderBottomColor: glassHairline(themeColors) }]}>
          <SettingsSwitchRow
            label="Lock Connect with this phone's lock"
            help="Ask for your fingerprint, face or PIN when Connect opens, and after 30 seconds away from it. Calls still ring and can be answered."
            value={appLockOn}
            onValueChange={handleAppLockToggle}
            disabled={appLockBusy}
          />
        </View>
      ) : null}

      <View style={[styles.banglaBlock, { borderBottomColor: glassHairline(themeColors) }]}>
        <Text style={[styles.subTitle, { color: themeColors.text.primary }]}>Face Login</Text>
        <Text style={[styles.muted, { color: themeColors.text.secondary }]}>
          {isFaceRegistered
            ? 'Face login is enabled. Capture again to replace it, or remove it below.'
            : 'Register your face to sign in without a password. Your face can only belong to one Connect account.'}
        </Text>
        <View style={styles.faceActions}>
          <SettingsPrimaryButton
            title={showFaceCapture ? 'Close face camera' : isFaceRegistered ? 'Improve face login' : 'Register face login'}
            onPress={toggleFaceCapture}
            disabled={isRegisteringFace || isRemovingFace}
          />
          {isFaceRegistered ? (
            <SettingsDangerButton
              title={isRemovingFace ? 'Removing…' : 'Remove face login'}
              onPress={handleRemoveFace}
              disabled={isRegisteringFace || isRemovingFace}
              loading={isRemovingFace}
            />
          ) : null}
        </View>
        {showFaceCapture ? (
          <FaceCapture
            mode="register"
            onCapture={handleFaceCapture}
            disabled={isRegisteringFace || isRemovingFace}
            actionLabel={isFaceRegistered ? 'Update my face' : 'Register my face'}
          />
        ) : null}
      </View>

      <View style={[styles.banglaBlock, { borderBottomColor: glassHairline(themeColors) }]}>
        <Text style={[styles.subTitle, { color: themeColors.text.primary }]}>Bengali Name (বাংলা নাম)</Text>
        <Text style={[styles.muted, { color: themeColors.text.secondary }]}>
          Add your name in Bengali script to make it easier for Bengali speakers to find you.
        </Text>
        <SettingsField label="Bengali Name">
          <SettingsInput
            value={banglaName}
            onChangeText={setBanglaName}
            placeholder="আপনার বাংলা নাম লিখুন"
          />
        </SettingsField>
        <View style={styles.row}>
          <View style={styles.rowItem}>
            <SettingsPrimaryButton
              title="Save Bengali Name"
              loadingTitle="Saving Bengali Name…"
              onPress={handleSaveBanglaName}
              loading={isSavingBangla}
              disabled={!banglaName.trim()}
            />
          </View>
          {banglaName ? (
            <SettingsSecondaryButton
              title="Clear"
              onPress={() => setBanglaName('')}
              disabled={isSavingBangla}
            />
          ) : null}
        </View>
      </View>

      <Text style={[styles.subTitle, { color: themeColors.text.primary }]}>Change Password & Email</Text>
      <SettingsField label="Email">
        <View style={styles.emailRow}>
          <View style={styles.emailInput}>
            <SettingsInput
              value={data.userEmail}
              onChangeText={(text) => setData((prev) => ({ ...prev, userEmail: text }))}
              placeholder="Email"
              keyboardType="email-address"
              autoCapitalize="none"
              editable={editEmail}
            />
          </View>
          <TouchableOpacity
            style={[styles.editEmailBtn, { backgroundColor: themeColors.status.error }]}
            onPress={() => {
              setEditEmail((prev) => {
                if (prev) {
                  setData((current) => ({ ...current, userEmail: currentEmail }));
                }
                return !prev;
              });
            }}
            accessibilityRole="button"
            accessibilityLabel={editEmail ? 'Cancel email edit' : 'Edit email'}
          >
            <Icon name={editEmail ? 'close' : 'edit'} size={16} color={themeColors.text.inverse} />
          </TouchableOpacity>
        </View>
      </SettingsField>
      <SettingsField label="Current Password">
        <SettingsInput
          value={data.currentPassword}
          onChangeText={(text) => setData((prev) => ({ ...prev, currentPassword: text }))}
          placeholder="Current Password"
          secureTextEntry
        />
      </SettingsField>
      <SettingsField label="New Password">
        <SettingsInput
          value={data.newPassword}
          onChangeText={(text) => setData((prev) => ({ ...prev, newPassword: text }))}
          placeholder="New Password"
          secureTextEntry
        />
      </SettingsField>
      <SettingsField label="Confirm Password">
        <SettingsInput
          value={data.confirmPassword}
          onChangeText={(text) => setData((prev) => ({ ...prev, confirmPassword: text }))}
          placeholder="Confirm Password"
          secureTextEntry
        />
      </SettingsField>

      <SettingsPrimaryButton title="Save Settings" onPress={handleSubmit} loading={isSaving} />
      <SettingsDangerButton
        title={isDeleting ? 'Deleting…' : 'Delete My Account'}
        onPress={deleteAccount}
        loading={isDeleting}
      />
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    paddingBottom: 8,
  },
  banglaBlock: {
    marginBottom: 20,
    paddingBottom: 16,
    borderBottomWidth: 1,
  },
  faceActions: {
    gap: 10,
    marginBottom: 12,
  },
  subTitle: {
    fontSize: 16,
    fontWeight: '700',
    marginBottom: 6,
  },
  muted: {
    fontSize: 13,
    lineHeight: 18,
    marginBottom: 12,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flexWrap: 'wrap',
  },
  rowItem: {
    flexGrow: 1,
  },
  emailRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  emailInput: {
    flex: 1,
  },
  editEmailBtn: {
    width: 44,
    height: 44,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
});

export default AccountSettings;
