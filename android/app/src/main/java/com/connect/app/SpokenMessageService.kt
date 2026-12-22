package com.connect.app

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.media.AudioAttributes
import android.media.AudioFocusRequest
import android.media.AudioManager
import android.media.MediaPlayer
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.os.PowerManager
import android.speech.tts.TextToSpeech
import android.speech.tts.UtteranceProgressListener
import android.util.Log
import androidx.core.app.NotificationCompat
import java.util.Locale

/**
 * Reads a "speak message" aloud (text through Android's TextToSpeech, or a
 * voice message through MediaPlayer) when it arrives by push while the app is
 * in the background, locked or closed.
 *
 * In the foreground the JS app plays it from the socket event
 * (speakMessagePlayback.ts). In the background the React Native runtime is
 * frozen or gone, and the push used to end up as a plain "Connect"
 * notification instead of being spoken. A short media-playback foreground
 * service is what Android allows to play audio from a high-priority push,
 * and it keeps the process alive until playback ends.
 */
class SpokenMessageService : Service() {
  private val handler = Handler(Looper.getMainLooper())
  private var tts: TextToSpeech? = null
  private var ttsReady = false
  private var pendingText: String? = null
  private var player: MediaPlayer? = null
  private var audioCandidates: MutableList<Uri> = mutableListOf()
  private var audioHeaders: Map<String, String> = emptyMap()
  private var focusRequest: AudioFocusRequest? = null
  private var wakeLock: PowerManager.WakeLock? = null
  // Each request bumps this; callbacks of an interrupted request are ignored.
  private var generation = 0

  private val giveUp = Runnable { finish() }

  override fun onBind(intent: Intent?): IBinder? = null

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    if (intent?.action == ACTION_STOP) {
      finish()
      return START_NOT_STICKY
    }
    val message = intent?.getStringExtra(EXTRA_MESSAGE).orEmpty().trim()
    val attachment = intent?.getStringExtra(EXTRA_ATTACHMENT).orEmpty().trim()
    val isAudio = intent?.getBooleanExtra(EXTRA_AUDIO, false) == true && attachment.isNotEmpty()

    if (!enterForeground(buildNotification(isAudio))) {
      stopSelf()
      return START_NOT_STICKY
    }
    isPlaying = true
    if ((!isAudio && message.isEmpty()) || isBusyWithCall()) {
      finish()
      return START_NOT_STICKY
    }

    // A newer request replaces whatever is still playing (as in the app).
    stopPlayback()
    val current = ++generation
    acquireWakeLock()
    handler.removeCallbacks(giveUp)
    handler.postDelayed(giveUp, MAX_PLAYBACK_MS)

