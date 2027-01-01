package com.connect.app.bugreport

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.hardware.display.DisplayManager
import android.hardware.display.VirtualDisplay
import android.media.MediaRecorder
import android.media.projection.MediaProjection
import android.media.projection.MediaProjectionManager
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.os.SystemClock
import android.util.DisplayMetrics
import android.util.Log
import android.view.WindowManager
import androidx.core.app.NotificationCompat
import androidx.core.content.IntentCompat
import com.connect.app.R
import java.io.File

/**
 * Records the screen for a bug report (at most two minutes, without sound).
 * Android only allows this from a service with a notification, after its own
 * question. Everything here runs on the main thread.
 */
class ScreenRecordService : Service() {
  /** What the module hears: [onStart] once, then [onEnd] once. */
  interface Listener {
    fun onStart()
    fun onEnd(file: File?, durationMs: Long, error: String?)
  }

  private val main = Handler(Looper.getMainLooper())
  private var projection: MediaProjection? = null
  private var display: VirtualDisplay? = null
  private var recorder: MediaRecorder? = null
  private var file: File? = null
  private var startedAt = 0L
  private var ended = false

  // "Stop" in Android's own controls, or another app took the screen.
  private val projectionCallback = object : MediaProjection.Callback() {
    override fun onStop() = end(null)
  }

