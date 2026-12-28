/**
 * @format
 */

import './src/lib/releaseConsole';
import 'react-native-gesture-handler';
import './src/lib/suppressExpoGoNotificationWarning';
import { AppRegistry, AppState, ErrorUtils, Platform } from 'react-native';
import { isExpoGo as runningInExpoGo } from './src/lib/expoGo';
import { startDataSaver } from './src/lib/dataSaver';

// Before the first screen: it decides how large the first pictures are.
startDataSaver();

const BACKGROUND_NOTIFICATION_TASK = 'BACKGROUND-NOTIFICATION-TASK';
const isExpoGo = runningInExpoGo();
const Notifications =
  Platform.OS === 'android' && isExpoGo ? null : require('expo-notifications');
const TaskManager = isExpoGo ? null : require('expo-task-manager');

if (Notifications) {
  Notifications.setNotificationHandler({
  handleNotification: async (notification) => {
    const data = notification?.request?.content?.data || {};
    const isCall = data?.type === 'incoming_call';
    // The open app showed the call itself; this push is for the other phones.
    const isMissedCall = data?.type === 'missed_call';
    const inForeground = AppState.currentState === 'active';
    // Nothing on screen shows what another account signed in on this phone
    // gets, so it always needs its notification.
    const { isForOtherAccount, loadAccounts } = require('./src/lib/accountVault');
    await loadAccounts();
    const forOtherAccount = isForOtherAccount(data);
    // I answered or declined it on another device: it only had to stop ringing.
    const isHandledCall = isMissedCall && !!data?.callHandled;
    if (isHandledCall || ((isCall || isMissedCall) && inForeground && !forOtherAccount)) {
      return {
        shouldShowAlert: false,
        shouldPlaySound: false,
        shouldSetBadge: false,
        shouldShowBanner: false,
        shouldShowList: false,
      };
    }
    // Message from the person whose chat is open: it is already on screen,
    // so don't also show a banner / play a sound.
    if (inForeground && !forOtherAccount) {
      try {
        const { getActiveChat, isChatNotification } = require('./src/lib/activeChat');
        const activeChat = getActiveChat();
        if (
          activeChat &&
          isChatNotification(data) &&
          String(data?.senderId || '') === activeChat
        ) {
          return {
            shouldShowAlert: false,
            shouldPlaySound: false,
            shouldSetBadge: false,
            shouldShowBanner: false,
            shouldShowList: false,
          };
        }
      } catch (_) {}
    }
    const playOsSound =
      isCall && (Platform.OS === 'ios' || AppState.currentState !== 'active' || forOtherAccount);
    return {
      shouldShowAlert: true,
      shouldPlaySound: playOsSound || !isCall,
      shouldSetBadge: true,
      shouldShowBanner: true,
      shouldShowList: true,
      priority: isCall
        ? Notifications.AndroidNotificationPriority.MAX
        : Notifications.AndroidNotificationPriority.HIGH,
    };
  },
  });
}

if (TaskManager) {
  TaskManager.defineTask(BACKGROUND_NOTIFICATION_TASK, async ({ data, error }) => {
    if (error) {
      console.warn('Background notification task error', error);
      return;
    }

    const payload =
      data?.notification?.request?.content?.data ||
      data?.notification?.data ||
      data?.data ||
      data ||
      {};
    if (payload?.type !== 'incoming_call') return;

    try {
      // Another account's call rings through its notification only: this
      // account's call screen must not take it.
      const { isForOtherAccount, loadAccounts } = require('./src/lib/accountVault');
      await loadAccounts();
      if (isForOtherAccount(payload)) return;
      const { startIncomingCallAlert } = require('./src/lib/incomingCallAlerts');
      const { emitIncomingCallFromPush } = require('./src/lib/callEvents');
      const callerId = String(payload.callerId || payload.from || '');
      const channelName = String(payload.channelName || '');
      if (!callerId && !channelName) return;

      const callPayload = {
        callerId,
        callerName: payload.callerName || 'Someone',
        callerProfilePic: payload.callerProfilePic || '',
        channelName,
        isAudio: payload.isAudio === true || payload.isAudio === 'true',
        ringtoneId: payload.ringtoneId,
      };
      await startIncomingCallAlert(callPayload);
      emitIncomingCallFromPush({
        from: callerId,
        channelName,
        callerName: callPayload.callerName,
        callerProfilePic: callPayload.callerProfilePic,
        isAudio: callPayload.isAudio,
        ringtoneId: callPayload.ringtoneId,
      });
    } catch (taskError) {
      console.warn('Background incoming-call task failed', taskError);
    }
  });
}

if (Notifications && TaskManager) {
  Notifications.registerTaskAsync(BACKGROUND_NOTIFICATION_TASK).catch((error) => {
    console.warn('Failed to register background notification task', error);
  });
}
// Started by DownloadService.kt: keeps downloads, uploads and Connect Share
// going off the screen.
if (Platform.OS === 'android') {
  AppRegistry.registerHeadlessTask(
    'ConnectDownloads',
    () => require('./src/lib/backgroundWork').backgroundWorkHeadlessTask,
  );
  // Started by LanLinkService.kt: friends on this Wi-Fi reach the app without
  // internet while it is off the screen.
  AppRegistry.registerHeadlessTask('ConnectLanLink', () => require('./src/lib/lan/native').lanLinkHeadlessTask);
}
// react-native-reanimated removed for Expo compatibility

