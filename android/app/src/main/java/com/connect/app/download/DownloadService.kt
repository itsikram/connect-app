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
import androidx.core.app.ServiceCompat
import com.connect.app.MainActivity
import com.connect.app.R
import com.facebook.react.HeadlessJsTaskService
import com.facebook.react.bridge.Arguments
import com.facebook.react.jstasks.HeadlessJsTaskConfig

/**
 * Runs while the download queue (src/lib/downloadQueue.ts) has work.
 *
 * The headless task it starts keeps JavaScript timers running, which React
 * Native otherwise stops as soon as the app leaves the screen: without it
 * nobody would ask the server how far a download is, or start the next one.
 *
 * Downloads show in the app only, so while Connect is on the screen this is a
 * plain service without a notification. Android ends such a service about a
 * minute after the app leaves the screen, and allows one that goes on only
 * with a notification. So it becomes a foreground service, with one still
 * line, when the app leaves the screen, and drops that again when the app is
 * back. Android 12 and later show the line only after ten seconds.
 *
 * All state is touched on the main thread only.
 */
class DownloadService : HeadlessJsTaskService() {
  private var lastStartId = 0
  private var inForeground = false
  private var outOfTime = false

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    lastStartId = startId
    if (reactContext == null) {
      stopSelf(startId)
      return START_NOT_STICKY
    }
    if (current == null) {
      current = this
      startTask(HeadlessJsTaskConfig(TASK, Arguments.createMap(), 0, true))
    }
    // The app left the screen while this was on its way.
    if (!appOnScreen) keepGoingOffScreen()
    // The queue lives in memory, so there is nothing to come back for.
    return START_NOT_STICKY
  }

  /** Ends with stop(), not with the task: a new download may already have started it again. */
  override fun onHeadlessJsTaskFinish(taskId: Int) = Unit

  /** Android 15 allows this kind of service six hours a day. */
  override fun onTimeout(startId: Int, fgsType: Int) {
    Log.w(TAG, "Out of background time")
    outOfTime = true
    backOnScreen()
  }

  override fun onDestroy() {
    if (current === this) current = null
    super.onDestroy()
  }

  private fun finish() {
    if (current === this) current = null
    backOnScreen()
    // With the last start's id: one that is still on its way keeps it alive.
    stopSelf(lastStartId)
  }

  private fun keepGoingOffScreen() {
    if (inForeground || outOfTime) return
    inForeground = try {
      val notification = buildNotification(this)
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
        startForeground(NOTIFICATION_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC)
      } else {
        startForeground(NOTIFICATION_ID, notification)
      }
      true
    } catch (error: Exception) {
      // Android refused: the download goes on for as long as Android lets a plain service.
      Log.w(TAG, "startForeground failed", error)
      false
    }
  }

  private fun backOnScreen() {
    if (!inForeground) return
    inForeground = false
    ServiceCompat.stopForeground(this, ServiceCompat.STOP_FOREGROUND_REMOVE)
  }

  companion object {
    private const val TAG = "DownloadService"
    private const val TASK = "ConnectDownloads"
    private const val CHANNEL_ID = "downloads_active_v1"
    private const val NOTIFICATION_ID = 42011

    private val main = Handler(Looper.getMainLooper())
    private var current: DownloadService? = null
    private var appOnScreen = true

    /** Right away when called on the main thread: leaving the screen must not wait in a queue. */
    private fun onMain(work: () -> Unit) {
      if (Looper.myLooper() == Looper.getMainLooper()) work() else main.post(work)
    }

    /** Does nothing when it runs. Android refuses it when the app is not on screen. */
    fun start(context: Context) {
      main.post {
        if (current != null) return@post
        try {
          context.startService(Intent(context, DownloadService::class.java))
        } catch (error: Exception) {
          Log.w(TAG, "Could not start the download service", error)
        }
      }
    }

    fun stop() {
      main.post { current?.finish() }
    }

    /** From DownloadModule, each time Connect comes to the screen or leaves it. */
    fun setAppOnScreen(onScreen: Boolean) {
      onMain {
        appOnScreen = onScreen
        val service = current ?: return@onMain
        if (onScreen) service.backOnScreen() else service.keepGoingOffScreen()
      }
    }

    /** One still line: no name, no percent, nothing on the lock screen. */
    private fun buildNotification(context: Context): Notification {
      ensureChannel(context)
      val openApp = Intent(context, MainActivity::class.java).apply {
        flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP
      }
      val openPi = PendingIntent.getActivity(
        context, NOTIFICATION_ID, openApp, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
      )
      return NotificationCompat.Builder(context, CHANNEL_ID)
        .setSmallIcon(R.drawable.ic_notification)
        .setContentTitle("Downloads are still going")
        .setCategory(NotificationCompat.CATEGORY_SERVICE)
        .setPriority(NotificationCompat.PRIORITY_LOW)
        .setVisibility(NotificationCompat.VISIBILITY_SECRET)
        .setOngoing(true)
        .setOnlyAlertOnce(true)
        .setShowWhen(false)
        .setContentIntent(openPi)
        .build()
    }

    private fun ensureChannel(context: Context) {
      if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
      val manager = context.getSystemService(NotificationManager::class.java)
      // Asked every time: an app that had the older wording gets the new one.
      manager.createNotificationChannel(
        NotificationChannel(CHANNEL_ID, "Downloads in the background", NotificationManager.IMPORTANCE_LOW).apply {
          description = "One line while downloads go on after you leave Connect. Android needs it to let them finish."
          setSound(null, null)
          enableVibration(false)
          setShowBadge(false)
          lockscreenVisibility = Notification.VISIBILITY_SECRET
        }
      )
    }
  }
}
