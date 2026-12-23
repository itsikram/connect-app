// Firebase and Notifee removed for Expo compatibility
import * as Notifications from 'expo-notifications';
import { Platform, Linking, Alert, AppState, NativeModules } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { pushAPI } from './api';
import { callNotificationService } from './callNotificationService';
import { emitIncomingCallFromPush, emitRejectCallFromPush } from './callEvents';
import { getNativeOrExpoPushToken, PUSH_TOKEN_STORAGE_KEY } from './pushToken';
import { registerVoipToken, unregisterVoipToken, watchVoipTokenChanges } from './iosVoipPush';
import config from './config';
import { isAndroidExpoGo, isExpoGo } from './expoGo';
import {
  CUSTOM_MESSAGE_SOUND_IDS,
  SILENT_MESSAGE_CHANNEL_ID,
  messageSoundChannelId,
} from '../utils/connectSoundIds';
// Background TTS service removed for Expo compatibility

// Import Notifee types and functions - made optional for Expo Go compatibility
let Notifee: any = null;
let AndroidImportance: any = null;
let AndroidVisibility: any = null;
let EventType: any = null;

function persistNativeCallPushConfig(authToken?: string | null) {
  if (Platform.OS !== 'android') return;
  try {
    NativeModules.CallNotificationModule?.savePushConfig?.(
      config.API_BASE_URL,
      authToken || '',
    );
  } catch (_) {}
}

function clearNativeCallPushConfig() {
  if (Platform.OS !== 'android') return;
  try {
    NativeModules.CallNotificationModule?.clearPushConfig?.();
  } catch (_) {}
}

function openIncomingCallFromNotification(data: any, autoAccept = false) {
  const isAudio = data?.isAudio === 'true' || data?.isAudio === true;
  emitIncomingCallFromPush({
    from: data.callerId,
    channelName: data.channelName,
    callerName: data.callerName,
    callerProfilePic: data.callerProfilePic,
    isAudio,
    autoAccept,
  });
}

function rejectIncomingCallFromNotification(data: any) {
  const isAudio = data?.isAudio === 'true' || data?.isAudio === true;
  emitRejectCallFromPush({
    from: data.callerId,
    channelName: data.channelName,
    callerName: data.callerName,
    callerProfilePic: data.callerProfilePic,
    isAudio,
  });
}

if (!isExpoGo()) {
try {
  const notifeeModule = require('@notifee/react-native');
  Notifee = notifeeModule.default;
  AndroidImportance = notifeeModule.AndroidImportance;
  AndroidVisibility = notifeeModule.AndroidVisibility;
  EventType = notifeeModule.EventType;
} catch (error) {
  console.log('Notifee not available - using expo-notifications only');
}
}

// Suppress Firebase deprecation warnings
const originalWarn = console.warn;
console.warn = (...args) => {
  if (args[0] && typeof args[0] === 'string' && args[0].includes('This method is deprecated')) {
    return; // Suppress Firebase deprecation warnings
  }
  originalWarn.apply(console, args);
};

const STORAGE_KEY = PUSH_TOKEN_STORAGE_KEY;

// Notification deduplication
let notificationCache = new Map<string, number>(); // Cache to prevent duplicate notifications
const NOTIFICATION_CACHE_DURATION = 5000; // 5 seconds

// Helper function to check if notification was recently shown
const isNotificationRecentlyShown = (key: string): boolean => {
  const now = Date.now();
  const lastShown = notificationCache.get(key);
  
  if (lastShown && (now - lastShown) < NOTIFICATION_CACHE_DURATION) {
    return true;
  }
  
  notificationCache.set(key, now);
  return false;
};

// Clean up old cache entries periodically
setInterval(() => {
  const now = Date.now();
  for (const [key, timestamp] of notificationCache.entries()) {
    if (now - timestamp > NOTIFICATION_CACHE_DURATION) {
      notificationCache.delete(key);
    }
  }
}, 10000); // Clean up every 10 seconds

