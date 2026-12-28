package com.connect.app.assistant

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.ServiceInfo
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.drawable.Icon
import android.media.AudioAttributes
import android.media.AudioFocusRequest
import android.media.AudioManager
import android.media.MediaMetadata
import android.media.MediaPlayer
import android.media.session.MediaSession
import android.media.session.PlaybackState
import android.net.Uri
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.os.PowerManager
import android.util.Log
import com.connect.app.R
import org.json.JSONObject
import java.io.File
import java.net.HttpURLConnection
import java.net.URL
import java.security.MessageDigest
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import kotlin.concurrent.thread

/**
 * The Music widget. Connect's player lives in the app's own code, so:
 *  - while the app runs and has a player, the widget's buttons are passed on
 *    to it ([bridge]), and it tells what it plays ([mirror]);
 *  - otherwise a small player of the phone's own ([AssistantMusicService])
 *    plays the same list, from where the app's player stopped. When the app's
 *    player starts again it stops this one ([stop]) and asks how far it got
 *    ([take]).
 */
object AssistantMusic {
  const val TOGGLE = "toggle"
  const val NEXT = "next"
  const val PREV = "prev"
  const val STOP = "stop"

  class Track(val id: String, val url: String, val title: String, val cover: String?)

  /** [alive]: the app's own player can take the buttons right now. */
  class Now(val tracks: List<Track>, val index: Int, val position: Double, val playing: Boolean, val alive: Boolean) {
    val track: Track? get() = tracks.getOrNull(index)
  }

  private const val TAG = "ConnectAssistant"
  private const val PREFS = "connect_assistant_music"
  private const val KEY_MIRROR = "mirror"
  private const val KEY_MIRROR_AT = "mirror_at"
  private const val KEY_OWN = "own"
  private const val MAX_TRACKS = 200
  private const val COVER_PX = 160
  private const val MAX_COVER_BYTES = 3 * 1024 * 1024
  private const val KEPT_COVERS = 30

  /** Set while React Native runs: hands a button to the app's player. */
  @Volatile
  var bridge: ((String) -> Unit)? = null

  /** The phone's own small player, while it is in use. */
  @Volatile
  internal var service: AssistantMusicService? = null

  private fun prefs(context: Context) =
    context.applicationContext.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

  /**
   * From the app's player: {"items": [{"id", "url", "title", "cover"}],
   * "index", "position", "playing", "alive"}; empty when there is nothing, or
   * nobody is signed in. "items" is the player's list as it is: a track the
   * phone cannot play without the app has an empty "url".
   */
  fun mirror(context: Context, json: String) {
    val valid = try {
      json.isNotBlank() && JSONObject(json).has("items")
    } catch (_: Exception) {
      false
    }
    val prefs = prefs(context)
    val editor = prefs.edit()
    if (valid) {
      val moved = prefs.contains(KEY_MIRROR) && withoutPlace(prefs.getString(KEY_MIRROR, null)) == withoutPlace(json)
      editor.putString(KEY_MIRROR, json).putLong(KEY_MIRROR_AT, System.currentTimeMillis())
      if (moved) {
        // Only the place in the song moved: nothing to draw again.
        editor.apply()
        return
      }
    } else {
      editor.remove(KEY_MIRROR).remove(KEY_MIRROR_AT).remove(KEY_OWN)
      stop(context)
    }
    editor.apply()
    AssistantWidget.refresh(context.applicationContext)
  }

  /** What the widget draws of a mirror: all of it but how far the song is. */
  private fun withoutPlace(json: String?): String? = try {
    JSONObject(json ?: "").apply { remove("position") }.toString()
  } catch (_: Exception) {
    null
  }

  private fun playable(url: String) =
    url.startsWith("https://") || url.startsWith("http://") || url.startsWith("file://") || url.startsWith("content://")

