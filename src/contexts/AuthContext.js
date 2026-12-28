import React, { createContext, useState, useEffect } from 'react';
import { DeviceEventEmitter } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  authAPI,
  userAPI,
  clearTokenCache,
  SESSION_EXPIRED_EVENT,
  resetSessionExpiredNotice,
} from '../lib/api';
import { registerTokenWithServer, unregisterTokenWithServer, listenForegroundMessages, listenTokenRefresh } from '../lib/push';
import { googleAuthService } from '../services/googleAuth';
import CacheManager from '../utils/cacheManager';
import store from '../store';
import { setPosts } from '../reducers/postsReducer';
import { clearProfile } from '../reducers/profileReducer';
import { clearChatList } from '../reducers/chatReducer';
import { clearNotifications } from '../reducers/notificationReducer';
import { clearPresence } from '../reducers/presenceReducer';
import socketService from '../services/socketService';
import {
  authenticateWithDevice,
  clearDeviceLogin,
  forgetRecentUnlock,
  getDeviceId,
  getDeviceName,
  getSavedDeviceLogin,
  saveDeviceLogin,
} from '../lib/deviceSecurity';
import { Alert, Platform } from 'react-native';
import {
  MAX_ACCOUNTS,
  activateAccount,
  findAccount,
  findAccountByProfile,
  forgetAccount,
  getAccounts,
  hasRoomFor,
  isForOtherAccount,
  isProfileOfSession,
  loadAccounts,
  otherUsableAccounts,
  rememberAccount,
  sessionIds,
  setActiveAccount,
  updateAccount,
} from '../lib/accountVault';
import { claimAccountData, forgetAccountCaches } from '../lib/accountData';
import { forgetProfileCache } from '../lib/profileCache';
import { faceDeviceTokens, rememberFaceDevice } from '../lib/faceDevices';
import { endAccountNotifications } from '../lib/accountSessions';
import { restartApp, saveSwitchNotice, takeSwitchNotice } from '../lib/accountOpen';
import { findAccountToOpen } from '../lib/accountStart';
import { isCallBusy } from '../lib/callSession';
import SwitchingScreen from '../components/accounts/SwitchingScreen';

const TOO_MANY_ACCOUNTS = `You can stay logged in to ${MAX_ACCOUNTS} accounts on this phone. Log out of one first.`;
// Logging one account out while others stay: how long to wait for the server.
const LOGOUT_WAIT_MS = 4000;
// A slow or failing notifications module must not block logging out.
const REMINDERS_WAIT_MS = 2000;
const clearReminders = async (profileId) =>
  require('../screens/recovery/reminders').clearRecoveryReminders(profileId);
const atMost = (promise, ms) =>
  Promise.race([promise.catch(() => {}), new Promise(resolve => setTimeout(resolve, ms))]);

export const AuthContext = createContext();