export async function requestPushPermission(): Promise<boolean> {
  if (isAndroidExpoGo()) {
    return false;
  }

  try {
    const settings = await Notifications.requestPermissionsAsync({
      ios: {
        allowAlert: true,
        allowBadge: true,
        allowSound: true,
      } as any,
    });

    return settings.status === 'granted' || settings.granted === true;
  } catch (e) {
    console.error('Error requesting push permission:', e);
    return false;
  }
}

export async function getOrCreateFcmToken(): Promise<string | null> {
  if (isAndroidExpoGo()) {
    return null;
  }

  try {
    const result = await getNativeOrExpoPushToken();
    if (!result?.token) {
      console.warn('⚠️ Push token is empty');
      return null;
    }
    console.log('✅ Push token retrieved successfully');
    return result.token;
  } catch (e: any) {
    console.error('❌ Unexpected error in getOrCreateFcmToken:', e?.message || String(e || ''));
    return null;
  }
}

/**
 * iPhone builds with Apple push: the server also gets this phone's address for
 * call pushes, which ring after the app was closed (iosVoipPush.ts). Those
 * need no notification permission, so this runs with or without a push token.
 */
async function registerCallPushes(pushToken: string | null): Promise<void> {
  if (Platform.OS !== 'ios') return;
  try {
    const authToken = await AsyncStorage.getItem('authToken');
    if (!authToken) return;
    const registered = await registerVoipToken(
      (token) => pushAPI.registerToken(token, authToken),
      (token) => pushAPI.unregisterToken(token, authToken),
      pushToken,
    );
    if (registered) {
      watchVoipTokenChanges(() => {
        registerTokenWithServer().catch(() => {});
      });
    }
  } catch (e: any) {
    console.warn('⚠️ Failed to register for call pushes:', e?.message || String(e || ''));
  }
}

export async function registerTokenWithServer(): Promise<string | null> {
  if (isAndroidExpoGo()) {
    return null;
  }
  const token = await registerPushTokenWithServer();
  await registerCallPushes(token);
  return token;
}

async function registerPushTokenWithServer(): Promise<string | null> {
  try {
    const ok = await requestPushPermission();
    if (!ok) {
      console.warn('⚠️ Push permission not granted, cannot register FCM token');
      return null;
    }
    
    const result = await getNativeOrExpoPushToken();
    const token = result?.token;
    if (!token) {
      console.warn('⚠️ Failed to get FCM token in registerTokenWithServer');
      return null;
    }
    
    try {
      const authToken = await AsyncStorage.getItem('authToken');
      if (!authToken) {
        console.log('ℹ️ No auth token available, skipping server registration (token retrieved successfully)');
        return token;
      }
      if (result.previousToken && result.previousToken !== token) {
        try {
          await pushAPI.unregisterToken(result.previousToken, authToken);
        } catch (_) {}
      }
      persistNativeCallPushConfig(authToken);
      await pushAPI.registerToken(token, authToken);
      console.log('✅ FCM token registered with server');
    } catch (e: any) {
      console.warn('⚠️ Failed to register token with server (but token is available):', e?.message || String(e || ''));
      // Return token anyway since we have it, server registration is optional
    }
    return token;
  } catch (e: any) {
    console.error('❌ Unexpected error in registerTokenWithServer:', e?.message || String(e || ''));
    return null;
  }
}

export async function unregisterTokenWithServer(): Promise<void> {
  if (isAndroidExpoGo()) {
    return;
  }

  try {
    const token = await AsyncStorage.getItem(STORAGE_KEY);
    const authToken = await AsyncStorage.getItem('authToken');
    if (token && authToken) {
      await pushAPI.unregisterToken(token, authToken);
    }
    if (authToken && Platform.OS === 'ios') {
      await unregisterVoipToken((voipToken) => pushAPI.unregisterToken(voipToken, authToken));
    }
    clearNativeCallPushConfig();
  } catch (e) {}
}