  /**
   * What the widget shows. While the app's player is there it is that player's
   * list as it is; otherwise only what the small player can play by itself.
   * [forOwn]: for the small player, whatever the app's player says of itself.
   */
  fun now(context: Context, forOwn: Boolean = false): Now {
    val prefs = prefs(context)
    val mirror = try {
      JSONObject(prefs.getString(KEY_MIRROR, null) ?: "{}")
    } catch (_: Exception) {
      JSONObject()
    }
    val alive = !forOwn && bridge != null && mirror.optBoolean("alive")
    val tracks = ArrayList<Track>()
    val items = mirror.optJSONArray("items")
    // The place in the app's list, counted in the tracks this player can play.
    // A song it cannot play gives its place to the next one, from the start.
    var index = -1
    var same = false
    val wanted = mirror.optInt("index")
    for (i in 0 until (items?.length() ?: 0)) {
      if (tracks.size >= MAX_TRACKS) break
      val item = items?.optJSONObject(i) ?: continue
      val url = item.optString("url")
      if (!alive && !playable(url)) continue
      if (index < 0 && i >= wanted) {
        index = tracks.size
        same = i == wanted
      }
      val cover = if (item.isNull("cover")) null else item.optString("cover").ifBlank { null }
      tracks.add(Track(item.optString("id"), url, item.optString("title").trim().take(200), cover))
    }
    if (index < 0) index = 0
    service?.takeIf { it.inUse }?.let { own ->
      return Now(own.tracks, own.index, own.position, own.playing, alive = false)
    }
    // The small player went further than the app's own had got: go on there.
    val own = try {
      JSONObject(prefs.getString(KEY_OWN, null) ?: "{}")
    } catch (_: Exception) {
      JSONObject()
    }
    if (!alive && own.optLong("at") > prefs.getLong(KEY_MIRROR_AT, 0L)) {
      val place = tracks.indexOfFirst { it.id.isNotEmpty() && it.id == own.optString("id") }
        .takeIf { it >= 0 } ?: own.optInt("index")
      if (place in tracks.indices) return Now(tracks, place, own.optDouble("position", 0.0), false, false)
    }
    // "Playing" from an app that is gone is old news.
    val position = if (same) mirror.optDouble("position", 0.0) else 0.0
    return Now(tracks, index, position, alive && mirror.optBoolean("playing"), alive)
  }

  /** true: the app's own player took the button. */
  internal fun forward(context: Context, command: String): Boolean {
    val bridge = bridge ?: return false
    if (command == STOP || !now(context).alive) return false
    return try {
      bridge(command)
      true
    } catch (e: Exception) {
      Log.w(TAG, "The app's player did not take a widget button", e)
      false
    }
  }

