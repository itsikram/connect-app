package com.connect.app

import android.content.Context
import android.media.AudioAttributes
import android.media.AudioFocusRequest
import android.media.AudioManager
import android.media.MediaPlayer
import android.media.RingtoneManager
import android.net.Uri
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.PowerManager
import android.os.VibrationEffect
import android.os.Vibrator
import android.os.VibratorManager
import android.util.Log

/**
 * The ringtone and vibration of an incoming call, for the call screen in the
 * app and for [IncomingCallRingService] alike. It rings like the phone app
 * does: at the ring volume (not the media volume, which is often 0), silent
 * when the phone is on silent, vibrating only when it is on vibrate.
 *
 * Some phones (HONOR, Huawei) freeze an app in the background a second after it
 * starts ringing. The sound and the vibration go on in the system meanwhile, so
 * neither may repeat without end: the ringtone is played again each time it
 * finishes, which a frozen app cannot do, and the vibration has a fixed length.
 *
 * There is one ring. When the app opens on a call the service already rings
 * for, the app takes the ring over ([Owner]) and it goes on without a gap.
 * All state lives on the main thread.
 */
object CallRingPlayer {
  private const val TAG = "CallRingPlayer"
  private const val DEFAULT_ID = "1"

  enum class Owner { APP, SERVICE }

  private val main = Handler(Looper.getMainLooper())
  private var owner: Owner? = null
  private var ringtoneId = ""
  private var player: MediaPlayer? = null
  private var vibrator: Vibrator? = null
  private var focus: AudioFocusRequest? = null

  private val attributes: AudioAttributes by lazy {
    AudioAttributes.Builder()
      .setUsage(AudioAttributes.USAGE_NOTIFICATION_RINGTONE)
      .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
      .build()
  }

  fun start(context: Context, id: String?, newOwner: Owner) = onMain {
    val wanted = id.orEmpty().filter { it.isDigit() }.ifEmpty { DEFAULT_ID }
    owner = newOwner
    if (player != null && wanted == ringtoneId) return@onMain
    release()
    ringtoneId = wanted
    val app = context.applicationContext
    requestFocus(app)
    play(app, sourcesFor(app, wanted))
    startVibration(app)
  }

  /** Only the one it rings for can stop it: the other may have taken it over. */
  fun stop(oldOwner: Owner) = onMain {
    if (owner == oldOwner) {
      owner = null
      release()
    }
  }

  /** The chosen ringtone, then the default one, then the phone's own. */
  private fun sourcesFor(context: Context, id: String): List<Uri> {
    val own = listOf(id, DEFAULT_ID).distinct().mapNotNull { candidate ->
      val resId = context.resources.getIdentifier("ringtone_$candidate", "raw", context.packageName)
      if (resId == 0) null else Uri.parse("android.resource://${context.packageName}/$resId")
    }
    return own + listOfNotNull(RingtoneManager.getDefaultUri(RingtoneManager.TYPE_RINGTONE))
  }

  /** A ringtone that cannot be played must not leave the call silent: try the next. */
  private fun play(context: Context, sources: List<Uri>) {
    val source = sources.firstOrNull() ?: return
    val next = MediaPlayer()
    player = next
    var failed = false
    val tryNext = { reason: Any? ->
      if (!failed) {
        failed = true
        Log.e(TAG, "Could not play $source: $reason")
        if (player === next) {
          player = null
          try { next.release() } catch (_: Exception) {}
          play(context, sources.drop(1))
        }
      }
    }
    try {
      next.setAudioAttributes(attributes)
      // The screen may be off: without this the ringtone can stall.
      next.setWakeMode(context, PowerManager.PARTIAL_WAKE_LOCK)
      next.setDataSource(context, source)
      next.setOnCompletionListener { done ->
        if (player === done) {
          try { done.start() } catch (error: Exception) { tryNext(error) }
        }
      }
      next.setOnErrorListener { _, what, extra ->
        tryNext("error $what/$extra")
        true
      }
      next.setOnPreparedListener { ready ->
        if (player === ready) {
          try { ready.start() } catch (error: Exception) { tryNext(error) }
        }
      }
      next.prepareAsync()
    } catch (error: Exception) {
      tryNext(error)
    }
  }

  /** Music from any app pauses while the phone rings. */
  private fun requestFocus(context: Context) {
    try {
      val audio = context.getSystemService(Context.AUDIO_SERVICE) as AudioManager
      if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) {
        @Suppress("DEPRECATION")
        audio.requestAudioFocus(legacyFocusListener, AudioManager.STREAM_RING, AudioManager.AUDIOFOCUS_GAIN_TRANSIENT)
        audioManager = audio
        return
      }
      val request = AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT)
        .setAudioAttributes(attributes)
        .build()
      audio.requestAudioFocus(request)
      focus = request
      audioManager = audio
    } catch (error: Exception) {
      Log.w(TAG, "No audio focus for the ringtone", error)
    }
  }

  private var audioManager: AudioManager? = null
  private val legacyFocusListener = AudioManager.OnAudioFocusChangeListener { }

  private fun abandonFocus() {
    val audio = audioManager ?: return
    audioManager = null
    try {
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
        focus?.let { audio.abandonAudioFocusRequest(it) }
      } else {
        @Suppress("DEPRECATION")
        audio.abandonAudioFocus(legacyFocusListener)
      }
    } catch (_: Exception) {
    }
    focus = null
  }

  /** Vibrates as long as a call can ring, like the phone app. Skipped in silent mode. */
  private fun startVibration(context: Context) {
    try {
      val audio = context.getSystemService(Context.AUDIO_SERVICE) as AudioManager
      if (audio.ringerMode == AudioManager.RINGER_MODE_SILENT) return
      val device = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
        (context.getSystemService(Context.VIBRATOR_MANAGER_SERVICE) as VibratorManager).defaultVibrator
      } else {
        @Suppress("DEPRECATION")
        context.getSystemService(Context.VIBRATOR_SERVICE) as Vibrator
      }
      if (!device.hasVibrator()) return
      val times = (IncomingCallRingService.CALL_RING_DURATION_MS / 1600 + 1).toInt()
      val pattern = longArrayOf(0) + LongArray(times * 2) { 800 }
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
        @Suppress("DEPRECATION")
        device.vibrate(VibrationEffect.createWaveform(pattern, -1), attributes)
      } else {
        @Suppress("DEPRECATION")
        device.vibrate(pattern, -1)
      }
      vibrator = device
    } catch (error: Exception) {
      Log.w(TAG, "Could not start ring vibration", error)
    }
  }

  private fun release() {
    try { vibrator?.cancel() } catch (_: Exception) {}
    vibrator = null
    val old = player
    player = null
    ringtoneId = ""
    if (old != null) {
      try { old.stop() } catch (_: Exception) {}
      try { old.release() } catch (_: Exception) {}
    }
    abandonFocus()
  }

  private fun onMain(block: () -> Unit) {
    if (Looper.myLooper() == Looper.getMainLooper()) block() else main.post(block)
  }
}
