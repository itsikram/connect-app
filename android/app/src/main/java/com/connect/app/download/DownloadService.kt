package com.connect.app.download

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.annotation.SuppressLint
import android.content.pm.ServiceInfo
import android.net.wifi.WifiManager
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.PowerManager
import android.util.Log
import androidx.core.app.NotificationCompat
import androidx.core.app.ServiceCompat
import com.connect.app.MainActivity
import com.connect.app.R
import com.connect.app.nearby.TransferService
import com.facebook.react.HeadlessJsTaskService
import com.facebook.react.bridge.Arguments
import com.facebook.react.jstasks.HeadlessJsTaskConfig

/**
 * Runs while the app has work that must go on off the screen: downloads,
 * uploads and Connect Share (src/lib/backgroundWork.ts).
 *
 * The headless task it starts keeps JavaScript timers running, which React
 * Native otherwise stops as soon as the app leaves the screen: without it
 * nobody would ask the server how far a download is, start the next one, or
 * send the post once its photos are up.
 *
 * The work shows in the app only, so while Connect is on the screen this is a
 * plain service without a notification. Android ends such a service about a
 * minute after the app leaves the screen, and allows one that goes on only
 * with a notification. So it becomes a foreground service, with one still
 * line, when the app leaves the screen, and drops that again when the app is
 * back. Android 12 and later show the line only after ten seconds. Connect
 * Share has a notification of its own (TransferService): while that one is
 * up, sharing alone adds no second line.
 *
 * Off the screen it also keeps the processor and the Wi-Fi awake, which a
 * foreground service alone does not: with the screen dark the phone would
 * sleep in the middle of a file.
 *
 * All state is touched on the main thread only.
 */
class DownloadService : HeadlessJsTaskService() {
  private var lastStartId = 0
  private var inForeground = false
  private var outOfTime = false
  private var wakeLock: PowerManager.WakeLock? = null
  private var wifiLock: WifiManager.WifiLock? = null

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
    refresh()
    // The queue lives in memory, so there is nothing to come back for.
    return START_NOT_STICKY
  }

  /** Ends with stop(), not with the task: a new download may already have started it again. */
  override fun onHeadlessJsTaskFinish(taskId: Int) = Unit

  /** Android 15 allows this kind of service six hours a day. */
  override fun onTimeout(startId: Int, fgsType: Int) {
    Log.w(TAG, "Out of background time")
    outOfTime = true
    releaseLocks()
    backOnScreen()
  }

  override fun onDestroy() {
    if (current === this) current = null
    releaseLocks()
    super.onDestroy()
  }

  private fun finish() {
    if (current === this) current = null
    releaseLocks()
    backOnScreen()
    // With the last start's id: one that is still on its way keeps it alive.
    stopSelf(lastStartId)
  }

  /** Brings the service in line with where the app is and what it is doing. */
  private fun refresh() {
    if (appOnScreen) {
      releaseLocks()
      backOnScreen()
      return
    }
    holdLocks()
    if (!needsLine()) backOnScreen()
    else if (inForeground) showLine()
    else keepGoingOffScreen()
  }

  /** The words changed while the line is up. */
  private fun showLine() {
    try {
      getSystemService(NotificationManager::class.java).notify(NOTIFICATION_ID, buildNotification(this))
    } catch (error: Exception) {
      Log.w(TAG, "Could not update the line", error)
    }
  }

  @SuppressLint("WakelockTimeout")
  private fun holdLocks() {
    if (outOfTime) return
    try {
      if (wakeLock == null) {
        val power = getSystemService(Context.POWER_SERVICE) as PowerManager
        wakeLock = power.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "Connect:work").apply {
          setReferenceCounted(false)
          acquire()
        }
      }
      if (wifiLock == null) {
        val wifi = applicationContext.getSystemService(Context.WIFI_SERVICE) as WifiManager
        @Suppress("DEPRECATION")
        wifiLock = wifi.createWifiLock(WifiManager.WIFI_MODE_FULL_HIGH_PERF, "Connect:work").apply {
          setReferenceCounted(false)
          acquire()
        }
      }
    } catch (error: Exception) {
      Log.w(TAG, "Could not keep the phone awake", error)
    }
  }

  private fun releaseLocks() {
    try { wakeLock?.release() } catch (_: Exception) {}
    try { wifiLock?.release() } catch (_: Exception) {}
    wakeLock = null
    wifiLock = null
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
    private var downloads = true
    private var uploads = false
    private var sharing = false

    /** Sharing alone needs no line while Connect Share shows its own. */
    private fun needsLine() = downloads || uploads || !TransferService.isRunning

    private fun title() = when {
      downloads && uploads -> "Downloads and uploads are still going"
      uploads -> "Uploads are still going"
      downloads -> "Downloads are still going"
      sharing -> "Connect Share is still going"
      else -> "Connect is still working"
    }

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
        current?.refresh()
      }
    }

    /** What the work is, for the words of the line. */
    fun setKinds(downloads: Boolean, uploads: Boolean, sharing: Boolean) {
      main.post {
        this.downloads = downloads
        this.uploads = uploads
        this.sharing = sharing
        current?.refresh()
      }
    }

    /**
     * Connect Share's own notification came or is about to go. Called on the
     * main thread before it goes, while Android still lets this one step in.
     */
    fun shareLineChanged() {
      onMain { current?.refresh() }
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
        .setContentTitle(title())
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
        NotificationChannel(CHANNEL_ID, "Downloads and uploads in the background", NotificationManager.IMPORTANCE_LOW).apply {
          description = "One line while downloads, uploads or shared files go on after you leave Connect. Android needs it to let them finish."
          setSound(null, null)
          enableVibration(false)
          setShowBadge(false)
          lockscreenVisibility = Notification.VISIBILITY_SECRET
        }
      )
    }
  }
}
