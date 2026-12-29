// iPhone builds without Apple push (sideloaded): a message that arrives over the
// live connection while Connect is in the background gets a local notification
// from the app itself, shaped like the server's chat push so a tap opens the
// chat (useNotifications → chatParamsFromNotification) and opening the chat
// clears it (dismissChatNotifications). Android phones use it for messages that
// came over the local network, without internet and so without a push.
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';
import { getMessageChannelIdFor, getMessageSoundFileFor } from './connectSounds';
import { MESSAGE_CATEGORY } from './messageReply';
import { gameMessagePreview, isGameMessage } from './gameMessage';

type IncomingMessage = {
  /** It came without internet: an answer from the notification could not be sent. */
  offline?: boolean;
  myId: string;
  message: any;
  senderName?: string;
  senderPP?: string;
  connect?: { _id?: string; fullName?: string; profilePic?: string } | null;
};

const SECURE_PREVIEW = '🔒 Secure message';

function previewOf(message: any): string {
  const type = message?.messageType;
  if (type === 'secure') return SECURE_PREVIEW;
  if (type === 'call') return String(message?.message || 'Call');
  if (isGameMessage(message)) return gameMessagePreview(message);
  const text = String(message?.message || '').trim();
  if (text) return text.length > 120 ? `${text.slice(0, 120)}…` : text;
  if (type === 'voice' || type === 'audio') return 'Voice message';
  if (message?.attachment) return /\.(jpe?g|png|gif|webp|heic)(\?|$)/i.test(String(message.attachment)) ? 'Photo' : 'Attachment';
  return 'New message';
}

/** "New messages" alerts (Settings › Notifications), as cached on this phone. */
async function messageAlertsOn(myId: string): Promise<boolean> {
  try {
    const raw = await AsyncStorage.getItem(`@app_settings_${myId}`);
    if (!raw) return true;
    return JSON.parse(raw)?.newMessageReceived !== false;
  } catch {
    return true;
  }
}

export async function presentIosMessageNotification({
  offline,
  myId,
  message,
  senderName,
  senderPP,
  connect,
}: IncomingMessage): Promise<void> {
  const senderId = String(message?.senderId || connect?._id || '');
  if (!senderId || senderId === myId) return;
  if (!(await messageAlertsOn(myId))) return;

  const secure = message?.messageType === 'secure';
  const fullName = senderName || connect?.fullName || 'Someone';
  // A secure message shows neither who wrote it in full nor what it says,
  // as the server's push does.
  const title = secure ? `${fullName.slice(0, 3)}…` : fullName;
  const sound = await getMessageSoundFileFor(senderId);

  await Notifications.scheduleNotificationAsync({
    identifier: `msg_${String(message?._id || Date.now())}`,
    content: {
      title,
      body: previewOf(message),
      sound: sound === 'none' ? undefined : sound,
      threadIdentifier: `chat_${senderId}`,
      // Gives it the Reply button. Not on a secure message, which is answered
      // in the app, behind the lock.
      ...(secure || offline ? {} : { categoryIdentifier: MESSAGE_CATEGORY }),
      data: {
        type: 'chat',
        senderId,
        senderName: secure ? '' : fullName,
        connectName: fullName,
        senderPic: secure ? '' : senderPP || connect?.profilePic || '',
        messageId: String(message?._id || ''),
        local: true,
      },
    },
    // The same Android channels as the server's chat pushes (lib/push.ts).
    trigger: Platform.OS === 'android' ? { channelId: (await getMessageChannelIdFor(senderId)) || 'messages_chat_peek_v3' } : null,
  });
}

