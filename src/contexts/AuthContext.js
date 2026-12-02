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
import { Platform } from 'react-native';

export const AuthContext = createContext();

export const AuthProvider = ({ children }) => {
  const [user, setUser] = useState(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isInitializing, setIsInitializing] = useState(true);
  // Account this phone can sign in to with its lock: { userId, firstName, surname }.
  const [deviceLoginAccount, setDeviceLoginAccount] = useState(null);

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

    const userData = { ...responseData };
    await AsyncStorage.multiSet([
      ['user', JSON.stringify(userData)],
      ['authToken', token],
    ]);
    clearTokenCache();
    setUser(userData);

    return userData;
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
      console.log('Profile API response:', response);
      
      if (response.data) {
        // Update stored user data with fresh profile
        console.log('Profile data received:', response.data);
        const currentUser = await AsyncStorage.getItem('user');
        if (currentUser) {
          const userData = JSON.parse(currentUser);
          userData.profile = response.data;
          await AsyncStorage.setItem('user', JSON.stringify(userData));
          setUser(userData);
        }
      } else {
        console.log('No profile data in response');
      }
    } catch (error) {
      console.error('Error fetching profile data:', error);
      console.error('Error response:', error.response);
      // If API call fails, we still have the stored data
    }
  };

  const login = async (email, password) => {
    try {
      setIsLoading(true);
      console.log('🔐 Attempting login with email:', email);
      const response = await authAPI.login(email, password);
      console.log('✅ Login response received');
      console.log('📊 Login response data:', response.data);
      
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
      console.error('❌ Login failed:', error);
      console.error('📡 Error response:', error.response);
      const errorMessage = error.response?.data?.message || error.message || 'Login failed. Please try again.';
      return { success: false, error: errorMessage };
    } finally {
      setIsLoading(false);
    }
  };

  const faceLogin = async (frames) => {
    try {
      setIsLoading(true);
      const response = await authAPI.faceLogin({ frames });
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
      console.error('Registration failed:', error);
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
        
        const userData = { firstName, surname, user_id, profile };
        
        await AsyncStorage.multiSet([
          ['user', JSON.stringify(userData)],
          ['authToken', token]
        ]);
        
        console.log('💾 Google user data stored in AsyncStorage successfully');
        
        setUser(userData);
        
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

  const logout = async () => {
    try {
      await authAPI.logout();
    } catch (error) {
      console.error('Logout API call failed:', error);
    } finally {
      try { 
        await unregisterTokenWithServer(); 
        await googleAuthService.signOut(); // Sign out from Google as well
      } catch (e) {}
      // Clear stored data regardless of API call success
      clearTokenCache(); // Clear token cache
      forgetRecentUnlock();
      socketService.disconnect();
      // Recovery reminders are scheduled on the device for this account.
      // Not awaited: a slow or failing notifications module must not block logout.
      import('../screens/recovery/reminders')
        .then(({ clearRecoveryReminders }) => clearRecoveryReminders())
        .catch(error => {
          console.error('Failed to clear recovery reminders during logout:', error);
        });
      try {
        await CacheManager.clearAllCaches();
      } catch (error) {
        console.error('Failed to clear app caches during logout:', error);
      }
      await AsyncStorage.multiRemove(['user', 'authToken']);
      store.dispatch(setPosts([]));
      store.dispatch(clearProfile());
      store.dispatch(clearChatList());
      store.dispatch(clearNotifications());
      store.dispatch(clearPresence());
      setUser(null);
    }
  };

  const checkUser = async () => {
    try {
      console.log('🔍 Checking for existing user session...');
      const [userData, token] = await AsyncStorage.multiGet(['user', 'authToken']);
      
      console.log('📱 Stored user data:', userData[1] ? 'Found' : 'Not found');
      console.log('🔑 Stored token:', token[1] ? `${token[1].substring(0, 20)}...` : 'Not found');
      
      if (userData[1] && token[1]) {
        const parsedUser = JSON.parse(userData[1]);
        console.log('✅ User session found:', parsedUser);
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
      logout()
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
      {children}
    </AuthContext.Provider>
  );
};
