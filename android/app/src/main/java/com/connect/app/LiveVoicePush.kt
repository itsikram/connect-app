package com.connect.app

import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.os.Build
import android.util.Log
import androidx.core.app.NotificationCompat
import org.json.JSONObject

/**
 * Live voice started by a friend while this phone has the app in the
 * background, locked or closed (push type live_voice_start / live_voice_stop,
 * sent by the server next to the socket relay, like speak_message).
 *
 * The voice itself plays through the app's Agora WebView, so it needs the
 * React Native app:
 *  - App process alive (backgrounded / screen off): hand the start to JS right
 *    away. The high-priority push lets JS start the live voice foreground
 *    service from the background, which keeps it playing until it ends.
 *  - App closed: remember the start and post a "tap to listen" notification;
 *    the app joins as soon as it opens (consumePending).
 * On screen the socket event already starts it, so the push is ignored.
 *
 * For another account signed in on this phone there is no socket and no screen:
 * it is always the notification, and tapping it opens that account.
 */
object LiveVoicePush {
  private const val TAG = "LiveVoicePush"
  private const val PREFS = "live_voice_push"
  private const val KEY_PENDING = "pending_start"
  private const val CHANNEL_ID = "live_voice_v1"
  private const val NOTIFICATION_ID = 42011
  /** A start older than this is not joined any more (the friend has likely stopped). */
  private const val PENDING_TTL_MS = 2 * 60 * 1000L

  /** @return true when handled (also when left to the app on screen). */
  fun start(context: Context, data: Map<String, String>): Boolean {
    val from = data["from"] ?: data["senderId"] ?: data["callerId"]
    val channelName = data["channelName"] ?: data["channel"]
    if (from.isNullOrBlank() || channelName.isNullOrBlank()) return false
    val accountId = data["accountId"]
    val accountName = AccountStore.otherAccountName(context, accountId)
    val reachesApp = accountName == null && IncomingCallStore.reactRunning
    if (reachesApp && IncomingCallStore.appInForeground) return true

    val callerName = data["callerName"]?.takeIf { it.isNotBlank() } ?: "Connect"
    if (reachesApp && CallNotificationModule.emitLiveVoice("nativeLiveVoiceStart", from, channelName, callerName)) {
      return true
    }

    val json = JSONObject()
      .put("from", from)
      .put("channelName", channelName)
      .put("callerName", callerName)
      .put("accountId", accountId ?: "")
      .put("ts", System.currentTimeMillis())
    prefs(context).edit().putString(KEY_PENDING, json.toString()).apply()
    showNotification(context, callerName, accountId, accountName)
    return true
  }

  fun stop(context: Context, data: Map<String, String>) {
    val from = data["from"] ?: data["senderId"]
    val channelName = data["channelName"]?.takeIf { it.isNotBlank() }
    val pending = peekPending(context)
    if (pending != null) {
      val sameChannel = channelName != null && pending.optString("channelName") == channelName
      val sameSender = channelName == null && from != null && pending.optString("from") == from
      if (sameChannel || sameSender) clearPending(context)
    }
    if (IncomingCallStore.reactRunning && !IncomingCallStore.appInForeground &&
      !AccountStore.isOther(context, data["accountId"])
    ) {
      CallNotificationModule.emitLiveVoice("nativeLiveVoiceStop", from ?: "", channelName ?: "", null)
    }
  }

  /**
   * The start saved while the app was closed, or null when none / too old.
   * Clears it, unless it waits for another account to be opened.
   */
  fun consumePending(context: Context): JSONObject? {
    val pending = peekPending(context)
    if (AccountStore.isOther(context, pending?.optString("accountId"))) return null
    clearPending(context)
    if (pending == null) return null
    if (System.currentTimeMillis() - pending.optLong("ts", 0L) > PENDING_TTL_MS) return null
    return pending
  }

  private fun peekPending(context: Context): JSONObject? {
    val raw = prefs(context).getString(KEY_PENDING, null) ?: return null
    return try {
      JSONObject(raw)
    } catch (_: Exception) {
      null
    }
  }

  private fun clearPending(context: Context) {
    prefs(context).edit().remove(KEY_PENDING).apply()
    cancelNotification(context)
  }

  private fun prefs(context: Context) =
    context.applicationContext.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

  private fun showNotification(context: Context, callerName: String, accountId: String?, accountName: String?) {
    try {
      val manager = context.getSystemService(NotificationManager::class.java) ?: return
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && manager.getNotificationChannel(CHANNEL_ID) == null) {
        manager.createNotificationChannel(
          NotificationChannel(CHANNEL_ID, "Live voice", NotificationManager.IMPORTANCE_HIGH).apply {
            description = "A friend started live voice while the app was closed"
          }
        )
      }
      val open = Intent(context, MainActivity::class.java).apply {
        flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP
        if (accountName != null) {
          putExtra("notificationData", hashMapOf("type" to "live_voice_start", "accountId" to accountId))
        }
      }
      val openPi = PendingIntent.getActivity(
        context, NOTIFICATION_ID, open, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
      )
      val notification = NotificationCompat.Builder(context, CHANNEL_ID)
        .setSmallIcon(R.drawable.ic_notification)
        .setContentTitle("Live voice from $callerName")
        .setContentText("Tap to listen")
        .setSubText(accountName)
        .setCategory(NotificationCompat.CATEGORY_CALL)
        .setPriority(NotificationCompat.PRIORITY_HIGH)
        .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
        .setAutoCancel(true)
        .setTimeoutAfter(PENDING_TTL_MS)
        .setContentIntent(openPi)
        .build()
      manager.notify(NOTIFICATION_ID, notification)
    } catch (error: Exception) {
      Log.w(TAG, "Could not show the live voice notification", error)
    }
  }

  private fun cancelNotification(context: Context) {
    try {
      context.getSystemService(NotificationManager::class.java)?.cancel(NOTIFICATION_ID)
    } catch (_: Exception) {
    }
  }
}