  /** A button of the widget, or of the player's notification. */
  fun button(context: Context, command: String): PendingIntent {
    val intent = Intent(context, AssistantMusicService::class.java).setAction(AssistantMusicService.ACTION + command)
    val flags = PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
    return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      PendingIntent.getForegroundService(context, 0, intent, flags)
    } else {
      PendingIntent.getService(context, 0, intent, flags)
    }
  }

  /** The app's own player is about to play: two songs at once would be noise. */
  fun stop(context: Context) {
    val service = service ?: return
    if (Looper.myLooper() == Looper.getMainLooper()) {
      service.quit()
      return
    }
    // Waited for, so that [take] right after knows how far it got.
    val stopped = CountDownLatch(1)
    Handler(Looper.getMainLooper()).post {
      try {
        service.quit()
      } finally {
        stopped.countDown()
      }
    }
    try {
      stopped.await(1, TimeUnit.SECONDS)
    } catch (_: InterruptedException) {
      // It stops a moment later.
    }
  }

  internal fun keepOwn(context: Context, id: String, index: Int, position: Double) {
    val own = JSONObject().put("id", id).put("index", index).put("position", position).put("at", System.currentTimeMillis())
    prefs(context).edit().putString(KEY_OWN, own.toString()).apply()
  }

  /** How far the small player got since the app last looked, once: {"id", "index", "position", "at"}. */
  @Synchronized
  fun take(context: Context): String? {
    val prefs = prefs(context)
    val own = prefs.getString(KEY_OWN, null) ?: return null
    prefs.edit().remove(KEY_OWN).apply()
    return own
  }

  // ---- Covers ----

  private val fetching = HashSet<String>()

  private fun coverFile(context: Context, url: String): File? = when {
    url.startsWith("file://") -> Uri.parse(url).path?.let { File(it) }
    url.startsWith("/") -> File(url)
    url.startsWith("https://") || url.startsWith("http://") -> {
      val name = MessageDigest.getInstance("SHA-1").digest(url.toByteArray()).joinToString("") { "%02x".format(it) }
      File(File(context.cacheDir, "assistant_covers"), name)
    }
    else -> null
  }

  /** The picture of a track, small. One from the internet is fetched for the next drawing. */
  fun cover(context: Context, url: String?): Bitmap? {
    if (url.isNullOrBlank()) return null
    return try {
      val file = coverFile(context, url) ?: return null
      if (!file.isFile) {
        if (url.startsWith("http")) fetchCover(context.applicationContext, url, file)
        return null
      }
      val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
      BitmapFactory.decodeFile(file.path, bounds)
      val longest = maxOf(bounds.outWidth, bounds.outHeight)
      if (longest <= 0) return null
      var sample = 1
      while (longest / (sample * 2) >= COVER_PX) sample *= 2
      val picture = BitmapFactory.decodeFile(file.path, BitmapFactory.Options().apply { inSampleSize = sample }) ?: return null
      // A widget may only carry little: never more than COVER_PX on a side.
      val scale = COVER_PX.toFloat() / maxOf(picture.width, picture.height)
      if (scale >= 1f) picture
      else Bitmap.createScaledBitmap(picture, maxOf(1, (picture.width * scale).toInt()), maxOf(1, (picture.height * scale).toInt()), true)
    } catch (_: Throwable) {
      null
    }
  }

  private fun fetchCover(context: Context, url: String, file: File) {
    synchronized(fetching) { if (!fetching.add(url)) return }
    thread {
      var saved = false
      try {
        val folder = file.parentFile ?: return@thread
        folder.mkdirs()
        val connection = URL(url).openConnection() as HttpURLConnection
        try {
          connection.connectTimeout = 5000
          connection.readTimeout = 8000
          if (connection.responseCode in 200..299 && connection.contentLength <= MAX_COVER_BYTES) {
            val part = File(folder, file.name + ".part")
            var total = 0
            connection.inputStream.use { input ->
              part.outputStream().use { output ->
                val buffer = ByteArray(16 * 1024)
                while (true) {
                  val read = input.read(buffer)
                  if (read < 0) break
                  total += read
                  if (total > MAX_COVER_BYTES) break
                  output.write(buffer, 0, read)
                }
              }
            }
            saved = total in 1..MAX_COVER_BYTES && part.renameTo(file)
            if (!saved) part.delete()
          }
        } finally {
          connection.disconnect()
        }
        folder.listFiles()?.sortedByDescending { it.lastModified() }?.drop(KEPT_COVERS)?.forEach { it.delete() }
      } catch (_: Exception) {
        // No picture then: the widget shows its own icon.
      } finally {
        // A picture that failed is not asked for again until the app restarts.
        if (saved) {
          synchronized(fetching) { fetching.remove(url) }
          AssistantWidget.refresh(context)
        }
      }
    }
  }
}

/**
 * The phone's own small player for the Music widget, used while the app's
 * player is not there. It plays the list the app left, one after the other and
 * round again, shows the usual player notification, and stops by itself ten
 * minutes after it was paused.
 */