    if (isAudio) {
      playAudio(attachment, current, intent?.getStringExtra(EXTRA_ACCOUNT))
    } else {
      speakText(message, current)
    }
    return START_NOT_STICKY
  }

  // --- Text -------------------------------------------------------------

  private fun speakText(text: String, current: Int) {
    val engine = tts
    if (engine != null && ttsReady) {
      speakNow(engine, text, current)
      return
    }
    pendingText = text
    if (engine != null) return // still initialising; onInit speaks it
    tts = TextToSpeech(applicationContext) { status ->
      handler.post {
        val ready = tts
        if (status != TextToSpeech.SUCCESS || ready == null) {
          Log.w(TAG, "TextToSpeech unavailable ($status)")
          finish()
          return@post
        }
        ttsReady = true
        ready.setOnUtteranceProgressListener(object : UtteranceProgressListener() {
          override fun onStart(utteranceId: String?) {}
          override fun onDone(utteranceId: String?) = onUtteranceEnded(utteranceId)
          @Deprecated("Deprecated in Java")
          override fun onError(utteranceId: String?) = onUtteranceEnded(utteranceId)
          override fun onError(utteranceId: String?, errorCode: Int) = onUtteranceEnded(utteranceId)
          override fun onStop(utteranceId: String?, interrupted: Boolean) = onUtteranceEnded(utteranceId)
        })
        val queued = pendingText
        pendingText = null
        if (queued != null) speakNow(ready, queued, generation) else finish()
      }
    }
  }

  private fun onUtteranceEnded(utteranceId: String?) {
    handler.post {
      if (utteranceId == utteranceIdFor(generation)) finish()
    }
  }

  private fun speakNow(engine: TextToSpeech, text: String, current: Int) {
    if (current != generation) return
    engine.setLanguage(pickLocale(engine, text))
    engine.setSpeechRate(1f)
    engine.setPitch(1f)
    engine.setAudioAttributes(mediaAttributes())
    requestFocus()
    val params = Bundle().apply { putFloat(TextToSpeech.Engine.KEY_PARAM_VOLUME, 1f) }
    val result = engine.speak(text, TextToSpeech.QUEUE_FLUSH, params, utteranceIdFor(current))
    if (result != TextToSpeech.SUCCESS) {
      Log.w(TAG, "TextToSpeech.speak failed ($result)")
      finish()
    }
  }

  /** Bengali text in a Bengali voice when one is installed, as in the app. */
  private fun pickLocale(engine: TextToSpeech, text: String): Locale {
    val candidates = if (BENGALI.containsMatchIn(text)) {
      listOf(Locale("bn", "BD"), Locale("bn", "IN"), Locale("bn"), Locale.US)
    } else {
      listOf(Locale.US, Locale.ENGLISH)
    }
    return candidates.firstOrNull {
      try {
        engine.isLanguageAvailable(it) >= TextToSpeech.LANG_AVAILABLE
      } catch (_: Exception) {
        false
      }
    } ?: Locale.getDefault()
  }

  // --- Voice messages ------------------------------------------------------

  private fun playAudio(attachment: String, current: Int, accountId: String?) {
    val drive = DRIVE_CHAT.matchEntire(attachment)
    if (drive != null) {
      // Kept in the sender's Google Drive: the server streams it to the
      // chat's participants, so it needs this user's session token.
      val apiBase = AccountStore.apiBaseUrl(this).trimEnd('/')
      val token = AccountStore.tokenFor(this, accountId)
      if (apiBase.isEmpty() || token.isEmpty()) {
        Log.w(TAG, "No session saved for a Drive voice message")
        finish()
        return
      }
      audioHeaders = mapOf("Authorization" to token)
      audioCandidates = mutableListOf(Uri.parse("$apiBase/personal-drive/files/${drive.groupValues[1]}"))
    } else {
      audioHeaders = emptyMap()
      audioCandidates = playableUrls(attachment).map { Uri.parse(it) }.toMutableList()
    }
    requestFocus()
    playNextCandidate(current)
  }

  private fun playNextCandidate(current: Int) {
    if (current != generation) return
    releasePlayer()
    val uri = if (audioCandidates.isEmpty()) null else audioCandidates.removeAt(0)
    if (uri == null) {
      Log.w(TAG, "Could not play the voice message")
      finish()
      return
    }
    val media = MediaPlayer()
    player = media
    try {
      media.setAudioAttributes(mediaAttributes())
      media.setWakeMode(applicationContext, PowerManager.PARTIAL_WAKE_LOCK)
      media.setOnPreparedListener { if (current == generation) it.start() }
      media.setOnCompletionListener { if (current == generation) finish() }
      media.setOnErrorListener { _, what, extra ->
        Log.w(TAG, "Voice message playback error ($what/$extra) for $uri")
        handler.post { playNextCandidate(current) }
        true
      }
      media.setDataSource(applicationContext, uri, audioHeaders)
      media.prepareAsync()
    } catch (error: Exception) {
      Log.w(TAG, "Voice message source failed: $uri", error)
      handler.post { playNextCandidate(current) }
    }
  }

  // --- Lifecycle helpers -----------------------------------------------------

  private fun mediaAttributes(): AudioAttributes =
    AudioAttributes.Builder()
      .setUsage(AudioAttributes.USAGE_MEDIA)
      .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
      .build()

  /** Other apps' audio is lowered, not stopped, while the message plays. */
  private fun requestFocus() {
    if (focusRequest != null) return
    val manager = getSystemService(Context.AUDIO_SERVICE) as AudioManager
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      val request = AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT_MAY_DUCK)
        .setAudioAttributes(mediaAttributes())
        .setOnAudioFocusChangeListener { }
        .build()
      focusRequest = request
      manager.requestAudioFocus(request)
    } else {
      @Suppress("DEPRECATION")
      manager.requestAudioFocus(null, AudioManager.STREAM_MUSIC, AudioManager.AUDIOFOCUS_GAIN_TRANSIENT_MAY_DUCK)
    }
  }

  private fun abandonFocus() {
    val manager = getSystemService(Context.AUDIO_SERVICE) as AudioManager
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      focusRequest?.let { manager.abandonAudioFocusRequest(it) }
    } else {
      @Suppress("DEPRECATION")
      manager.abandonAudioFocus(null)
    }
    focusRequest = null
  }

  /** Never talk over a phone call or an app call. */
  private fun isBusyWithCall(): Boolean {
    if (OngoingCallService.isRunning) return true
    val manager = getSystemService(Context.AUDIO_SERVICE) as AudioManager
    return when (manager.mode) {
      AudioManager.MODE_IN_CALL, AudioManager.MODE_IN_COMMUNICATION, AudioManager.MODE_RINGTONE -> true
      else -> false
    }
  }

  private fun acquireWakeLock() {
    if (wakeLock?.isHeld == true) return
    val power = getSystemService(Context.POWER_SERVICE) as PowerManager
    wakeLock = power.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "Connect:SpokenMessage").apply {
      setReferenceCounted(false)
      acquire(MAX_PLAYBACK_MS + 5_000)
    }
  }

  private fun releasePlayer() {
    player?.let {
      try {
        it.stop()
      } catch (_: Exception) {
      }
      it.release()
    }
    player = null
  }

  private fun stopPlayback() {
    pendingText = null
    try {
      tts?.stop()
    } catch (_: Exception) {
    }
    releasePlayer()
  }

  private fun finish() {
    isPlaying = false
    handler.removeCallbacks(giveUp)
    generation += 1
    stopPlayback()
    abandonFocus()
    wakeLock?.let { if (it.isHeld) it.release() }
    wakeLock = null
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
      stopForeground(STOP_FOREGROUND_REMOVE)
    } else {
      @Suppress("DEPRECATION")
      stopForeground(true)
    }
    stopSelf()
  }

  override fun onDestroy() {
    isPlaying = false
    handler.removeCallbacksAndMessages(null)
    stopPlayback()
    abandonFocus()
    wakeLock?.let { if (it.isHeld) it.release() }
    tts?.shutdown()
    tts = null
    super.onDestroy()
  }

  private fun enterForeground(notification: Notification): Boolean =
    try {
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
        startForeground(NOTIFICATION_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK)
      } else {
        startForeground(NOTIFICATION_ID, notification)
      }
      true
    } catch (error: Exception) {
      Log.w(TAG, "startForeground failed", error)
      false
    }

  private fun buildNotification(isAudio: Boolean): Notification {
    ensureChannel()
    val openApp = Intent(this, MainActivity::class.java).apply {
      flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP
    }
    val openPi = PendingIntent.getActivity(
      this, NOTIFICATION_ID, openApp, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
    )
    val stopPi = PendingIntent.getService(
      this,
      NOTIFICATION_ID + 1,
      Intent(this, SpokenMessageService::class.java).setAction(ACTION_STOP),
      PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
    )
    return NotificationCompat.Builder(this, CHANNEL_ID)
      .setSmallIcon(R.drawable.ic_notification)
      .setContentTitle("Connect")
      .setContentText(if (isAudio) "Playing a voice message" else "Reading a message aloud")
      .setCategory(NotificationCompat.CATEGORY_SERVICE)
      .setPriority(NotificationCompat.PRIORITY_LOW)
      .setSilent(true)
      .setOngoing(true)
      .setContentIntent(openPi)
      .addAction(0, "Stop", stopPi)
      .build()
  }

  private fun ensureChannel() {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
    val manager = getSystemService(NotificationManager::class.java)
    if (manager.getNotificationChannel(CHANNEL_ID) != null) return
    manager.createNotificationChannel(
      NotificationChannel(CHANNEL_ID, "Spoken messages", NotificationManager.IMPORTANCE_LOW).apply {
        description = "Shown while a message is read aloud or a voice message plays"
        setSound(null, null)
        enableVibration(false)
        setShowBadge(false)
      }
    )
  }

  companion object {
    private const val TAG = "SpokenMessageService"

    /** A message is being read out (the walkie-talkie does not talk over it). */
    @Volatile
    var isPlaying: Boolean = false
      private set
    private const val CHANNEL_ID = "spoken_messages_v1"
    private const val NOTIFICATION_ID = 42011
    private const val ACTION_STOP = "com.connect.app.STOP_SPOKEN_MESSAGE"
    private const val EXTRA_MESSAGE = "message"
    private const val EXTRA_ATTACHMENT = "attachment"
    private const val EXTRA_AUDIO = "isAudio"
    private const val EXTRA_ACCOUNT = "accountId"
    // Long voice messages still end; a stuck engine cannot keep the service up.
    private const val MAX_PLAYBACK_MS = 5 * 60 * 1000L
    // The push lives for an hour; a message read out much later is confusing.
    private const val MAX_AGE_MS = 2 * 60 * 1000L

    private val BENGALI = Regex("[\\u0980-\\u09FF]")
    private val DRIVE_CHAT = Regex("^drive-chat:([a-f0-9]{32}):(image|file|voice)$")
    private val NATIVE_EXT = Regex("\\.(mp3|m4a|aac|mp4|wav)(\\?|$)", RegexOption.IGNORE_CASE)
    private val INCOMPATIBLE_EXT = Regex("\\.(webm|ogg|oga|opus)(\\?|$)", RegexOption.IGNORE_CASE)
    private val CLOUDINARY_UPLOAD =
      Regex("^(https?://res\\.cloudinary\\.com/[^/]+/)(video|raw|image)/upload/(.+)$", RegexOption.IGNORE_CASE)

    private fun utteranceIdFor(generation: Int) = "connect-speak-$generation"

    /** Same audio detection as the app and the server. */
    fun isAudioAttachment(url: String?): Boolean {
      if (url.isNullOrBlank()) return false
      if (DRIVE_CHAT.matchEntire(url)?.groupValues?.get(2) == "voice") return true
      val lower = url.lowercase(Locale.ROOT)
      return NATIVE_EXT.containsMatchIn(lower) ||
        INCOMPATIBLE_EXT.containsMatchIn(lower) ||
        lower.contains("/audio/") ||
        lower.contains("voice-") ||
        (Regex("/(video|raw)/upload/").containsMatchIn(lower) && Regex("voice[-_]").containsMatchIn(lower))
    }

    /**
     * Same order as voiceMessageAudio.toNativePlayableAudioUrls: an MP3
     * rendition from Cloudinary first for web-recorded WebM/Ogg, then the
     * original file.
     */
    fun playableUrls(url: String): List<String> {
      val urls = LinkedHashSet<String>()
      if (NATIVE_EXT.containsMatchIn(url) && !INCOMPATIBLE_EXT.containsMatchIn(url)) return listOf(url)
      CLOUDINARY_UPLOAD.matchEntire(url)?.let { match ->
        val prefix = match.groupValues[1]
        val rest = match.groupValues[3]
        val queryAt = rest.indexOf('?')
        val path = if (queryAt >= 0) rest.substring(0, queryAt) else rest
        val query = if (queryAt >= 0) rest.substring(queryAt) else ""
        val base = path.replace(Regex("\\.[a-z0-9]+$", RegexOption.IGNORE_CASE), "")
        listOf("mp3", "m4a").forEach { urls.add("${prefix}video/upload/f_$it,q_auto/$base.$it$query") }
      }
      urls.add(url)
      return urls.toList()
    }

    /**
     * Plays a speak_message push. Returns false when it cannot be played here
     * (empty, too old, or Android refused the service) so the caller can fall
     * back to a notification.
     */
    fun start(context: Context, data: Map<String, String>, sentAtMs: Long): Boolean {
      if (sentAtMs > 0 && System.currentTimeMillis() - sentAtMs > MAX_AGE_MS) return true
      val attachment = data["attachment"].orEmpty()
      val isAudio = data["messageType"] == "audio" || isAudioAttachment(attachment)
      val message = (data["message"] ?: data["text"] ?: data["body"]).orEmpty()
      if (isAudio && attachment.isBlank()) return true
      if (!isAudio && message.isBlank()) return true
      val intent = Intent(context, SpokenMessageService::class.java)
        .putExtra(EXTRA_MESSAGE, message)
        .putExtra(EXTRA_ATTACHMENT, attachment)
        .putExtra(EXTRA_AUDIO, isAudio)
        .putExtra(EXTRA_ACCOUNT, data["accountId"])
      return try {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
          context.startForegroundService(intent)
        } else {
          context.startService(intent)
        }
        true
      } catch (error: Exception) {
        Log.w(TAG, "Could not start spoken message playback", error)
        false
      }
    }
  }
}