// Global error handler for unhandled errors
// Check if ErrorUtils is available before using it
let originalErrorHandler = null;
if (ErrorUtils && typeof ErrorUtils.getGlobalHandler === 'function') {
  try {
    originalErrorHandler = ErrorUtils.getGlobalHandler();
    ErrorUtils.setGlobalHandler((error, isFatal) => {
      try {
        // Always log errors (even in production) so we can diagnose crashes
        console.error('Global error handler:', {
          message: error?.message || String(error),
          stack: error?.stack,
          isFatal: isFatal,
          name: error?.name
        });
        
        // Prevent app crash by handling the error gracefully
        // The ErrorBoundary will catch React errors
        // Don't call original handler - it will crash the app
        // Instead, let React Native handle it gracefully or show error UI
        
        // Only in extreme cases where we absolutely must crash, call original handler
        // But try to avoid this to prevent automatic crashes
        if (isFatal && originalErrorHandler) {
          // Check if this is a truly unrecoverable error
          const errorMessage = error?.message || String(error) || '';
          const isUnrecoverable = errorMessage.includes('OutOfMemory') || 
                                  errorMessage.includes('Native module') ||
                                  errorMessage.includes('JNI');
          
          if (isUnrecoverable) {
            // Only crash for truly unrecoverable errors
            if (__DEV__) {
              console.error('Fatal unrecoverable error, calling original handler');
            }
            originalErrorHandler(error, isFatal);
          } else {
            // For other fatal errors, log but don't crash
            console.error('Fatal error caught, preventing crash:', error);
          }
        }
      } catch (e) {
        // If error handler itself fails, log but don't crash
        console.error('Error in global error handler:', e);
        // Don't call original handler here - it would cause a crash loop
      }
    });
  } catch (e) {
    // If setting error handler fails, continue anyway
    console.error('Failed to set global error handler:', e);
  }
}

// Handle unhandled promise rejections
if (typeof global !== 'undefined' && !global.HermesInternal) {
  const originalUnhandledRejection = global.onunhandledrejection;
  global.onunhandledrejection = (event) => {
    try {
      // Always log promise rejections to diagnose issues
      const reason = event?.reason || event;
      console.error('Unhandled promise rejection:', {
        message: reason?.message || String(reason),
        stack: reason?.stack,
        error: reason
      });
      
      // Prevent default crash behavior
      if (event && typeof event.preventDefault === 'function') {
        event.preventDefault();
      }
    } catch (e) {
      // Log but don't crash if error handler fails
      console.error('Error in unhandled rejection handler:', e);
      // Don't call original handler - it might crash
    }
  };
}

// Ensure vector icon fonts are loaded early to avoid missing icons on Android/iOS
try {
  // MaterialIcons
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const MaterialIcons = require('@expo/vector-icons/MaterialIcons').default;
  if (MaterialIcons && MaterialIcons.loadFont) {
    MaterialIcons.loadFont();
  }
  // Company logos (YouTube, Facebook...) come from FontAwesome5's brand font.
  // That pack has no loadFont, so its tiles stayed blank until first use loaded it.
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const logos = require('@expo/vector-icons/FontAwesome5').default.font['FontAwesome5Free-Brand'];
  if (logos) {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    require('expo-font').loadAsync({ 'FontAwesome5Free-Brand': logos }).catch(() => {});
  }
} catch (_) {}
import App from './App';
import { registerRootComponent } from 'expo';

if (!isExpoGo) {
try {
  const notifeeModule = require('@notifee/react-native');
  const notifee = notifeeModule.default;
  const EventType = notifeeModule.EventType;

  const handleNotifeeCallEvent = async ({ type, detail }) => {
    const data = detail?.notification?.data || {};
    if (data.type !== 'incoming_call') return false;
    const { handleIncomingCallNotificationAction } = require('./src/lib/callNotificationActions');
    const actionId = detail?.pressAction?.id;
    if (type === EventType.ACTION_PRESS || type === EventType.PRESS || type === EventType.DISMISSED) {
      const resolvedAction =
        type === EventType.DISMISSED && !actionId ? 'decline_call' : actionId;
      await handleIncomingCallNotificationAction(data, resolvedAction);
      if (actionId === 'decline_call' || actionId === 'accept_call' || type === EventType.DISMISSED) {
        try {
          await notifee.stopForegroundService();
        } catch (_) {}
      }
      return true;
    }
    return false;
  };

  if (notifee?.registerForegroundService) {
    notifee.registerForegroundService(() => {
      return new Promise(() => {
        notifee.onForegroundEvent(async (event) => {
          try {
            await handleNotifeeCallEvent(event);
          } catch (_) {}
        });
      });
    });
  }
  if (notifee?.onBackgroundEvent) {
    notifee.onBackgroundEvent(async (event) => {
      try {
        await handleNotifeeCallEvent(event);
      } catch (_) {}
    });
  }
} catch (_) {}
}

registerRootComponent(App);
