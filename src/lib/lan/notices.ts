// What a push would say, for things that reach the phone without internet
// while Connect is off the screen. (Messages: lib/iosMessageNotifications.ts;
// calls ring as always, lib/incomingCallAlerts.ts.)
import { Platform } from 'react-native';

const inviteId = (from: string) => `walkie_nearby_${from}`;

export const presentWalkieInviteNotice = async (invite: { from: string; fromName?: string }) =>
  (await import('expo-notifications')).scheduleNotificationAsync({
    identifier: inviteId(String(invite.from)),
    content: {
      title: 'Walkie-talkie',
      body: `${invite.fromName || 'Someone'} wants to talk with you.`,
      sound: 'default',
      data: { type: 'walkie-nearby', from: String(invite.from), local: true },
    },
    trigger: Platform.OS === 'android' ? { channelId: 'messages_high' } : null,
  });

export const dismissWalkieInviteNotice = (from: string) => {
  import('expo-notifications').then((notifications) => notifications.dismissNotificationAsync(inviteId(from))).catch(() => {});
};
