import { useEffect, useRef, useCallback } from 'react';
import { AppState, AppStateStatus, DeviceEventEmitter, NativeModules, Platform } from 'react-native';
import * as Notifications from 'expo-notifications';
import {
  initializeNotifications,
  getNotificationToken,
  saveNotificationToken,
  configureNotificationsChannel,
} from '../lib/pushExpo';
import {
  configureIncomingCallChannels,
  parseIncomingCallNotificationData,
  stopRingingForHandledCall,
} from '../lib/incomingCallAlerts';
import { wasCallHandled } from '../lib/callSession';
import { emitIncomingCallFromPush } from '../lib/callEvents';
import { notifyCallerRinging } from '../lib/callStatus';
import { handleIncomingCallNotificationAction, expoActionId, notifeeActionId } from '../lib/callNotificationActions';
import { consumePendingIncomingCall, dispatchPendingIncomingCall } from '../lib/pendingIncomingCall';
import { isAndroidExpoGo, isExpoGo } from '../lib/expoGo';
import { chatParamsFromNotification, isChatNotification } from '../lib/activeChat';
import { isForOtherAccount } from '../lib/accountVault';
import { gameOfNotification, gameRoute } from '../lib/games';
import { requestAccountOpen, takePendingOpen } from '../lib/accountOpen';
import { configureMessageReplyCategory, isMessageReply, sendMessageReply } from '../lib/messageReply';

interface UseNotificationsProps {
  navigate: (screen: string, params?: any) => void;
}

const STALE_NOTIFICATION_MS = 90 * 1000;
// A tap that cold-started the app is replayed via getLastNotificationResponseAsync;
// ignore ones older than this so a later launch doesn't reopen an old chat.
const STALE_CHAT_TAP_MS = 10 * 60 * 1000;
let lastHandledChatTapId: string | null = null;

function notificationTimestamp(notification: Notifications.Notification | undefined): number {
  const raw = (notification as any)?.date;
  if (typeof raw === 'number') {
    return raw < 1e12 ? raw * 1000 : raw;
  }
  if (typeof raw === 'string') {
    const parsed = Date.parse(raw);
    return Number.isFinite(parsed) ? parsed : 0;
  }
  return 0;
}

