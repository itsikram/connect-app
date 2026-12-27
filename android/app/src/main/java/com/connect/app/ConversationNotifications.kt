package com.connect.app

import android.app.Notification
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.os.Build
import android.util.Log
import androidx.core.app.NotificationCompat
import androidx.core.app.Person
import androidx.core.app.RemoteInput
import androidx.core.content.pm.ShortcutInfoCompat
import androidx.core.content.pm.ShortcutManagerCompat
import androidx.core.graphics.drawable.IconCompat
import com.connect.app.share.SharePeople

/**
 * Chat pushes as Android conversation notifications. A plain notification
 * always shows the app logo on the left, with the sender's photo only as a
 * small picture on the right. A MessagingStyle notification tied to a
 * long-lived conversation shortcut shows the sender's photo in place of the
 * logo (Android 11+; older versions show it next to the message).
 */
object ConversationNotifications {
  private const val TAG = "ConnectConversation"
  private val CHAT_TYPES = setOf("chat", "message", "new_message")
  private const val MAX_MESSAGES = 6

  /**
   * [notification] restyled as a conversation with the sender in [data], or
   * unchanged. [tag] and [id] are what it will be posted under: its Reply
   * button needs them to draw the answer into it.
   */
  fun restyle(
    context: Context,
    notification: Notification,
    data: Map<String, String>,
    tag: String?,
    id: Int
  ): Notification {
    if (data["type"] !in CHAT_TYPES) return notification
    val senderId = data["senderId"]?.takeIf { it.isNotBlank() } ?: return notification
    val name = (data["senderName"]?.takeIf { it.isNotBlank() } ?: data["title"])
      ?.takeIf { it.isNotBlank() } ?: return notification
    val text = data["body"] ?: data["message"] ?: ""

    return try {
      val avatar = NotificationAvatar.load(data["image"])?.let { IconCompat.createWithBitmap(it) }
      val sender = Person.Builder()
        .setKey(senderId)
        .setName(name)
        .setIcon(avatar)
        .setImportant(true)
        .build()
      val conversationId = SharePeople.shortcutId(context, senderId, data["accountId"])
      val shortcut = publishShortcut(context, conversationId, sender, avatar)

      // One notification per conversation: earlier unread messages from this
      // sender move into the new one, which replaces them.
      val manager = context.getSystemService(NotificationManager::class.java)
      val earlier = manager.activeNotifications
        .filter { NotificationCompat.getShortcutId(it.notification) == shortcut.id }
        .sortedBy { it.postTime }
      val style = NotificationCompat.MessagingStyle(Person.Builder().setName("You").build())
      earlier
        .flatMap {
          NotificationCompat.MessagingStyle.extractMessagingStyleFromNotification(it.notification)
            ?.messages.orEmpty()
        }
        .takeLast(MAX_MESSAGES - 1)
        .forEach { style.addMessage(it) }
      style.addMessage(text, System.currentTimeMillis(), sender)

      val restyled = NotificationCompat.Builder(context, notification)
        .setStyle(style)
        .setShortcutInfo(shortcut)
        .setCategory(NotificationCompat.CATEGORY_MESSAGE)
        .apply {
          replyAction(context, data, senderId, name.toString(), tag, id, NotificationCompat.getChannelId(notification))
            ?.let { addAction(it) }
          // The photo is now on the person; don't repeat it on the right.
          if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) setLargeIcon(null as Bitmap?)
        }
        .build()
      earlier.forEach { manager.cancel(it.tag, it.id) }
      restyled
    } catch (e: Exception) {
      Log.w(TAG, "Showing the plain chat notification instead", e)
      notification
    }
  }

  /** "Reply", with a field to type in; null when it could not be sent from here. */
  private fun replyAction(
    context: Context,
    data: Map<String, String>,
    senderId: String,
    name: String,
    tag: String?,
    id: Int,
    channelId: String?
  ): NotificationCompat.Action? {
    // A secure message shows neither who wrote it in full nor what it says
    // (the server sends no senderName for it): it is answered in the app,
    // behind the lock.
    if (data["senderName"].isNullOrBlank() && !data["connectName"].isNullOrBlank()) return null
    val accountId = data["accountId"]
    if (AccountStore.apiBaseUrl(context).isBlank() || AccountStore.tokenFor(context, accountId).isBlank()) {
      return null
    }

    val intent = Intent(context, MessageReplyReceiver::class.java)
      .setAction(MessageReplyReceiver.ACTION_REPLY)
      .putExtra(MessageReplyReceiver.EXTRA_TAG, tag)
      .putExtra(MessageReplyReceiver.EXTRA_ID, id)
      .putExtra(MessageReplyReceiver.EXTRA_TO_ID, senderId)
      .putExtra(MessageReplyReceiver.EXTRA_TO_NAME, name)
      .putExtra(MessageReplyReceiver.EXTRA_ACCOUNT_ID, accountId)
      .putExtra(MessageReplyReceiver.EXTRA_CHANNEL_ID, channelId)
    // The system writes the typed text into the intent, so it must be mutable.
    val mutable = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) PendingIntent.FLAG_MUTABLE else 0
    val pending = PendingIntent.getBroadcast(
      context,
      "$tag:$id".hashCode(),
      intent,
      PendingIntent.FLAG_UPDATE_CURRENT or mutable
    )
    val input = RemoteInput.Builder(MessageReplyReceiver.KEY_TEXT).setLabel("Message").build()
    return NotificationCompat.Action.Builder(R.drawable.ic_notification, "Reply", pending)
      .addRemoteInput(input)
      .setAllowGeneratedReplies(true)
      .setSemanticAction(NotificationCompat.Action.SEMANTIC_ACTION_REPLY)
      .setShowsUserInterface(false)
      .setAuthenticationRequired(true) // not from the lock screen (Android 12+)
      .build()
  }

  /**
   * After Reply: the notification again, with what was typed under the
   * friend's messages, or with "Not sent" before it. Android shows a reply as
   * being sent until its notification is posted again. [text] null: nothing
   * was typed.
   */
  fun showReply(context: Context, tag: String?, id: Int, text: String?, sent: Boolean, reply: Intent) {
    val manager = context.getSystemService(NotificationManager::class.java)
    val shown = manager.activeNotifications.firstOrNull { it.id == id && it.tag == tag }
    if (shown == null) {
      // Swiped away meanwhile: only a failure still has to be told.
      if (text != null && !sent) showNotSent(context, manager, text, reply)
      return
    }
    val style = NotificationCompat.MessagingStyle.extractMessagingStyleFromNotification(shown.notification)
    val builder = NotificationCompat.Builder(context, shown.notification)
      // Same notification, drawn again: no second sound.
      .setOnlyAlertOnce(true)
    if (style != null && text != null) {
      // No person: the message is the phone owner's own ("You").
      style.addMessage(if (sent) text else "Not sent: $text", System.currentTimeMillis(), null as Person?)
      builder.setStyle(style)
    }
    manager.notify(tag, id, builder.build())
    if (style == null && text != null && !sent) showNotSent(context, manager, text, reply)
  }

  private fun showNotSent(context: Context, manager: NotificationManager, text: String, reply: Intent) {
    val channelId = reply.getStringExtra(MessageReplyReceiver.EXTRA_CHANNEL_ID) ?: return
    val name = reply.getStringExtra(MessageReplyReceiver.EXTRA_TO_NAME).orEmpty()
    val open = PendingIntent.getActivity(
      context,
      0,
      Intent(context, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
      PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
    )
    val notification = NotificationCompat.Builder(context, channelId)
      .setSmallIcon(R.drawable.ic_notification)
      .setContentTitle(if (name.isBlank()) "Reply not sent" else "Reply to $name not sent")
      .setContentText(text)
      .setStyle(NotificationCompat.BigTextStyle().bigText(text))
      .setAutoCancel(true)
      .setContentIntent(open)
      .build()
    manager.notify("reply-not-sent", reply.getIntExtra(MessageReplyReceiver.EXTRA_ID, 0), notification)
  }

  private fun publishShortcut(
    context: Context,
    id: String,
    sender: Person,
    avatar: IconCompat?
  ): ShortcutInfoCompat {
    val shortcut = ShortcutInfoCompat.Builder(context, id)
      .setShortLabel(sender.name ?: "Chat")
      .setLongLived(true)
      .setPerson(sender)
      .setCategories(setOf(SharePeople.CATEGORY))
      .setIcon(avatar ?: IconCompat.createWithResource(context, R.mipmap.ic_launcher))
      .setIntent(Intent(context, MainActivity::class.java).setAction(Intent.ACTION_VIEW))
      .build()
    try {
      ShortcutManagerCompat.pushDynamicShortcut(context, shortcut)
    } catch (e: Exception) {
      // Still a normal MessagingStyle notification, just not a conversation.
      Log.w(TAG, "Could not publish conversation shortcut", e)
    }
    return shortcut
  }
}
