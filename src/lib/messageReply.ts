// "Reply" on a message notification: what is typed there is sent as a message
// without opening the chat.
//
// iPhone: the notification names a category, and the category has a Reply
// action with a text field. iOS starts the app in the background for it and
// hands the text to useNotifications, which sends it from here.
// Android draws its chat notifications natively and sends the reply natively
// too (MessageReplyReceiver.kt), as the app may be closed there.
import { Platform } from 'react-native';
import * as Notifications from 'expo-notifications';

export const MESSAGE_CATEGORY = 'chat_message';
export const REPLY_ACTION = 'reply_message';

/** Tells iOS which buttons a message notification has. */
export async function configureMessageReplyCategory(): Promise<void> {
  if (Platform.OS !== 'ios') return;
  try {
    await Notifications.setNotificationCategoryAsync(MESSAGE_CATEGORY, [
      {
        identifier: REPLY_ACTION,
        buttonTitle: 'Reply',
        textInput: { submitButtonTitle: 'Send', placeholder: 'Message' },
        // Sent in the background: the app does not come to the front. Only the
        // phone's owner may answer: iOS asks for Face ID or the code first.
        options: { opensAppToForeground: false, isAuthenticationRequired: true },
      },
    ]);
  } catch (error) {
    console.warn('Failed to set the message reply category', error);
  }
}

export const isMessageReply = (response: Notifications.NotificationResponse | null | undefined): boolean =>
  response?.actionIdentifier === REPLY_ACTION;

// A reply can reach the app twice: live, and again as "the last response" when
// the app was started for it.
const handled = new Set<string>();

const keyOf = (response: Notifications.NotificationResponse) => {
  const text = String(response.userText || '');
  let hash = 0;
  for (let i = 0; i < text.length; i += 1) hash = (hash * 31 + text.charCodeAt(i)) | 0;
  return `${response.notification.request.identifier}-${text.length}-${hash}`;
};

async function tellNotSent(name: string, text: string, data: Record<string, unknown>) {
  try {
    await Notifications.scheduleNotificationAsync({
      content: {
        title: name ? `Reply to ${name} not sent` : 'Reply not sent',
        body: text,
        // A tap opens the chat, where it can be sent again.
        data: { ...data, replyNotSent: true },
      },
      trigger: null,
    });
  } catch (_) {}
}

/**
 * Sends the text typed under Reply to the person the notification came from.
 * @returns true when `response` was a reply (also one already dealt with), so
 * the caller does not open the chat for it.
 */
export async function sendMessageReply(
  response: Notifications.NotificationResponse | null | undefined,
): Promise<boolean> {
  if (!response || !isMessageReply(response)) return false;
  const key = keyOf(response);
  if (handled.has(key)) return true;
  handled.add(key);

  const data: Record<string, any> = response.notification.request.content.data || {};
  const toId = String(data.senderId || '');
  const text = String(response.userText || '').trim();
  if (!toId || !text) return true;

  const message = {
    receiverId: toId,
    message: text,
    messageType: 'text',
    // The server keeps one copy of a message with the same id.
    tempId: `notification-${key}`,
  };
  try {
    // Loaded here: the files that only name the category (the notification
    // itself, the account opened at start) stay free of the server code.
    const { isForOtherAccount } = require('./accountVault');
    // Answered as the account the notification was for.
    if (isForOtherAccount(data)) await require('./accountSessions').sendMessageFor(data, message);
    else await require('./api').default.post('/message/send', message);
  } catch (error) {
    console.warn('Reply from the notification was not sent', error);
    await tellNotSent(String(data.senderName || data.connectName || ''), text, data);
  }
  return true;
}