export async function configureNotificationsChannel() {
  if (isAndroidExpoGo()) {
    return;
  }

  try {
    const { configureIncomingCallChannels } = await import('./incomingCallAlerts');
    await configureIncomingCallChannels();

    if (Platform.OS === 'android') {
      const messageChannel = {
        name: 'Messages',
        importance: Notifications.AndroidImportance.HIGH,
        sound: 'default' as const,
        vibrationPattern: [100, 250, 250, 250],
        enableVibrate: true,
      };
      await Notifications.setNotificationChannelAsync('messages_high', messageChannel);
      await Notifications.setNotificationChannelAsync('messages_chat_peek_v3', {
        ...messageChannel,
        name: 'Chat messages',
      });
      // Message sounds picked per connection (chat → User info → Sounds):
      // Android takes a notification's sound from its channel, so each sound
      // has one. The server sends chats from that person on it.
      for (const id of CUSTOM_MESSAGE_SOUND_IDS) {
        await Notifications.setNotificationChannelAsync(messageSoundChannelId(id), {
          ...messageChannel,
          name: `Chat messages (${id} sound)`,
          sound: `msg_${id}`,
        });
      }
      await Notifications.setNotificationChannelAsync(SILENT_MESSAGE_CHANNEL_ID, {
        ...messageChannel,
        name: 'Chat messages (silent)',
        sound: null,
        enableVibrate: false,
        vibrationPattern: undefined,
      });
    }

    if (!Notifee || typeof Notifee.createChannel !== 'function') {
      return;
    }

    await Notifee.createChannel({
      id: 'default',
      name: 'Default Notifications',
      description: 'General app notifications',
      importance: AndroidImportance.HIGH,
      visibility: AndroidVisibility.PUBLIC,
      sound: 'default',
      vibration: true,
    });
  } catch (error: any) {
    // Check if error is due to null context (React Native not ready)
    const errorMessage = error?.message || String(error || '');
    if (errorMessage.includes('null') || errorMessage.includes('NullPointerException') || errorMessage.includes('getSystemService')) {
      console.warn('⚠️ React Native not ready for notification channels, will retry later');
      return;
    }
    console.error('❌ Error configuring notification channels:', error);
    // Don't throw - channels may already exist, which is fine
  }
}

export async function displayLocalNotification(title: string, body: string, data: Record<string, string> = {}) {
  try {
    // Check if app is in foreground - if so, skip notification
    const appState = AppState.currentState;
    if (appState === 'active') {
      console.log('📱 App is in foreground - skipping notification:', title);
      return;
    }
    
    // Create a unique key for deduplication
    const notificationKey = `local_${title}_${body}_${JSON.stringify(data)}`;
    
    // Check if this notification was recently shown
    if (isNotificationRecentlyShown(notificationKey)) {
      console.log('Skipping duplicate local notification:', title);
      return;
    }

    await configureNotificationsChannel();
    
    // Use expo-notifications if Notifee is not available
    if (!Notifee) {
      await Notifications.scheduleNotificationAsync({
        content: {
          title,
          body,
          data: data || {},
        },
        trigger: null, // Show immediately
      });
      return;
    }
    
    await Notifee.displayNotification({
      title,
      body,
      android: {
        channelId: 'default',
        importance: AndroidImportance.HIGH,
        pressAction: {
          id: 'default',
        },
      },
      data: data || {},
    });
  } catch (error) {
    console.error('Error displaying notification:', error);
  }
}

// Show a full-screen incoming call notification that opens the IncomingCall screen
export async function displayIncomingCallNotification(payload: {
  callerName: string;
  callerProfilePic?: string;
  channelName: string;
  isAudio: boolean;
  callerId: string;
}) {
  try {
    const { startIncomingCallAlert } = await import('./incomingCallAlerts');
    await startIncomingCallAlert(payload);
  } catch (error) {
    console.error('❌ Error displaying incoming call notification:', error);
  }
}

