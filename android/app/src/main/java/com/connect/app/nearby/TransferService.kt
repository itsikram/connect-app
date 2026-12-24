package com.connect.app.nearby

import android.annotation.SuppressLint
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.net.wifi.WifiManager
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.os.PowerManager
import android.util.Log
import androidx.core.app.NotificationCompat
import com.connect.app.MainActivity
import com.connect.app.R
import com.connect.app.download.DownloadService

/**
 * Foreground service while Connect Share is sending or receiving, so the
 * transfer goes on with the screen off or another app open. It also keeps
 * the Wi-Fi at full speed and the CPU awake for that time.
 *
 * It also runs while the app says it is busy with a share that moves no
 * bytes yet or any more (setBusy): waiting for the other person to accept,
 * or for their phone to say it has everything. Android refuses to start a
 * foreground service once the app is off the screen, so it has to be up
 * before the person leaves, not when the answer comes.
 */
class TransferService : Service() {
  private var wifiLock: WifiManager.WifiLock? = null
  private var wakeLock: PowerManager.WakeLock? = null

  override fun onBind(intent: Intent?): IBinder? = null

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    if (!enterForeground(build(this))) {
      stopSelf()
      return START_NOT_STICKY
    }
    running = this
    holdLocks()
    DownloadService.shareLineChanged()
    if (idle) leave()
    return START_NOT_STICKY
  }

  override fun onTimeout(startId: Int, fgsType: Int) {
    Log.w(TAG, "Out of background time")
    Transfers.list().forEach { it.abort() }
    // Not started again today: Android would refuse it.
    busy = false
    leave()
  }

  /** Stops, letting the app's other background line step in first. */
  private fun leave() {
    if (running === this) running = null
    DownloadService.shareLineChanged()
    stopSelf()
  }

  override fun onDestroy() {
    if (running === this) running = null
    releaseLocks()
    super.onDestroy()
  }

  @SuppressLint("WakelockTimeout")
  private fun holdLocks() {
    try {
      if (wifiLock == null) {
        val wifi = applicationContext.getSystemService(Context.WIFI_SERVICE) as WifiManager
        @Suppress("DEPRECATION")
        val mode = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) WifiManager.WIFI_MODE_FULL_LOW_LATENCY else WifiManager.WIFI_MODE_FULL_HIGH_PERF
        wifiLock = wifi.createWifiLock(mode, "Connect:share").apply { setReferenceCounted(false); acquire() }
      }
      if (wakeLock == null) {
        val power = getSystemService(Context.POWER_SERVICE) as PowerManager
        wakeLock = power.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "Connect:share").apply { setReferenceCounted(false); acquire() }
      }
    } catch (error: Exception) {
      Log.w(TAG, "locks", error)
    }
  }

  private fun releaseLocks() {
    try { wifiLock?.release() } catch (_: Exception) {}
    try { wakeLock?.release() } catch (_: Exception) {}
    wifiLock = null
    wakeLock = null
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
    private const val TAG = "ConnectShare"
    private const val CHANNEL = "connect_share_v1"
    private const val NOTIFICATION_ID = 47317
    @Volatile private var running: TransferService? = null
    @Volatile private var starting = false
    /** The app waits for the other phone: see the class comment. */
    @Volatile private var busy = false

    private val idle: Boolean get() = Transfers.isEmpty && !busy

    val isRunning: Boolean get() = running != null

    fun setBusy(value: Boolean) {
      if (busy == value) return
      busy = value
      update()
    }

    private val main = Handler(Looper.getMainLooper())
    @Volatile private var lastUpdate = 0L

    /** Called whenever transfers change: starts, updates or stops the service. */
    fun update() {
      val context = Transfers.appContext ?: return
      val now = System.currentTimeMillis()
      if (!idle && running != null && now - lastUpdate < 1000) return
      lastUpdate = now
      main.post {
        val service = running
        if (idle) {
          service?.leave()
          starting = false
          return@post
        }
        if (service == null) {
          if (starting) return@post
          starting = true
          try {
            val intent = Intent(context, TransferService::class.java)
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) context.startForegroundService(intent) else context.startService(intent)
          } catch (error: Exception) {
            // Android 12+ refuses from the background; the transfer still runs
            // while the app is open.
            Log.w(TAG, "start refused", error)
          }
          main.postDelayed({ starting = false }, 3000)
        } else {
          try {
            val manager = service.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
            manager.notify(NOTIFICATION_ID, build(service))
          } catch (_: Exception) {}
        }
      }
    }

    private fun build(context: Context): Notification {
      val manager = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && manager.getNotificationChannel(CHANNEL) == null) {
        manager.createNotificationChannel(
          NotificationChannel(CHANNEL, "Connect Share transfers", NotificationManager.IMPORTANCE_LOW).apply {
            description = "Shows files being sent or received with Connect Share"
            setShowBadge(false)
          },
        )
      }
      val list = Transfers.list()
      val sending = list.count { it.direction == "send" }
      val receiving = list.size - sending
      val total = list.sumOf { it.total }
      val bytes = list.sumOf { it.bytes }
      val percent = if (total > 0) ((bytes * 100) / total).toInt().coerceIn(0, 100) else 0
      val one = list.singleOrNull()
      if (list.isEmpty()) {
        return NotificationCompat.Builder(context, CHANNEL)
          .setSmallIcon(R.drawable.ic_notification)
          .setContentTitle("Connect Share")
          .setContentText("Waiting for the other phone")
          .setOnlyAlertOnce(true)
          .setOngoing(true)
          .setSilent(true)
          .setCategory(NotificationCompat.CATEGORY_PROGRESS)
          .setProgress(0, 0, true)
          .setContentIntent(openApp(context))
          .build()
      }
      val title = when {
        one != null && one.direction == "send" -> "Sending to ${one.peerName}"
        one != null -> "Receiving from ${one.peerName}"
        sending > 0 && receiving > 0 -> "Sending and receiving files"
        sending > 0 -> "Sending files"
        else -> "Receiving files"
      }
      val files = list.sumOf { it.files.size }
      val text = "$files file${if (files == 1) "" else "s"} · $percent%"
      return NotificationCompat.Builder(context, CHANNEL)
        .setSmallIcon(R.drawable.ic_notification)
        .setContentTitle(title)
        .setContentText(text)
        .setOnlyAlertOnce(true)
        .setOngoing(true)
        .setSilent(true)
        .setCategory(NotificationCompat.CATEGORY_PROGRESS)
        .setProgress(100, percent, total <= 0)
        .setContentIntent(openApp(context))
        .build()
    }

    private fun openApp(context: Context): PendingIntent = PendingIntent.getActivity(
      context, 47317,
      Intent(context, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP),
      PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
    )
  }
}
