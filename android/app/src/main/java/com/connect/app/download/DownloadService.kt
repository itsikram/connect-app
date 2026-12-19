package com.connect.app.download

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.util.Log
import androidx.core.app.NotificationCompat
import com.connect.app.MainActivity
import com.connect.app.R
import com.facebook.react.HeadlessJsTaskService
import com.facebook.react.bridge.Arguments
import com.facebook.react.jstasks.HeadlessJsTaskConfig

/**
 * Foreground service while the download queue (src/lib/downloadQueue.ts) has work.
 *
 * It keeps Android from freezing or ending Connect when another app is opened
 * or the screen goes off. The headless task it starts keeps JavaScript timers
 * running, which React Native otherwise stops as soon as the app leaves the
 * screen: without it nobody would ask the server how far a download is, or
 * start the next one.
 *
 * All state is touched on the main thread only.
 */
class DownloadService : HeadlessJsTaskService() {
  private var lastStartId = 0

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    lastStartId = startId
    val title = intent?.getStringExtra(EXTRA_TITLE).orEmpty()
    // Must come first: Android ends the app when a service it started for the
    // foreground does not get there.
    if (!enterForeground(buildNotification(this, title, "", -1)) || reactContext == null) {
      stopSelf(startId)
      return START_NOT_STICKY
    }
    if (current == null) {
      current = this
      startTask(HeadlessJsTaskConfig(TASK, Arguments.createMap(), 0, true))
    }
    // The queue lives in memory, so there is nothing to come back for.
    return START_NOT_STICKY
  }

  /** Ends with stop(), not with the task: a new download may already have started it again. */
  override fun onHeadlessJsTaskFinish(taskId: Int) = Unit

  /** Android 15 allows this kind of service six hours a day. */
  override fun onTimeout(startId: Int, fgsType: Int) {
    Log.w(TAG, "Out of background time")
    finish()
  }

  override fun onDestroy() {
    if (current === this) current = null
    super.onDestroy()
  }

  private fun finish() {
    if (current === this) current = null
    // With the last start's id: one that is still on its way keeps it alive.
    stopSelf(lastStartId)
  }

  private fun enterForeground(notification: Notification): Boolean = try {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
      startForeground(NOTIFICATION_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC)
    } else {
      startForeground(NOTIFICATION_ID, notification)
    }
    true
  } catch (error: Exception) {
    Log.w(TAG, "startForeground failed", error)
    false
  }

  companion object {
    private const val TAG = "DownloadService"
    private const val TASK = "ConnectDownloads"
    private const val CHANNEL_ID = "downloads_active_v1"
    private const val NOTIFICATION_ID = 42011
    private const val EXTRA_TITLE = "title"

    private val main = Handler(Looper.getMainLooper())
    private var current: DownloadService? = null

    /** Does nothing when it runs. Android refuses it when the app is not on screen. */
    fun start(context: Context, title: String) {
      main.post {
        if (current != null) return@post
        val intent = Intent(context, DownloadService::class.java).putExtra(EXTRA_TITLE, title)
        try {
          if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            context.startForegroundService(intent)
          } else {
            context.startService(intent)
          }
        } catch (error: Exception) {
          Log.w(TAG, "Could not start the download service", error)
        }
      }
    }

    fun update(title: String, text: String, percent: Int) {
      main.post {
        val service = current ?: return@post
        try {
          service.getSystemService(NotificationManager::class.java)
            .notify(NOTIFICATION_ID, buildNotification(service, title, text, percent))
        } catch (error: Exception) {
          Log.w(TAG, "Could not update the download notification", error)
        }
      }
    }

    fun stop() {
      main.post { current?.finish() }
    }

    private fun buildNotification(context: Context, title: String, text: String, percent: Int): Notification {
      ensureChannel(context)
      val openApp = Intent(context, MainActivity::class.java).apply {
        flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP
      }
      val openPi = PendingIntent.getActivity(
        context, NOTIFICATION_ID, openApp, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
      )
      return NotificationCompat.Builder(context, CHANNEL_ID)
        .setSmallIcon(R.drawable.ic_notification)
        .setContentTitle(title.ifBlank { "Downloading" })
        .setContentText(text)
        .setProgress(100, percent.coerceIn(0, 100), percent < 0)
        .setCategory(NotificationCompat.CATEGORY_PROGRESS)
        .setPriority(NotificationCompat.PRIORITY_LOW)
        .setOngoing(true)
        .setOnlyAlertOnce(true)
        .setContentIntent(openPi)
        .build()
    }

    private fun ensureChannel(context: Context) {
      if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
      val manager = context.getSystemService(NotificationManager::class.java)
      if (manager.getNotificationChannel(CHANNEL_ID) != null) return
      manager.createNotificationChannel(
        NotificationChannel(CHANNEL_ID, "Downloads in progress", NotificationManager.IMPORTANCE_LOW).apply {
          description = "Shows the video or song that is downloading"
          setSound(null, null)
          enableVibration(false)
        }
      )
    }
  }
}