// Handle notification events (foreground)
export function listenNotificationEvents(navigate: (screen: string, params?: any) => void) {
  if (isAndroidExpoGo()) {
    return () => {};
  }

  // Use expo-notifications if Notifee is not available
  if (!Notifee) {
    return Notifications.addNotificationResponseReceivedListener(async response => {
      const data = response.notification.request.content.data || {} as any;
      if (data.type === 'incoming_call') {
        // Cancel the notification first
        if (response.notification.request.identifier) {
          try { 
            await Notifications.dismissNotificationAsync(response.notification.request.identifier);
          } catch (e) {
            console.error('Error canceling notification:', e);
          }
        }
        
        console.log('📞 Opening incoming call from notification');
        openIncomingCallFromNotification(data, true);
      } else if (data.type === 'new_message') {
        // Navigate to SingleMessage screen
        navigate('Message', {
          screen: 'SingleMessage',
          params: {
            friendId: data.friendId,
            connectName: data.connectName,
          }
        });
      }
    });
  }

  return Notifee.onForegroundEvent(async ({ type, detail }) => {
    if (type === EventType.PRESS) {
      const data = detail.notification?.data || {} as any;
      if (data.type === 'incoming_call') {
        const actionId = detail.pressAction?.id;
        const notificationId = detail.notification?.id;
        
        console.log('📞 Notification event received:', { actionId, callerName: data.callerName });
        
        if (actionId === 'accept_call') {
          // Cancel the notification first
          if (notificationId) {
            try { 
              await Notifee.cancelNotification(notificationId); 
            } catch (e) {
              console.error('Error canceling notification:', e);
            }
          }
          
          console.log('📞 Opening incoming call from notification with auto-accept');
          openIncomingCallFromNotification(data, true);
        } else if (actionId === 'reject_call') {
          // Cancel the notification
          if (notificationId) {
            try { 
              await Notifee.cancelNotification(notificationId); 
            } catch (e) {
              console.error('Error canceling notification:', e);
            }
          }
          
          // Emit socket event to reject the call
          try {
            const { emitCallRejection } = await import('./notificationSocketService');
            emitCallRejection(data.callerId, data.channelName, data.isAudio === 'true');
          } catch (error) {
            console.error('Error sending call rejection:', error);
          }
          rejectIncomingCallFromNotification(data);
        } else if (actionId === 'incoming_call_fullscreen' || actionId === 'open_incoming_call' || actionId === 'open-incoming') {
          console.log('📞 Opening incoming call overlay from notification');
          openIncomingCallFromNotification(data, false);
        }
      }
    }
  });
}

export function listenForegroundMessages() {
  if (isAndroidExpoGo()) {
    return () => {};
  }

  return Notifications.addNotificationResponseReceivedListener(async response => {
    const data = (response.notification.request.content.data || {}) as Record<string, string>;
    try {
      // Skip visual notifications when app is in foreground
      // But still handle TTS for important messages
      console.log('📱 Message received in foreground - processing TTS only');
      
      // TTS disabled - no longer speaking notifications in foreground
      // if (data.type === 'incoming_call') {
      //   await backgroundTtsService.speakIncomingCall(
      //     data.callerName || 'Unknown Caller',
      //     String(data.isAudio) === 'true'
      //   );
      // } else if (data.type === 'new_message') {
      //   await backgroundTtsService.speakNewMessage(
      //     data.senderName || 'Someone',
      //     data.message || 'New message received'
      //   );
      // } else if (data.type === 'notification' || data.type === 'general') {
      //   const title = response.notification.request.content.title || 'Notification';
      //   const body = response.notification.request.content.body || 'You have a new notification';
      //   await backgroundTtsService.speakNotification(title, body, { priority: 'normal' });
      // }
      
      return;
    } catch (e) {
      console.error('Error processing notification response:', e);
    }
  });
}

export function listenTokenRefresh() {
  // Expo doesn't have token refresh listeners in the same way as Firebase
  // Return a no-op listener for compatibility
  return {
    remove: () => {}
  };
}

