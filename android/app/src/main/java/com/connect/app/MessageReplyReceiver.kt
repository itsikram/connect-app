package com.connect.app

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.util.Log
import androidx.core.app.RemoteInput
import org.json.JSONObject
import java.io.OutputStreamWriter
import java.net.HttpURLConnection
import java.net.URL
import java.util.UUID
import kotlin.concurrent.thread

/**
 * "Reply" on a chat notification: sends what was typed there as a message,
 * without opening the app. The app may be closed, so the message goes to the
 * server from here, with the session of the account the notification was for.
 */
class MessageReplyReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent?) {
    if (intent?.action != ACTION_REPLY) return
    val app = context.applicationContext
    val tag = intent.getStringExtra(EXTRA_TAG)
    val id = intent.getIntExtra(EXTRA_ID, 0)
    val toId = intent.getStringExtra(EXTRA_TO_ID).orEmpty()
    val accountId = intent.getStringExtra(EXTRA_ACCOUNT_ID)
    val text = RemoteInput.getResultsFromIntent(intent)
      ?.getCharSequence(KEY_TEXT)?.toString()?.trim().orEmpty()

    if (text.isEmpty() || toId.isEmpty()) {
      // Nothing to send; drawing it again ends the "sending" state.
      ConversationNotifications.showReply(app, tag, id, null, sent = false, intent)
      return
    }

    // Keeps the app's process alive until the server has answered.
    val pending = goAsync()
    thread {
      val sent = try {
        send(app, toId, accountId, text)
      } catch (e: Exception) {
        Log.w(TAG, "Reply not sent", e)
        false
      }
      try {
        ConversationNotifications.showReply(app, tag, id, text, sent, intent)
      } catch (e: Exception) {
        Log.w(TAG, "Could not show the reply", e)
      } finally {
        pending.finish()
      }
    }
  }

  private fun send(context: Context, toId: String, accountId: String?, text: String): Boolean {
    val apiBase = AccountStore.apiBaseUrl(context)
    val authToken = AccountStore.tokenFor(context, accountId)
    if (apiBase.isBlank() || authToken.isBlank()) return false

    val conn = URL(apiBase.trimEnd('/') + "/message/send").openConnection() as HttpURLConnection
    try {
      conn.requestMethod = "POST"
      // A broadcast may run for about ten seconds: both waits fit in that.
      conn.connectTimeout = 4000
      conn.readTimeout = 5000
      conn.setRequestProperty("Authorization", authToken)
      conn.setRequestProperty("Content-Type", "application/json")
      conn.doOutput = true
      val body = JSONObject()
        .put("receiverId", toId)
        .put("message", text)
        .put("messageType", "text")
        // The server keeps one copy of a message with the same id.
        .put("tempId", "notification-" + UUID.randomUUID())
        .toString()
      OutputStreamWriter(conn.outputStream, Charsets.UTF_8).use { it.write(body) }
      return conn.responseCode in 200..299
    } finally {
      conn.disconnect()
    }
  }

  companion object {
    private const val TAG = "ConnectReply"
    const val ACTION_REPLY = "com.connect.app.REPLY_TO_MESSAGE"
    const val KEY_TEXT = "reply_text"
    const val EXTRA_TAG = "notificationTag"
    const val EXTRA_ID = "notificationId"
    const val EXTRA_TO_ID = "toId"
    const val EXTRA_TO_NAME = "toName"
    const val EXTRA_ACCOUNT_ID = "accountId"
    const val EXTRA_CHANNEL_ID = "channelId"
  }
}