class AssistantMusicService :
  Service(),
  MediaPlayer.OnPreparedListener,
  MediaPlayer.OnCompletionListener,
  MediaPlayer.OnErrorListener,
  AudioManager.OnAudioFocusChangeListener {

  internal var tracks: List<AssistantMusic.Track> = emptyList()
    private set
  internal var index = 0
    private set

  private var player: MediaPlayer? = null
  private var prepared = false

  /** The person wants music: it plays, or is about to. */
  private var wanted = false
  private var startAt = 0
  private var failures = 0
  private var session: MediaSession? = null
  private var focus: AudioFocusRequest? = null
  private var foreground = false
  private val handler = Handler(Looper.getMainLooper())
  private val idle = Runnable { quit() }

  /** Headphones pulled out: nobody wants the song from the speaker now. */
  private val noisy = object : BroadcastReceiver() {
    override fun onReceive(context: Context?, intent: Intent?) = pause()
  }

  internal val inUse: Boolean get() = tracks.isNotEmpty()
  internal val playing: Boolean get() = wanted
  internal val position: Double
    get() = try {
      if (prepared) (player?.currentPosition ?: 0) / 1000.0 else startAt / 1000.0
    } catch (_: Exception) {
      0.0
    }

  override fun onBind(intent: Intent?): IBinder? = null

  override fun onCreate() {
    super.onCreate()
    AssistantMusic.service = this
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      val channel = NotificationChannel(CHANNEL, getString(R.string.assistant_music_channel), NotificationManager.IMPORTANCE_LOW)
      channel.setShowBadge(false)
      getSystemService(NotificationManager::class.java)?.createNotificationChannel(channel)
    }
    try {
      session = MediaSession(this, "ConnectWidgetMusic").apply {
        setCallback(object : MediaSession.Callback() {
          override fun onPlay() = play()
          override fun onPause() = pause()
          override fun onSkipToNext() = skip(1)
          override fun onSkipToPrevious() = skip(-1)
          override fun onStop() = quit()
        })
      }
    } catch (e: Exception) {
      Log.w(TAG, "No media session for the widget's player", e)
    }
    try {
      registerReceiver(noisy, IntentFilter(AudioManager.ACTION_AUDIO_BECOMING_NOISY))
    } catch (_: Exception) {
      // It only pauses when headphones are pulled out.
    }
  }

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    val command = intent?.action?.takeIf { it.startsWith(ACTION) }?.removePrefix(ACTION).orEmpty()
    // Android wants the notification at once from a service started like this.
    if (!show()) {
      quit()
      return START_NOT_STICKY
    }
    if (!inUse && AssistantMusic.forward(this, command)) {
      quit()
      return START_NOT_STICKY
    }
    when (command) {
      AssistantMusic.TOGGLE -> if (wanted) pause() else play()
      AssistantMusic.NEXT -> skip(1)
      AssistantMusic.PREV -> skip(-1)
      else -> quit()
    }
    return START_NOT_STICKY
  }

  /** The list and the place the app's player left, the first time. */
  private fun begin(): Boolean {
    if (inUse) return true
    val now = AssistantMusic.now(this, forOwn = true)
    if (now.tracks.isEmpty()) return false
    tracks = now.tracks
    index = now.index.coerceIn(0, tracks.lastIndex)
    startAt = (now.position * 1000).toInt().coerceAtLeast(0)
    return true
  }

  private fun play() {
    handler.removeCallbacks(idle)
    if (!begin()) {
      quit()
      return
    }
    wanted = true
    val player = player
    if (player == null) {
      open()
    } else if (prepared) {
      try {
        if (hasFocus()) player.start() else wanted = false
      } catch (_: Exception) {
        failed()
        return
      }
    }
    changed()
  }

  private fun pause() {
    if (!inUse) return
    wanted = false
    try {
      if (prepared) player?.pause()
    } catch (_: Exception) {
      // Not playing then.
    }
    dropFocus()
    changed()
    handler.removeCallbacks(idle)
    handler.postDelayed(idle, IDLE_MS)
  }

  private fun skip(step: Int) {
    handler.removeCallbacks(idle)
    if (!begin()) {
      quit()
      return
    }
    // "Previous" in the middle of a song starts it again, as players do.
    if (step < 0 && prepared && wanted && position > 3) {
      try {
        player?.seekTo(0)
        changed()
        return
      } catch (_: Exception) {
        // Then the song before.
      }
    }
    index = (index + step + tracks.size) % tracks.size
    startAt = 0
    wanted = true
    open()
    changed()
  }

  private fun open() {
    close()
    val track = tracks.getOrNull(index) ?: return
    try {
      player = MediaPlayer().apply {
        setAudioAttributes(
          AudioAttributes.Builder()
            .setUsage(AudioAttributes.USAGE_MEDIA)
            .setContentType(AudioAttributes.CONTENT_TYPE_MUSIC)
            .build(),
        )
        setWakeMode(applicationContext, PowerManager.PARTIAL_WAKE_LOCK)
        setOnPreparedListener(this@AssistantMusicService)
        setOnCompletionListener(this@AssistantMusicService)
        setOnErrorListener(this@AssistantMusicService)
        setDataSource(applicationContext, Uri.parse(track.url))
        prepareAsync()
      }
    } catch (e: Exception) {
      Log.w(TAG, "The widget's player could not open a track", e)
      handler.post { failed() }
    }
  }

  private fun close() {
    prepared = false
    try {
      player?.release()
    } catch (_: Exception) {
      // Gone anyway.
    }
    player = null
  }

  override fun onPrepared(mp: MediaPlayer) {
    if (mp !== player) return
    prepared = true
    failures = 0
    try {
      if (startAt > 0 && startAt < mp.duration - 2000) mp.seekTo(startAt)
      startAt = 0
      if (wanted) {
        if (hasFocus()) mp.start() else wanted = false
      }
    } catch (_: Exception) {
      failed()
      return
    }
    changed()
  }

  override fun onCompletion(mp: MediaPlayer) {
    if (mp !== player || !prepared || tracks.isEmpty()) return
    index = (index + 1) % tracks.size
    startAt = 0
    open()
    changed()
  }

  override fun onError(mp: MediaPlayer, what: Int, extra: Int): Boolean {
    if (mp === player) failed()
    return true
  }

  /** A track that cannot be played is passed over; when none can, it gives up. */
  private fun failed() {
    close()
    failures += 1
    if (!wanted || failures >= minOf(tracks.size, MAX_FAILURES)) {
      wanted = false
      failures = 0
      dropFocus()
      changed()
      handler.removeCallbacks(idle)
      handler.postDelayed(idle, IDLE_MS)
      return
    }
    index = (index + 1) % tracks.size
    startAt = 0
    open()
    changed()
  }

  @Suppress("DEPRECATION")
  private fun hasFocus(): Boolean {
    val audio = getSystemService(Context.AUDIO_SERVICE) as? AudioManager ?: return true
    val granted = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      val request = focus ?: AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN)
        .setAudioAttributes(
          AudioAttributes.Builder()
            .setUsage(AudioAttributes.USAGE_MEDIA)
            .setContentType(AudioAttributes.CONTENT_TYPE_MUSIC)
            .build(),
        )
        .setOnAudioFocusChangeListener(this)
        .build()
        .also { focus = it }
      audio.requestAudioFocus(request)
    } else {
      audio.requestAudioFocus(this, AudioManager.STREAM_MUSIC, AudioManager.AUDIOFOCUS_GAIN)
    }
    return granted == AudioManager.AUDIOFOCUS_REQUEST_GRANTED
  }

  @Suppress("DEPRECATION")
  private fun dropFocus() {
    val audio = getSystemService(Context.AUDIO_SERVICE) as? AudioManager ?: return
    try {
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) focus?.let { audio.abandonAudioFocusRequest(it) }
      else audio.abandonAudioFocus(this)
    } catch (_: Exception) {
      // Nothing to give back.
    }
  }

  /** A call, another player: this one stops and does not start again by itself. */
  override fun onAudioFocusChange(change: Int) {
    if (change == AudioManager.AUDIOFOCUS_LOSS || change == AudioManager.AUDIOFOCUS_LOSS_TRANSIENT) {
      handler.post { if (wanted) pause() }
    }
  }

  /** After every change: remembered, and shown in the notification and the widget. */
  private fun changed() {
    tracks.getOrNull(index)?.let { AssistantMusic.keepOwn(this, it.id, index, position) }
    show()
    AssistantWidget.refresh(applicationContext)
  }

  private fun button(icon: Int, word: Int, command: String): Notification.Action =
    Notification.Action.Builder(Icon.createWithResource(this, icon), getString(word), AssistantMusic.button(this, command)).build()

  /** false: Android does not let this service run now. */
  @Suppress("DEPRECATION")
  private fun show(): Boolean {
    val track = tracks.getOrNull(index)
    val title = track?.title?.ifBlank { null } ?: getString(R.string.assistant_widget_music)
    try {
      session?.apply {
        setMetadata(MediaMetadata.Builder().putString(MediaMetadata.METADATA_KEY_TITLE, title).build())
        setPlaybackState(
          PlaybackState.Builder()
            .setActions(
              PlaybackState.ACTION_PLAY or PlaybackState.ACTION_PAUSE or PlaybackState.ACTION_PLAY_PAUSE or
                PlaybackState.ACTION_SKIP_TO_NEXT or PlaybackState.ACTION_SKIP_TO_PREVIOUS or PlaybackState.ACTION_STOP,
            )
            .setState(
              if (wanted) PlaybackState.STATE_PLAYING else PlaybackState.STATE_PAUSED,
              (position * 1000).toLong(),
              1f,
            )
            .build(),
        )
        isActive = inUse
      }
    } catch (_: Exception) {
      // The notification's own buttons still work.
    }
    val builder = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) Notification.Builder(this, CHANNEL) else Notification.Builder(this)
    builder
      .setSmallIcon(R.drawable.assistant_ic_music)
      .setContentTitle(title)
      .setContentText(getString(R.string.assistant_widget_music))
      .setShowWhen(false)
      .setOngoing(wanted)
      .setVisibility(Notification.VISIBILITY_PUBLIC)
      .setContentIntent(
        PendingIntent.getActivity(
          this,
          0,
          AssistantLaunch.intent(this, AssistantLaunch.MUSIC),
          PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        ),
      )
      .setDeleteIntent(AssistantMusic.button(this, AssistantMusic.STOP))
      .addAction(button(R.drawable.assistant_ic_prev, R.string.assistant_previous, AssistantMusic.PREV))
      .addAction(
        if (wanted) button(R.drawable.assistant_ic_pause, R.string.assistant_pause, AssistantMusic.TOGGLE)
        else button(R.drawable.assistant_ic_play, R.string.assistant_play, AssistantMusic.TOGGLE),
      )
      .addAction(button(R.drawable.assistant_ic_next, R.string.assistant_next, AssistantMusic.NEXT))
    val style = Notification.MediaStyle().setShowActionsInCompactView(0, 1, 2)
    session?.sessionToken?.let { style.setMediaSession(it) }
    builder.setStyle(style)
    AssistantMusic.cover(this, track?.cover)?.let { builder.setLargeIcon(it) }
    return try {
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
        startForeground(NOTIFICATION, builder.build(), ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK)
      } else {
        startForeground(NOTIFICATION, builder.build())
      }
      foreground = true
      true
    } catch (e: Exception) {
      Log.w(TAG, "The widget's player may not run now", e)
      false
    }
  }

  /** Stops for good; what it reached stays for the app ([AssistantMusic.take]). */
  @Suppress("DEPRECATION")
  internal fun quit() {
    handler.removeCallbacks(idle)
    if (inUse) tracks.getOrNull(index)?.let { AssistantMusic.keepOwn(this, it.id, index, position) }
    wanted = false
    close()
    dropFocus()
    tracks = emptyList()
    try {
      if (foreground) stopForeground(true)
    } catch (_: Exception) {
      // Not in front then.
    }
    foreground = false
    stopSelf()
    AssistantWidget.refresh(applicationContext)
  }

  override fun onDestroy() {
    handler.removeCallbacks(idle)
    close()
    dropFocus()
    try {
      unregisterReceiver(noisy)
    } catch (_: Exception) {
      // Was never registered.
    }
    try {
      session?.release()
    } catch (_: Exception) {
      // Gone anyway.
    }
    session = null
    if (AssistantMusic.service === this) AssistantMusic.service = null
    AssistantWidget.refresh(applicationContext)
    super.onDestroy()
  }

  companion object {
    const val ACTION = "com.connect.app.assistant.music."
    private const val TAG = "ConnectAssistant"
    private const val CHANNEL = "connect_widget_music"
    private const val NOTIFICATION = 7421
    private const val IDLE_MS = 10 * 60_000L
    private const val MAX_FAILURES = 5
  }
}