// Global initialization guard
let isInitializing = false;
let isInitialized = false;
let initializationPromise: Promise<boolean> | null = null;

// Initialize all notification services
export async function initializeNotifications(): Promise<boolean> {
  if (isAndroidExpoGo()) {
    return false;
  }

  // If already initialized, return true
  if (isInitialized) {
    console.log('Notifications already initialized');
    return true;
  }

  // If currently initializing, wait for the existing promise
  if (isInitializing && initializationPromise) {
    console.log('Notifications initialization already in progress, waiting...');
    return await initializationPromise;
  }

  // Start initialization
  isInitializing = true;
  console.log('Initializing notifications...');

  initializationPromise = (async () => {
    try {
      // Configure notification channels first
      await configureNotificationsChannel();
      
      // Request permissions
      const hasPermission = await requestPushPermission();
      if (!hasPermission) {
        console.warn('Notification permission not granted');
        return false;
      }
      
      // Get and register FCM token
      const token = await registerTokenWithServer();
      if (!token) {
        console.error('❌ Failed to get FCM token - notifications will not work properly');
        console.error('   This may be due to:');
        console.error('   1. Firebase not being properly initialized');
        console.error('   2. Missing or invalid google-services.json configuration');
        console.error('   3. Network issues preventing token retrieval');
        console.error('   4. Permission issues');
        return false;
      }

      isInitialized = true;
      console.log('Notifications initialized successfully');
      return true;
    } catch (error) {
      console.error('Error initializing notifications:', error);
      return false;
    } finally {
      isInitializing = false;
      initializationPromise = null;
    }
  })();

  return await initializationPromise;
}

// Cancel all incoming call notifications
export async function cancelIncomingCallNotifications(): Promise<void> {
  try {
    // Use the call notification service to cancel notifications
    await callNotificationService.cancelIncomingCallNotification();
  } catch (error) {
    console.error('Error canceling incoming call notifications:', error);
  }
}

// Request battery optimization exemption for reliable call notifications
export async function requestBatteryOptimizationExemption(): Promise<boolean> {
  if (Platform.OS !== 'android') {
    return true;
  }

  // Skip if Notifee is not available (Expo Go)
  if (!Notifee) {
    console.log('Battery optimization exemption skipped - Notifee not available');
    return true;
  }

  try {
    const powerManagerInfo = await Notifee.getPowerManagerInfo();
    if (powerManagerInfo.activity) {
      // Device has a power manager that may affect notifications
      console.log('Power manager detected on device');
      
      // Check if we should request exemption
      const hasAsked = await AsyncStorage.getItem('batteryOptimizationAsked');
      if (hasAsked === 'true') {
        return true; // Already asked, don't spam the user
      }
      
      Alert.alert(
        'Enable Reliable Call Notifications',
        'To receive incoming calls when the app is closed, please disable battery optimization for this app.',
        [
          {
            text: 'Not Now',
            style: 'cancel',
            onPress: async () => {
              await AsyncStorage.setItem('batteryOptimizationAsked', 'true');
            },
          },
          {
            text: 'Enable',
            onPress: async () => {
              try {
                await Notifee.openBatteryOptimizationSettings();
                await AsyncStorage.setItem('batteryOptimizationAsked', 'true');
              } catch (e) {
                console.error('Error opening battery optimization settings:', e);
              }
            },
          },
        ]
      );
    }
    
    return true;
  } catch (error) {
    console.error('Error requesting battery optimization exemption:', error);
    return false;
  }
}

// Request all necessary permissions for incoming calls
export async function requestIncomingCallPermissions(): Promise<boolean> {
  try {
    // Request notification permissions
    const notifPermission = await requestPushPermission();
    if (!notifPermission) {
      console.warn('Notification permission not granted');
      return false;
    }
    
    // Request battery optimization exemption (non-blocking)
    await requestBatteryOptimizationExemption();
    
    return true;
  } catch (error) {
    console.error('Error requesting incoming call permissions:', error);
    return false;
  }
}
