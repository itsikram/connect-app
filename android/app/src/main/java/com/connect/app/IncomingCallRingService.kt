package com.connect.app

import android.app.Notification
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.util.Log
import kotlin.concurrent.thread

/** Rings for an incoming call while the app is not on screen, or not running at all. */
class IncomingCallRingService : Service() {
  private var currentNotificationId = DEFAULT_NOTIFICATION_ID
  private var lastStartId = 0
  private var inForeground = false
  private var data: Map<String, String> = emptyMap()
  private val handler = Handler(Looper.getMainLooper())
  private val ringTimeout = Runnable { finishCall() }
  private val askServer = Runnable { askServerNow() }

  override fun onBind(intent: Intent?): IBinder? = null

  override fun onCreate() {
    super.onCreate()
    instance = this
  }

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    lastStartId = startId
    val extras = HashMap<String, String>()
    intent?.extras?.keySet()?.forEach { key ->
      @Suppress("DEPRECATION")
      val value = intent.extras?.get(key)
      if (value != null) extras[key] = value.toString()
    }
    data = extras

    val channelName = extras["channelName"] ?: ""
    currentNotificationId = notificationIdFor(channelName)

    if (!enterForeground(extras)) {
      // Could not become a foreground service: the notification rings by itself.
      IncomingCallNotifier.postWithoutService(this, extras)
      IncomingCallNotifier.launchCallScreen(this, extras)
      stopSelf(startId)
      return START_NOT_STICKY
    }
    inForeground = true

    // Android delivered this to a new process: nothing has been stopped here.
    if (wantedChannel == NOT_KNOWN) wantedChannel = channelName
    // Answered or hung up before Android got round to starting this. It had to
    // become a foreground service first all the same: Android ends the app
    // when one that was asked for is stopped before it did.
    if (wantedChannel != channelName) {
      stopRinging()
      return START_NOT_STICKY
    }

    CallRingPlayer.start(this, extras["ringtoneId"], CallRingPlayer.Owner.SERVICE)
    handler.removeCallbacks(ringTimeout)
    handler.postDelayed(ringTimeout, CALL_RING_DURATION_MS)
    handler.removeCallbacks(askServer)
    handler.postDelayed(askServer, ASK_SERVER_EVERY_MS)
    IncomingCallNotifier.launchCallScreen(this, extras)
    // Not sticky: a restart after the process dies would arrive without the
    // call payload and ring for a call that is long gone.
    return START_NOT_STICKY
  }

  /** The call is over (nobody answered, or it ended elsewhere): stop and forget it. */
  private fun finishCall() {
    IncomingCallStore.discardPendingOpenFor(this, data["callerId"].orEmpty(), data["channelName"])
    IncomingCallNotifier.clearActive()
    LockScreenCallMode.releaseIfNoCall()
    stopRinging()
  }

  /**
   * With the app closed, only a push can say that the call was answered on
   * another device or that the caller hung up, and pushes get lost or come
   * late. So ask the server now and then while it rings.
   */
  private fun askServerNow() {
    val asked = data
    val channelName = asked["channelName"].orEmpty()
    if (channelName.isEmpty()) return
    val context = applicationContext
    thread(name = "call-state") {
      val state = IncomingCallServer.stateOf(context, asked)
      handler.post {
        if (instance !== this || !inForeground || data !== asked || wantedChannel != channelName) return@post
        if (state == "accepted" || state == "finished") {
          Log.i(TAG, "Stopped ringing: the call is $state")
          finishCall()
        } else {
          handler.postDelayed(askServer, ASK_SERVER_EVERY_MS)
        }
      }
    }
  }

  /** Call-style notification first, then a plain one if Android rejects it. */
  private fun enterForeground(data: Map<String, String>): Boolean {
    for (callStyle in listOf(true, false)) {
      try {
        val notification = IncomingCallNotifier.buildNotification(this, data, callStyle = callStyle)
        startForegroundCompat(notification)
        return true
      } catch (error: Exception) {
        Log.e(TAG, "startForeground failed (callStyle=$callStyle)", error)
      }
    }
    return false
  }

  private fun startForegroundCompat(notification: Notification) {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
      startForeground(
        currentNotificationId,
        notification,
        ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK
      )
    } else {
      startForeground(currentNotificationId, notification)
    }
  }

  override fun onDestroy() {
    if (instance === this) instance = null
    stopRingingInternal()
    super.onDestroy()
  }

  private fun stopRinging() {
    stopRingingInternal()
    inForeground = false
    try {
      stopForeground(STOP_FOREGROUND_REMOVE)
    } catch (_: Exception) {
    }
    // Not stopSelf(): another call may have asked for this service meanwhile,
    // and it must still get its turn.
    stopSelf(lastStartId)
  }

  private fun stopRingingInternal() {
    handler.removeCallbacks(ringTimeout)
    handler.removeCallbacks(askServer)
    CallRingPlayer.stop(CallRingPlayer.Owner.SERVICE)
  }

  companion object {
    private const val TAG = "IncomingCallRingService"
    const val DEFAULT_NOTIFICATION_ID = 41001
    // Matches the server's ring timeout (CALL_RING_TIMEOUT_MS, 60 s by default).
    const val CALL_RING_DURATION_MS = 60_000L

    private const val ASK_SERVER_EVERY_MS = 4_000L
    private const val NOT_KNOWN = "?"

    private val main = Handler(Looper.getMainLooper())
    @Volatile private var instance: IncomingCallRingService? = null

    /** The call to ring for; null when none should. */
    @Volatile private var wantedChannel: String? = NOT_KNOWN

    fun notificationIdFor(channelName: String): Int {
      if (channelName.isEmpty()) return DEFAULT_NOTIFICATION_ID
      return DEFAULT_NOTIFICATION_ID + (channelName.hashCode() and 0xfff)
    }

    /** @return false when Android refused to start the foreground service. */
    fun start(context: Context, data: Map<String, String>): Boolean {
      val intent = Intent(context, IncomingCallRingService::class.java)
      IncomingCallStore.putCallExtras(intent, data, "incoming_call", false)
      intent.putExtra(
        IncomingCallNotifier.FULL_SCREEN_KEY,
        if (IncomingCallNotifier.wantsFullScreen(data)) "true" else "false"
      )
      wantedChannel = data["channelName"] ?: ""
      return try {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
          context.startForegroundService(intent)
        } else {
          context.startService(intent)
        }
        true
      } catch (error: Exception) {
        // ForegroundServiceStartNotAllowedException (Android 12+) when the
        // push was not delivered with high priority, or IllegalStateException.
        Log.e(TAG, "Could not start the ring service", error)
        wantedChannel = null
        false
      }
    }

    /** Started but not running yet: it stops itself as soon as it does (onStartCommand). */
    fun stop() {
      wantedChannel = null
      main.post {
        val service = instance
        if (wantedChannel == null && service != null && service.inForeground) service.stopRinging()
      }
    }
  }
}
