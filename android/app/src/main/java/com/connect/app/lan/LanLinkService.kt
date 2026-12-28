package com.connect.app.lan

import android.annotation.SuppressLint
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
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
import com.facebook.react.HeadlessJsTaskService
import com.facebook.react.bridge.Arguments
import com.facebook.react.jstasks.HeadlessJsTaskConfig

/**
 * Without internet no push can wake Connect. While this phone is on a network
 * where friends may call or write, this keeps the app working off the screen.
 *
 * Built like download/DownloadService.kt, which explains the ways of Android it
 * lives with: a headless task keeps JavaScript timers going, the service is a
 * plain one on the screen, and shows one still line off the screen. The type is
 * connectedDevice, which has no daily limit; the Google Play version leaves
 * this service out (src/play/AndroidManifest.xml).
 *
 * All state is touched on the main thread only.
 */
class LanLinkService : HeadlessJsTaskService() {
  private var lastStartId = 0
  private var inForeground = false
  private var wakeLock: PowerManager.WakeLock? = null
  private var wifiLock: WifiManager.WifiLock? = null

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    lastStartId = startId
    if (reactContext == null || !wanted) {
      stopSelf(startId)
      return START_NOT_STICKY
    }
    if (current == null) {
      current = this
      startTask(HeadlessJsTaskConfig(TASK, Arguments.createMap(), 0, true))
    }
    refresh()
    return START_NOT_STICKY // the phones this app talks to live in its memory
  }

  /** Ends with stop(), not with the task. */
  override fun onHeadlessJsTaskFinish(taskId: Int) = Unit

  override fun onDestroy() {
    if (current === this) current = null
    releaseLocks()
    super.onDestroy()
  }

  private fun finish() {
    if (current === this) current = null
    releaseLocks()
    backOnScreen()
    stopSelf(lastStartId)
  }

  private fun refresh() {
    if (appOnScreen) {
      releaseLocks()
      backOnScreen()
      return
    }
    if (awake) holdLocks() else releaseLocks()
    keepGoingOffScreen()
  }

  @SuppressLint("WakelockTimeout")
  private fun holdLocks() {
    try {
      if (wakeLock == null) {
        val power = getSystemService(Context.POWER_SERVICE) as PowerManager
        wakeLock = power.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "Connect:lan").apply {
          setReferenceCounted(false)
          acquire()
        }
      }
      if (wifiLock == null) {
        val wifi = applicationContext.getSystemService(Context.WIFI_SERVICE) as WifiManager
        @Suppress("DEPRECATION")
        wifiLock = wifi.createWifiLock(WifiManager.WIFI_MODE_FULL_HIGH_PERF, "Connect:lan").apply {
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
    if (inForeground) return
    inForeground = try {
      val notification = buildNotification(this)
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
        startForeground(NOTIFICATION_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_CONNECTED_DEVICE)
      } else {
        startForeground(NOTIFICATION_ID, notification)
      }
      true
    } catch (error: Exception) {
      // Android refused: friends reach this phone for as long as a plain service lasts.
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
    private const val TAG = "LanLinkService"
    private const val TASK = "ConnectLanLink"
    private const val CHANNEL_ID = "without_internet_v1"
    private const val NOTIFICATION_ID = 42012

    private val main = Handler(Looper.getMainLooper())
    private var current: LanLinkService? = null
    private var appOnScreen = true
    private var wanted = false
    private var awake = false
    private var title = ""
    private var text = ""

    private fun onMain(work: () -> Unit) {
      if (Looper.myLooper() == Looper.getMainLooper()) work() else main.post(work)
    }

    /** Android refuses it when the app is not on screen, and always in a build without the service. */
    fun start(context: Context, awake: Boolean, title: String, text: String) {
      main.post {
        wanted = true
        this.awake = awake
        this.title = title
        this.text = text
        current?.let { return@post it.refresh() }
        try {
          context.startService(Intent(context, LanLinkService::class.java))
        } catch (error: Exception) {
          Log.w(TAG, "Could not start", error)
        }
      }
    }

    fun stop() {
      main.post {
        wanted = false
        current?.finish()
      }
    }

    fun setAppOnScreen(onScreen: Boolean) {
      onMain {
        appOnScreen = onScreen
        current?.refresh()
      }
    }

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
        .setContentTitle(title)
        .setContentText(text)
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
      context.getSystemService(NotificationManager::class.java).createNotificationChannel(
        NotificationChannel(CHANNEL_ID, "Works without internet", NotificationManager.IMPORTANCE_LOW).apply {
          description = "One line while friends on the same Wi-Fi can reach you without internet and Connect is not open."
          setSound(null, null)
          enableVibration(false)
          setShowBadge(false)
          lockscreenVisibility = Notification.VISIBILITY_SECRET
        }
      )
    }
  }
}