export const useNotifications = ({ navigate }: UseNotificationsProps) => {
  const unsubscribeRefs = useRef<Array<() => void>>([]);
  const isInitializedRef = useRef<boolean>(false);
  const initializationPromiseRef = useRef<Promise<void> | null>(null);

  const memoizedNavigate = useCallback(navigate, []);

  // Open the conversation a chat / missed-call notification belongs to.
  // Previously this navigated with only `friendId`, but the chat screen reads
  // `route.params.connect`, so the tap opened an empty chat.
  const openChatFromNotification = useCallback(
    (response: Notifications.NotificationResponse | null | undefined) => {
      const data: any = response?.notification?.request?.content?.data || {};
      const tapId = response?.notification?.request?.identifier || null;
      if (isForOtherAccount(data)) {
        // Opens that account first; then this runs again with the same data.
        if (tapId && tapId === lastHandledChatTapId) return;
        lastHandledChatTapId = tapId;
        requestAccountOpen({ accountId: String(data.accountId), data });
        return;
      }
      if (data.type === 'recovery_reminder') {
        // Only Recovery screens may be opened from a reminder payload.
        const screen = typeof data.screen === 'string' && /^Recovery[A-Za-z]+$/.test(data.screen) ? data.screen : 'RecoveryHome';
        memoizedNavigate('Menu', { screen });
        return;
      }
      const invited = gameOfNotification(data);
      if (invited) {
        if (tapId && tapId === lastHandledChatTapId) return;
        lastHandledChatTapId = tapId;
        // The game's screen asks before it takes the seat.
        memoizedNavigate(...gameRoute(invited.game, invited.gameId));
        return;
      }
      if (!isChatNotification(data) && data.type !== 'missed_call') return;
      if (tapId && tapId === lastHandledChatTapId) return;
      const params = chatParamsFromNotification(data);
      if (!params) return;
      lastHandledChatTapId = tapId;
      memoizedNavigate('Message', { screen: 'SingleMessage', params });
    },
    [memoizedNavigate],
  );

  const cancelIncomingCallNotifications = useCallback(async () => {
    try {
      const { cancelIncomingCallNotifications: cancel } = await import('../lib/incomingCallAlerts');
      await cancel();
    } catch (error) {
      console.error('Error canceling notifications:', error);
    }
  }, []);

  useEffect(() => {
    if (isAndroidExpoGo()) {
      console.log('Android Expo Go detected: remote push notifications require an EAS development build');
      return;
    }
    if (isInitializedRef.current || initializationPromiseRef.current) {
      return;
    }

    const initialize = async () => {
      if (isInitializedRef.current) return;

      try {
        // A call that opened the app from a killed state is waiting natively.
        // Hand it to the call overlays first: the setup below includes network
        // round trips, and a failure there must not drop the call.
        try {
          const pendingCall = await consumePendingIncomingCall();
          if (pendingCall) {
            dispatchPendingIncomingCall(pendingCall);
          }
        } catch (_) {}

        await initializeNotifications();
        await configureNotificationsChannel();
        await configureIncomingCallChannels();
        await configureMessageReplyCategory();

        try {
          const tokenResult = await getNotificationToken();
          if (tokenResult?.token) {
            await saveNotificationToken(tokenResult.token, tokenResult.previousToken);
          }
        } catch (tokenError) {
          console.warn('Push token registration failed', tokenError);
        }

        const responseSub = Notifications.addNotificationResponseReceivedListener((response) => {
          const data = response.notification.request.content.data || {};
          if ((data as any).type === 'incoming_call') {
            handleIncomingCallNotificationAction(data, expoActionId(response)).catch(() => {});
            return;
          }
          // Reply typed on the notification: sent from here, the chat stays closed.
          if (isMessageReply(response)) {
            sendMessageReply(response).catch(() => {});
            return;
          }
          openChatFromNotification(response);
        });

        const receivedSub = Notifications.addNotificationReceivedListener((notification) => {
          const data = notification.request.content.data || {};
          if ((data as any).type === 'incoming_call') {
            handleIncomingCallNotificationAction(data).catch(() => {});
          }
        });

        const nativeSub = DeviceEventEmitter.addListener('nativeIncomingCallAction', (raw: any) => {
          const actionId = raw?.declined || raw?.action === 'decline_call'
            ? 'decline_call'
            : raw?.autoAccept || raw?.action === 'accept_call'
              ? 'accept_call'
              : raw?.action || 'open';
          handleIncomingCallNotificationAction(raw, actionId).catch(() => {});
        });

        // An incoming-call push rang natively while the app was in the
        // background: prepare the call screen and tell the caller it rings.
        const nativeRingingSub = DeviceEventEmitter.addListener('nativeIncomingCallRinging', (raw: any) => {
          const parsed = parseIncomingCallNotificationData({ ...raw, type: 'incoming_call' });
          if (!parsed?.from || !parsed.channelName) return;
          // Its notification is enough until that account is opened.
          if (isForOtherAccount(parsed)) return;
          // A late push for a call already answered, declined or over here
          // (e.g. the one in progress) rang natively: stop that ring.
          if (wasCallHandled(parsed.channelName)) {
            stopRingingForHandledCall(parsed.channelName).catch(() => {});
            return;
          }
          notifyCallerRinging(parsed.from);
          emitIncomingCallFromPush({ ...parsed, isAudio: raw?.isAudio !== false });
        });

        unsubscribeRefs.current = [
          () => responseSub.remove(),
          () => receivedSub.remove(),
          () => nativeSub.remove(),
          () => nativeRingingSub.remove(),
        ];

        if (!isExpoGo()) {
        try {
          const notifeeModule = require('@notifee/react-native');
          const notifee = notifeeModule.default;
          const EventType = notifeeModule.EventType;
          if (notifee?.onForegroundEvent) {
            const unsub = notifee.onForegroundEvent(async ({ type, detail }: any) => {
              const data = detail?.notification?.data || {};
              if (data.type !== 'incoming_call') return;
              if (type === EventType.ACTION_PRESS || type === EventType.PRESS) {
                await handleIncomingCallNotificationAction(data, notifeeActionId(detail) || 'open');
              }
            });
            unsubscribeRefs.current.push(() => {
              try {
                if (typeof unsub === 'function') unsub();
              } catch (_) {}
            });
          }
          const initial = await notifee.getInitialNotification?.();
          if (initial?.notification?.data?.type === 'incoming_call') {
            await handleIncomingCallNotificationAction(
              initial.notification.data,
              notifeeActionId(initial) || 'open',
            );
          }
        } catch (_) {}
        }

        const pending = await consumePendingIncomingCall();
        if (pending) {
          dispatchPendingIncomingCall(pending);
        }

        // Tapped for this account while another one was in use.
        const waiting = await takePendingOpen();
        if (waiting) {
          openChatFromNotification({ notification: { request: { content: { data: waiting } } } } as any);
        }

        const lastResponse = await Notifications.getLastNotificationResponseAsync();
        const lastData = lastResponse?.notification?.request?.content?.data;
        if (lastData && (lastData as any).type === 'incoming_call') {
          const receivedAt = notificationTimestamp(lastResponse.notification);
          if (receivedAt && Date.now() - receivedAt < STALE_NOTIFICATION_MS) {
            await handleIncomingCallNotificationAction(lastData, lastResponse.actionIdentifier);
          }
        } else if (isMessageReply(lastResponse)) {
          // The app was started in the background for a reply typed on a
          // notification: send it, and open nothing.
          await sendMessageReply(lastResponse).catch(() => {});
        } else if (lastResponse) {
          // Chat / missed-call tap that launched the app from a killed state:
          // the response listener above was not registered yet, so it was lost
          // and the app opened on the home screen.
          const receivedAt = notificationTimestamp(lastResponse.notification);
          if (!receivedAt || Date.now() - receivedAt < STALE_CHAT_TAP_MS) {
            openChatFromNotification(lastResponse);
          }
        }

        isInitializedRef.current = true;
        console.log('Expo notification listeners set up successfully');
      } catch (error) {
        console.error('Error setting up notifications:', error);
      } finally {
        initializationPromiseRef.current = null;
      }
    };

    const handleAppStateChange = (nextAppState: AppStateStatus) => {
      if (nextAppState === 'active' && !isInitializedRef.current) {
        if (!initializationPromiseRef.current) {
          initializationPromiseRef.current = initialize();
        }
      }
      if (nextAppState === 'active') {
        consumePendingIncomingCall().then((pending) => {
          if (pending) dispatchPendingIncomingCall(pending);
        }).catch(() => {});
        if (Platform.OS === 'android') {
          NativeModules.CallNotificationModule?.getPendingCallAction?.()
            .then((raw: any) => {
              if (raw?.channelName) {
                const actionId = raw?.declined ? 'decline_call' : raw?.autoAccept ? 'accept_call' : raw?.action || 'open';
                handleIncomingCallNotificationAction(raw, actionId).catch(() => {});
              }
            })
            .catch(() => {});
        }
      }
    };

    const subscription = AppState.addEventListener('change', handleAppStateChange);

    if (!initializationPromiseRef.current) {
      initializationPromiseRef.current = initialize();
    }

    return () => {
      subscription?.remove();
      unsubscribeRefs.current.forEach((unsubscribe) => {
        try {
          unsubscribe();
        } catch (error) {
          console.error('Error unsubscribing from notification listener:', error);
        }
      });
      unsubscribeRefs.current = [];
    };
  }, [memoizedNavigate, openChatFromNotification]);

  return {
    cancelIncomingCallNotifications,
  };
};