export const AuthProvider = ({ children }) => {
  const [user, setUser] = useState(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isInitializing, setIsInitializing] = useState(true);
  // Account this phone can sign in to with its lock: { userId, firstName, surname }.
  const [deviceLoginAccount, setDeviceLoginAccount] = useState(null);
  // The account being opened. Every screen is closed meanwhile, so nothing of
  // the previous account is left running or can be saved under the next one.
  const [switchingTo, setSwitchingTo] = useState(null);
  // This start is the second half of a switch: { name, unlocked }.
  const [switchNotice, setSwitchNotice] = useState(null);

  const refreshDeviceLogin = async () => {
    const saved = await getSavedDeviceLogin();
    const account = saved
      ? { userId: saved.userId, firstName: saved.firstName || '', surname: saved.surname || '' }
      : null;
    setDeviceLoginAccount(account);
    return account;
  };

  const persistAuthResponse = async (responseData) => {
    const token = responseData?.accessToken;
    if (!token) {
      throw new Error('Invalid login response: no access token received.');
    }

    const { faceDevice, ...userData } = responseData;
    const { userId } = sessionIds(userData, token);
    await loadAccounts();
    if (!hasRoomFor(userId)) {
      // Shaped like a server answer, which is what the sign-in screens show.
      throw Object.assign(new Error(TOO_MANY_ACCOUNTS), {
        response: { status: 409, data: { message: TOO_MANY_ACCOUNTS } },
      });
    }
    await rememberAccount(userData, token);
    await rememberFaceDevice(userId, faceDevice);
    // Signing in to another account while one is in use adds it and opens it;
    // the one in use stays signed in.
    const inUse = getAccounts().active;
    if (inUse && inUse.userId !== userId && (await AsyncStorage.getItem('authToken'))) {
      await openAccount(findAccount(userId));
      return userData;
    }

    await AsyncStorage.multiSet([
      ['user', JSON.stringify(userData)],
      ['authToken', token],
    ]);
    clearTokenCache();
    setActiveAccount(userId);
    await claimAccountData(userId);
    setUser(userData);

    return userData;
  };

  const resetAppState = () => {
    clearTokenCache();
    store.dispatch(setPosts([]));
    store.dispatch(clearProfile());
    store.dispatch(clearChatList());
    store.dispatch(clearNotifications());
    store.dispatch(clearPresence());
  };

  // Puts a stored account in use and starts the app's code again for it.
  // `unlocked`: done from inside the open app, so App lock was already passed.
  const openAccount = async (account, { unlocked = true } = {}) => {
    setSwitchingTo(account);
    forgetRecentUnlock();
    socketService.disconnect();
    // Let the screens close first: they may still save something.
    await new Promise(resolve => setTimeout(resolve, 50));
    if (!(await activateAccount(account.userId))) {
      setSwitchingTo(null);
      // Said here: the screen that asked for it is closed by now.
      Alert.alert("Couldn't switch accounts", 'Please try again.');
      return { success: false, code: 'storage', error: '' };
    }
    clearTokenCache();
    await claimAccountData(account.userId);
    const notice = { name: account.name, unlocked };
    await saveSwitchNotice(notice);
    try {
      // The last tapped notification would be opened again after the restart.
      await require('expo-notifications').clearLastNotificationResponseAsync();
    } catch (e) {}
    if (await restartApp()) return { success: true };

    // No restart here (e.g. in a browser): the screens are closed, so clearing
    // what is shared between them does.
    await takeSwitchNotice();
    resetAppState();
    const stored = await AsyncStorage.getItem('user');
    setUser(stored ? JSON.parse(stored) : null);
    setSwitchNotice(notice);
    setSwitchingTo(null);
    return { success: true };
  };

  // Opens another account that is signed in on this phone.
  const switchAccount = async (userId, options) => {
    if (isCallBusy()) {
      return { success: false, code: 'call', error: 'Finish your call before switching accounts.' };
    }
    await loadAccounts();
    const account = findAccount(userId);
    if (!account || account.expired) {
      return { success: false, code: 'expired', error: 'Log in again to use this account.' };
    }
    return openAccount(account, options);
  };

  // Ends an account that is not in use on this phone.
  const dropAccount = async (account) => {
    if (!account.expired) endAccountNotifications(account);
    await forgetAccount(account.userId);
    await atMost(clearReminders(account.profileId), REMINDERS_WAIT_MS);
    await forgetAccountCaches(account.userId);
    await forgetProfileCache(account.profileId);
  };

  // Logs out of an account that is not in use. The one in use: logout().
  const removeAccount = async (userId) => {
    const account = findAccount(userId);
    if (!account || account.userId === getAccounts().active?.userId) return false;
    await dropAccount(account);
    return true;
  };

  const updateUser = async (updates) => {
    const stored = await AsyncStorage.getItem('user');
    const currentUser = stored ? JSON.parse(stored) : user || {};
    const nextUser = { ...currentUser, ...updates };
    await AsyncStorage.setItem('user', JSON.stringify(nextUser));
    setUser(nextUser);
    return nextUser;
  };

  const fetchProfileData = async (profileId) => {
    try {
      console.log('Fetching profile data for profileId:', profileId);
      const response = await userAPI.getProfile(profileId);
      if (response.data) {
        // Update stored user data with fresh profile
        const currentUser = await AsyncStorage.getItem('user');
        if (currentUser) {
          const userData = JSON.parse(currentUser);
          if (!isProfileOfSession(userData, response.data)) return;
          userData.profile = response.data;
          await AsyncStorage.setItem('user', JSON.stringify(userData));
          setUser(userData);
        }
      } else {
        console.log('No profile data in response');
      }
    } catch (error) {
      console.warn('Error fetching profile data:', error?.response?.status || error?.message);
      // If API call fails, we still have the stored data
    }
  };

  const login = async (email, password) => {
    try {
      setIsLoading(true);
      const response = await authAPI.login(email, password);
      const userData = await persistAuthResponse(response.data);
      const { profile, user_id } = userData;
      
      // Register push token after login
      try {
        await registerTokenWithServer();
      } catch (e) { }

      // Fetch fresh profile data after login (ensure it is an ID)
      const profileId = typeof profile === 'string' ? profile : profile?._id || user_id;
      if (profileId) {
        console.log('📥 Fetching profile data for profile ID:', profileId);
        await fetchProfileData(profileId);
      }
      
      return { success: true, user: userData };
    } catch (error) {
      // Not the error itself: it carries the email and password that were typed.
      console.warn('Login failed:', error?.response?.status || error?.message);
      const errorMessage = error.response?.data?.message || error.message || 'Login failed. Please try again.';
      return { success: false, error: errorMessage };
    } finally {
      setIsLoading(false);
    }
  };

  const faceLogin = async (frames) => {
    try {
      setIsLoading(true);
      const response = await authAPI.faceLogin({ frames, faceDevices: await faceDeviceTokens() });
      const userData = await persistAuthResponse(response.data);
      const { profile, user_id } = userData;

      try {
        await registerTokenWithServer();
      } catch (error) {
        console.warn('Push token registration after face login failed:', error.message);
      }

      const profileId = typeof profile === 'string' ? profile : profile?._id || user_id;
      if (profileId) await fetchProfileData(profileId);
      return { success: true, user: userData };
    } catch (error) {
      console.warn('Face login failed:', error?.response?.status, error?.response?.data?.code || error?.message);
      // Say what actually went wrong instead of blaming the capture.
      const status = error?.response?.status;
      return {
        success: false,
        code: error?.response?.data?.code,
        error:
          error?.response?.data?.message ||
          (!error?.response
            ? "Couldn't reach the server. Check your internet connection and try again."
            : `Face login failed on the server (error ${status}). Please try again in a moment.`),
      };
    } finally {
      setIsLoading(false);
    }
  };

  const register = async (userData) => {
    try {
      setIsLoading(true);
      const response = await authAPI.signup(userData);
      const newUser = await persistAuthResponse(response.data);
      
      // Fetch fresh profile data after registration
      const profileId =
        typeof newUser.profile === 'string'
          ? newUser.profile
          : newUser.profile?._id;
      if (profileId) {
        await fetchProfileData(profileId);
      }
      
      return { success: true, user: newUser };
    } catch (error) {
      console.warn('Registration failed:', error?.response?.status || error?.message);
      const errorMessage = error.response?.data?.message || 'Registration failed. Please try again.';
      return { success: false, error: errorMessage };
    } finally {
      setIsLoading(false);
    }
  };

  // Sign in with the phone's lock (fingerprint, face, PIN...) using the
  // credential saved by enableDeviceLogin.
  const deviceLogin = async () => {
    const saved = await getSavedDeviceLogin();
    if (!saved) {
      setDeviceLoginAccount(null);
      return { success: false, error: 'Device sign-in is not set up on this phone.' };
    }
    const unlock = await authenticateWithDevice(
      `Sign in to Connect${saved.firstName ? ` as ${saved.firstName}` : ''}`,
    );
    if (!unlock.ok) return { success: false, code: unlock.reason, error: unlock.message, unlock };

    try {
      setIsLoading(true);
      const response = await authAPI.deviceLogin({
        credentialId: saved.credentialId,
        secret: saved.secret,
      });
      const userData = await persistAuthResponse(response.data);
      const { profile, user_id } = userData;
      try {
        await registerTokenWithServer();
      } catch (error) {
        console.warn('Push token registration after device login failed:', error?.message);
      }
      const profileId = typeof profile === 'string' ? profile : profile?._id || user_id;
      if (profileId) await fetchProfileData(profileId);
      return { success: true, user: userData };
    } catch (error) {
      const status = error?.response?.status;
      if (status === 401) {
        // Revoked on the server (password changed, turned off elsewhere).
        await clearDeviceLogin();
        setDeviceLoginAccount(null);
      }
      return {
        success: false,
        code: error?.response?.data?.code,
        error:
          error?.response?.data?.message ||
          (!error?.response
            ? "Couldn't reach the server. Check your internet connection and try again."
            : `Sign-in failed on the server (error ${status}). Please try again.`),
      };
    } finally {
      setIsLoading(false);
    }
  };

  // Turns on device sign-in for the signed-in account. Asks for the phone's
  // lock first unless the caller just did (`alreadyUnlocked`).
  const enableDeviceLogin = async ({ alreadyUnlocked = false } = {}) => {
    try {
      if (!alreadyUnlocked) {
        const unlock = await authenticateWithDevice('Confirm to turn on device sign-in');
        if (!unlock.ok) return { success: false, code: unlock.reason, error: unlock.message, unlock };
      }
      const stored = await AsyncStorage.getItem('user');
      const current = stored ? JSON.parse(stored) : user;
      const userId = current?.user_id || current?._id;
      if (!userId) return { success: false, error: 'Log in first.' };

      const deviceId = await getDeviceId();
      const { data } = await authAPI.deviceEnroll({
        deviceId,
        deviceName: getDeviceName(),
        platform: Platform.OS,
      });
      if (!data?.credentialId || !data?.secret) throw new Error('Invalid response from the server.');
      await saveDeviceLogin({
        credentialId: data.credentialId,
        secret: data.secret,
        userId: String(userId),
        firstName: current?.firstName || '',
        surname: current?.surname || '',
      });
      await refreshDeviceLogin();
      return { success: true };
    } catch (error) {
      console.warn('Turning on device sign-in failed:', error?.response?.status || error?.message);
      return {
        success: false,
        error: error?.response?.data?.message || "Couldn't turn on device sign-in. Please try again.",
      };
    }
  };

  // Forgets this phone's device sign-in, here and (when signed in) on the server.
  const disableDeviceLogin = async () => {
    const saved = await getSavedDeviceLogin();
    await clearDeviceLogin();
    setDeviceLoginAccount(null);
    if (saved) {
      try {
        const token = await AsyncStorage.getItem('authToken');
        if (token) await authAPI.deviceRemove({ credentialId: saved.credentialId });
      } catch (error) {
        console.warn('Removing device sign-in on the server failed:', error?.message);
      }
    }
    return { success: true };
  };

  const googleSignIn = async () => {
    try {
      setIsLoading(true);
      console.log('🔐 Attempting Google sign-in...');
      
      // Without this Google hands back the account it used last instead of
      // asking which one to add.
      if (getAccounts().active) await googleAuthService.signOut().catch(() => {});
      const result = await googleAuthService.signIn();
      
      if (result.success && result.user) {
        console.log('✅ Google sign-in successful');
        
        const { accessToken: token, firstName, surname, user_id, profile } = result.user;
        
        // Defensive: check all required fields
        if (!firstName || !surname || !user_id || !profile) {
          console.error('❌ Missing required fields from Google sign-in:', { firstName, surname, user_id, profile });
          throw new Error('Invalid user data received from server.');
        }
        
        console.log('👤 Google user data extracted:', { firstName, surname, user_id, profile });
        console.log('🔑 Token received:', token ? `${token.substring(0, 20)}...` : 'NO TOKEN');
        
        const userData = await persistAuthResponse({ firstName, surname, user_id, profile, accessToken: token });
        
        // Register push token after Google sign-in
        try {
          await registerTokenWithServer();
        } catch (e) { }
        
        // Fetch fresh profile data after Google sign-in
        const profileId = typeof profile === 'string' ? profile : profile?._id;
        if (profileId) {
          console.log('📥 Fetching profile data for Google user profile ID:', profileId);
          await fetchProfileData(profileId);
        }
        
        return { success: true, user: userData };
      } else {
        console.error('❌ Google sign-in failed:', result.error);
        return { success: false, error: result.error || 'Google sign-in failed' };
      }
    } catch (error) {
      console.error('❌ Google sign-in error:', error);
      const errorMessage = error.message || 'Google sign-in failed. Please try again.';
      return { success: false, error: errorMessage };
    } finally {
      setIsLoading(false);
    }
  };

  // Logs out of the account in use. When another one is signed in, that one is
  // opened (the app starts again for it). `all` logs out of every account.
  // `expired`: the server ended this session, so nobody chose to leave. The
  // login screen then offers the other accounts instead of one just opening.
  const logout = async ({ all = false, expired = false } = {}) => {
    await loadAccounts();
    const { active, others: notInUse } = getAccounts();
    const others = otherUsableAccounts();
    const next = all || expired ? null : others[0] || null;
    if (next) setSwitchingTo(next);
    try {
      await (next ? atMost(authAPI.logout(), LOGOUT_WAIT_MS) : authAPI.logout());
    } catch (error) {
      console.error('Logout API call failed:', error);
    } finally {
      try { 
        // Stops only this account's notifications; the others keep theirs.
        await (next ? atMost(unregisterTokenWithServer(), LOGOUT_WAIT_MS) : unregisterTokenWithServer());
        await googleAuthService.signOut(); // Sign out from Google as well
      } catch (e) {}
      // Recovery reminders are scheduled on the device for this account.
      await atMost(clearReminders(active?.profileId), REMINDERS_WAIT_MS);
      if (all) {
        for (const account of notInUse) await dropAccount(account);
      }
      if (active) {
        if (expired) await updateAccount(active.userId, { token: '', unread: 0 });
        else await forgetAccount(active.userId);
      }
      // The profile kept for offline use belongs to this login.
      await forgetProfileCache(active?.profileId || store.getState().profile?._id);
      // Clear stored data regardless of API call success
      clearTokenCache(); // Clear token cache
      forgetRecentUnlock();
      socketService.disconnect();
      try {
        await CacheManager.clearAllCaches(all ? [] : notInUse.map(account => account.profileId));
      } catch (error) {
        console.error('Failed to clear app caches during logout:', error);
      }
      await AsyncStorage.multiRemove(['user', 'authToken']);
      if (next && (await openAccount(next)).success) return;
      setSwitchingTo(null);
      setActiveAccount('');
      resetAppState();
      setUser(null);
    }
  };

  // Which account this start is for: the one used last, unless the app was
  // opened by a call or notification for another one. Settled before any screen
  // opens, so that account's screens are the first and only ones to load.
  const settleAccounts = async () => {
    try {
      await loadAccounts();
      const [user, token] = await Promise.all([
        AsyncStorage.getItem('user'),
        AsyncStorage.getItem('authToken'),
      ]);
      if (user && token) {
        // Also how a session from before there were several accounts gets into
        // the list.
        const session = JSON.parse(user);
        await rememberAccount(session, token);
        setActiveAccount(sessionIds(session, token).userId);
      }
      let notice = await takeSwitchNotice();
      const wanted = otherUsableAccounts().length ? await findAccountToOpen() : null;
      if (wanted && isForOtherAccount({ accountId: wanted })) {
        const account = findAccountByProfile(wanted);
        if (await activateAccount(account.userId)) {
          clearTokenCache();
          notice = { name: account.name, unlocked: false };
        }
      }
      const { active } = getAccounts();
      if (active) await claimAccountData(active.userId);
      if (notice && active) setSwitchNotice(notice);
    } catch (error) {
      // The app then opens as it did with one account.
      console.warn('Could not prepare the accounts:', error?.message);
    }
  };

  const checkUser = async () => {
    try {
      console.log('🔍 Checking for existing user session...');
      await settleAccounts();
      const [userData, token] = await AsyncStorage.multiGet(['user', 'authToken']);
      
      console.log('📱 Stored user data:', userData[1] ? 'Found' : 'Not found');
      console.log('🔑 Stored token:', token[1] ? `${token[1].substring(0, 20)}...` : 'Not found');
      
      if (userData[1] && token[1]) {
        const parsedUser = JSON.parse(userData[1]);
        console.log('✅ User session found');
        console.log('🔄 Setting user state...');
        setUser(parsedUser);
        console.log('✅ User state set successfully');
        
        console.log('🔄 Auth initialization completed (user found)');
        setIsInitializing(false);
        
        // Do async operations in background without blocking
        Promise.all([
          // Ensure push token is registered even on cold start with existing session
          (async () => {
            try { 
              console.log('📱 Registering push token...');
              await registerTokenWithServer(); 
              console.log('✅ Push token registered successfully');
            } catch (e) {
              console.log('⚠️ Push token registration failed:', e.message);
            }
          })(),
          
          // Fetch fresh profile data when app starts with existing user
          (async () => {
            const profileId = typeof parsedUser.profile === 'string' ? parsedUser.profile : parsedUser.profile?._id || parsedUser.user_id;
            if (profileId) {
              console.log('📥 Fetching fresh profile data for profile:', profileId);
              try {
                await fetchProfileData(profileId);
                console.log('✅ Profile data fetched successfully');
              } catch (e) {
                console.log('⚠️ Profile data fetch failed:', e.message);
              }
            }
          })()
        ]).catch(e => {
          console.log('⚠️ Background operations failed:', e.message);
        });
      } else {
        console.log('ℹ️ No existing user session found');
        console.log('🔄 Auth initialization completed (no user)');
        setIsInitializing(false);
      }
    } catch (error) {
      console.error('❌ Error checking user:', error);
      setIsInitializing(false);
    } finally {
      setIsLoading(false);
      setIsInitializing(false);
    }
  };

  useEffect(() => {
    console.log('🚀 AuthContext useEffect - Starting initialization...');
    console.log('🚀 AuthContext useEffect - Current isLoading state:', isLoading);
    checkUser();
    refreshDeviceLogin().catch(() => {});
    // push listeners
    const unsubMsg = listenForegroundMessages();
    const unsubToken = listenTokenRefresh();
    return () => {
      try { unsubMsg && unsubMsg(); } catch (e) {}
      try { unsubToken && unsubToken(); } catch (e) {}
    };
  }, []);

  // The server rejected the stored token (expired or revoked): log out fully
  // so the app shows Login instead of a signed-in shell where nothing loads.
  useEffect(() => {
    const sub = DeviceEventEmitter.addListener(SESSION_EXPIRED_EVENT, () => {
      logout({ expired: true })
        .catch(error => console.error('Logout after expired session failed:', error))
        .finally(resetSessionExpiredNotice);
    });
    return () => sub.remove();
  }, []);

  const value = {
    user,
    isLoading,
    isInitializing,
    login,
    faceLogin,
    register,
    googleSignIn,
    logout,
    switchAccount,
    removeAccount,
    switchingTo,
    switchNotice,
    deviceLoginAccount,
    deviceLogin,
    enableDeviceLogin,
    disableDeviceLogin,
    refreshDeviceLogin,
    updateUser,
    fetchProfileData,
  };

  // Debug value changes
  React.useEffect(() => {
    console.log('🔄 AuthContext value changed - user:', user ? 'Present' : 'Null', 'isLoading:', isLoading);
  }, [user, isLoading]);

  return (
    <AuthContext.Provider value={value}>
      {switchingTo ? <SwitchingScreen account={switchingTo} /> : children}
    </AuthContext.Provider>
  );
};