  override fun onBind(intent: Intent?): IBinder? = null

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    if (intent?.action == ACTION_STOP) {
      end(null)
      return START_NOT_STICKY
    }
    if (recorder != null) return START_NOT_STICKY
    try {
      showNotification()
      val data = intent?.let { IntentCompat.getParcelableExtra(it, EXTRA_DATA, Intent::class.java) }
      val path = intent?.getStringExtra(EXTRA_FILE)
      if (data == null || path == null) throw IllegalStateException("No permission to record")
      record(intent.getIntExtra(EXTRA_CODE, 0), data, File(path))
    } catch (e: Exception) {
      Log.w(TAG, "recording did not start", e)
      end(e.message ?: "The video could not be started.")
    }
    return START_NOT_STICKY
  }

  private fun record(code: Int, data: Intent, target: File) {
    val manager = getSystemService(Context.MEDIA_PROJECTION_SERVICE) as MediaProjectionManager
    val shared = manager.getMediaProjection(code, data) ?: throw IllegalStateException("No permission to record")
    projection = shared
    shared.registerCallback(projectionCallback, main)

    val (width, height, density) = size()
    target.parentFile?.mkdirs()
    file = target
    val made = newRecorder()
    recorder = made
    made.setVideoSource(MediaRecorder.VideoSource.SURFACE)
    made.setOutputFormat(MediaRecorder.OutputFormat.MPEG_4)
    made.setVideoEncoder(MediaRecorder.VideoEncoder.H264)
    made.setVideoSize(width, height)
    made.setVideoFrameRate(24)
    made.setVideoEncodingBitRate(BITS_PER_SECOND)
    made.setMaxDuration(MAX_MS)
    made.setOutputFile(target.absolutePath)
    made.setOnInfoListener { _, what, _ ->
      if (what == MediaRecorder.MEDIA_RECORDER_INFO_MAX_DURATION_REACHED) end(null)
    }
    made.setOnErrorListener { _, what, _ -> end("The recorder stopped ($what).") }
    made.prepare()
    display = shared.createVirtualDisplay(
      "ConnectBugReport", width, height, density,
      DisplayManager.VIRTUAL_DISPLAY_FLAG_AUTO_MIRROR, made.surface, null, main,
    )
    made.start()
    startedAt = SystemClock.elapsedRealtime()
    listener?.onStart()
  }

  /** At most 1280 on the long side: sharp enough to read, small enough to send. */
  private fun size(): Triple<Int, Int, Int> {
    val metrics = DisplayMetrics()
    @Suppress("DEPRECATION")
    (getSystemService(Context.WINDOW_SERVICE) as WindowManager).defaultDisplay.getRealMetrics(metrics)
    val scale = minOf(1f, 1280f / maxOf(metrics.widthPixels, metrics.heightPixels))
    // Encoders want multiples of 16.
    fun fit(value: Int) = ((value * scale).toInt() / 16 * 16).coerceAtLeast(16)
    return Triple(fit(metrics.widthPixels), fit(metrics.heightPixels), metrics.densityDpi)
  }

  @Suppress("DEPRECATION")
  private fun newRecorder() =
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) MediaRecorder(this) else MediaRecorder()

  private fun end(error: String?) {
    if (ended) return
    ended = true
    val length = if (startedAt > 0) SystemClock.elapsedRealtime() - startedAt else 0
    var problem = error
    try {
      if (startedAt > 0) recorder?.stop()
    } catch (e: RuntimeException) {
      // Stopped before the first picture: the file is empty.
      problem = problem ?: "Nothing was recorded."
    }
    recorder?.release()
    recorder = null
    display?.release()
    display = null
    projection?.unregisterCallback(projectionCallback)
    projection?.stop()
    projection = null
    val made = file?.takeIf { startedAt > 0 && problem == null && it.length() > 0 }
    if (made == null) file?.delete()
    val told = listener
    listener = null
    told?.onEnd(made, length, problem ?: if (made == null) "Nothing was recorded." else null)
    stopForeground(STOP_FOREGROUND_REMOVE)
    stopSelf()
  }

  override fun onDestroy() {
    end(null)
    super.onDestroy()
  }

  /** The app was swiped away: nobody is left to get the video. */
  override fun onTaskRemoved(rootIntent: Intent?) {
    end(null)
  }

  private fun showNotification() {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      getSystemService(NotificationManager::class.java).createNotificationChannel(
        NotificationChannel(CHANNEL, "Bug report video", NotificationManager.IMPORTANCE_LOW),
      )
    }
    val stop = PendingIntent.getService(
      this, 0, Intent(this, ScreenRecordService::class.java).setAction(ACTION_STOP), PendingIntent.FLAG_IMMUTABLE,
    )
    val open = packageManager.getLaunchIntentForPackage(packageName)?.let {
      PendingIntent.getActivity(this, 1, it, PendingIntent.FLAG_IMMUTABLE)
    }
    val notification: Notification = NotificationCompat.Builder(this, CHANNEL)
      .setSmallIcon(R.drawable.ic_notification)
      .setContentTitle("Recording the screen")
      .setContentText("For a bug report. Two minutes at most.")
      .setOngoing(true)
      .setContentIntent(open)
      .addAction(0, "Stop", stop)
      .build()
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
      startForeground(NOTIFICATION, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PROJECTION)
    } else {
      startForeground(NOTIFICATION, notification)
    }
  }

  companion object {
    private const val TAG = "BugReport"
    private const val CHANNEL = "bug_report_video"
    private const val NOTIFICATION = 48231
    private const val ACTION_STOP = "com.connect.app.bugreport.STOP"
    private const val EXTRA_CODE = "code"
    private const val EXTRA_DATA = "data"
    private const val EXTRA_FILE = "file"
    private const val MAX_MS = 2 * 60 * 1000
    private const val BITS_PER_SECOND = 2_500_000

    /** Set while a recording runs (main thread only). */
    var listener: Listener? = null
      private set

    fun start(context: Context, code: Int, data: Intent, file: File, told: Listener) {
      listener = told
      val intent = Intent(context, ScreenRecordService::class.java)
        .putExtra(EXTRA_CODE, code)
        .putExtra(EXTRA_DATA, data)
        .putExtra(EXTRA_FILE, file.absolutePath)
      try {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) context.startForegroundService(intent)
        else context.startService(intent)
      } catch (e: RuntimeException) {
        Log.w(TAG, "service refused", e)
        listener = null
        told.onEnd(null, 0, "The video could not be started.")
      }
    }

    fun stop(context: Context) {
      if (listener == null) return
      context.startService(Intent(context, ScreenRecordService::class.java).setAction(ACTION_STOP))
    }
  }
}
