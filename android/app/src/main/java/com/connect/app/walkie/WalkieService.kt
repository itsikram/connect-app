package com.connect.app.walkie

import android.Manifest
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.content.pm.ServiceInfo
import android.media.AudioAttributes
import android.media.AudioFocusRequest
import android.media.AudioFormat
import android.media.AudioManager
import android.media.AudioRecord
import android.media.AudioTrack
import android.media.MediaRecorder
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.os.PowerManager
import android.util.Base64
import android.util.Log
import androidx.core.app.NotificationCompat
import androidx.core.content.ContextCompat
import com.connect.app.AccountStore
import com.connect.app.MainActivity
import com.connect.app.NotificationAvatar
import com.connect.app.OwnIntent
import com.connect.app.R
import org.json.JSONArray
import org.json.JSONObject
import java.util.concurrent.ExecutorService
import java.util.concurrent.Executors

/**
 * The walkie-talkie while the app is not on screen: in the background, with
 * the screen off, or closed (swiped away, or not running at all when a push
 * arrives).
 *
 * On screen the voice runs in the app's WebView (WebRTC, WalkieTalkie.tsx).
 * That page stops with the activity, so here the service has its own socket
 * and plays / records the server-relayed audio natively (16 kHz mu-law, the
 * same "relay" path browsers fall back to). Only one of the two is ever in a
 * session: the app hands over to the service when it leaves the screen
 * (ACTION_TAKE_OVER) and takes back when it returns (ACTION_HAND_BACK).
 *
 * It listens by itself, but never talks by itself: the microphone is opened
 * only by the Talk button of the notification, and closed again by Stop, by
 * the turn ending, or by anything in [WalkiePolicy] that wins.
 *
 * It runs only while a session is live: it stops when the session ends, when
 * the other person has gone, or after a long silence.
 */
class WalkieService : Service(), WalkieSocketClient.Listener {
  private val main = Handler(Looper.getMainLooper())
  private var audioOut: ExecutorService? = null

  // The session (main thread only).
  private var accountId = ""
  private var peerId = ""
  private var peerName = ""
  private var peerPic = ""
  private var auto = false
  private var standby = false // the app's page owns the session; this only keeps the process alive
  private var socket: WalkieSocketClient? = null
  private var selfId = ""
  private val members = LinkedHashSet<String>() // the other devices in the channel
  @Volatile private var targets: List<String> = emptyList() // the same, for the microphone thread
  private var holder: String? = null
  private var joined = false
  private var wantTalk = false
  private var retries = 0
  private var generation = 0

  private var track: AudioTrack? = null
  private var recorder: Thread? = null
  @Volatile private var recording = false
  private var focusRequest: AudioFocusRequest? = null
  @Volatile private var muted = false // another app or a call took the sound
  private var wakeLock: PowerManager.WakeLock? = null
  private var modeListener: Any? = null
  private var micTyped = false
  private var talkInApp = false // Android refused the microphone here: talking continues in the app

  override fun onBind(intent: Intent?): IBinder? = null

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    when (intent?.action) {
      ACTION_JOIN, ACTION_TAKE_OVER, ACTION_STANDBY -> startSession(intent)
      ACTION_TALK -> if (active) toggleTalk() else stopIfIdle()
      ACTION_LEAVE -> if (active) {
        // With the app's page in the session (standby), it has to hear of it too:
        // a nearby session (no server) would otherwise stay open.
        if (standby) WalkieModule.emitLeave()
        end(chose = true)
      } else stopIfIdle()
      ACTION_HAND_BACK -> if (active) end(chose = false) else stopIfIdle()
      ACTION_CALL_STARTED -> if (active && !standby) end(chose = true) else stopIfIdle()
      ACTION_NOT_NOW -> {
        dismissInvite(this, intent.getStringExtra(EXTRA_ACCOUNT), intent.getStringExtra(EXTRA_PEER))
        stopIfIdle()
      }
      else -> stopIfIdle()
    }
    return START_NOT_STICKY
  }

  private fun stopIfIdle() {
    if (!active) stopSelf()
  }

  // ---- session -------------------------------------------------------------

  private fun startSession(intent: Intent) {
    val nextPeer = intent.getStringExtra(EXTRA_PEER).orEmpty()
    val nextAccount = intent.getStringExtra(EXTRA_ACCOUNT).orEmpty()
    val nextAuto = intent.getBooleanExtra(EXTRA_AUTO, false)
    val nextStandby = intent.action == ACTION_STANDBY
    // Android wants the notification within seconds of startForegroundService.
    val sameSession = active && nextPeer == peerId && nextAccount == accountId
    if (!sameSession && active) {
      // In a session with someone else. One that came by itself never swaps
      // it; one the person chose does.
      if (nextAuto) return
      end(chose = true, stop = false)
    }
    if (nextPeer.isEmpty()) {
      stopIfIdle()
      return
    }
    accountId = nextAccount
    peerId = nextPeer
    peerName = intent.getStringExtra(EXTRA_NAME).orEmpty().ifBlank { "your connect" }
    peerPic = intent.getStringExtra(EXTRA_PIC).orEmpty()
    auto = nextAuto
    val wasStandby = standby
    standby = nextStandby
    active = true
    publish()
    if (!enterForeground(false)) {
      end(chose = false)
      return
    }
    dismissInvite(this, accountId, peerId)
    if (standby) {
      // The app's page has the session; drop anything this service held.
      if (!wasStandby) closeSocket(leave = true, chose = false)
      return
    }
    if (WalkiePolicy.callActive(this)) {
      end(chose = false)
      return
    }
    if (sameSession && !wasStandby && socket != null) return // already in it
    acquireWakeLock()
    watchCalls()
    connect()
    main.removeCallbacks(quietEnd)
    main.postDelayed(quietEnd, MAX_QUIET_MS)
  }

  private fun connect() {
    val api = AccountStore.apiBaseUrl(this)
    val token = AccountStore.tokenFor(this, accountId.ifBlank { null })
    if (api.isBlank() || token.isBlank()) {
      Log.w(TAG, "No saved session for the walkie-talkie")
      end(chose = false)
      return
    }
    closeSocket(leave = false, chose = false)
    generation += 1
    joined = false
    updateNotification()
    socket = WalkieSocketClient(api, token, accountId, this).also { it.connect() }
  }

  // Socket callbacks come on OkHttp's thread; everything is handled on main.
  override fun onConnected(socketId: String) {
    val from = socket
    main.post {
      if (socket !== from || !active || standby) return@post
      retries = 0
      val join = JSONObject().put("peerId", peerId).put("relayOnly", true).put("backlog", true)
      if (auto) join.put("auto", true)
      socket?.emit("walkie:join", join)
    }
  }

  override fun onDisconnected(refused: Boolean) {
    val from = socket
    main.post {
      if (socket !== from || !active || standby) return@post
      socket = null
      joined = false
      stopRecording()
      holder = null
      members.clear()
      targets = emptyList()
      if (refused || retries >= MAX_RETRIES) {
        end(chose = false)
        return@post
      }
      // Internet lost: try again for a while, then give up quietly.
      retries += 1
      updateNotification()
      val current = generation
      main.postDelayed({ if (active && !standby && generation == current && socket == null) connect() }, RETRY_MS)
    }
  }

  override fun onEvent(name: String, data: JSONObject) {
    if (name == "walkie:audio") {
      // Straight to the player's thread: no hop through main for every chunk.
      if (!muted && data.optString("from") != selfId) play(data.optString("data"))
      return
    }
    val from = socket
    main.post { if (socket === from && active && !standby) handle(name, data) }
  }

  private fun handle(name: String, data: JSONObject) {
    when (name) {
      "walkie:joined" -> {
        if (data.optString("peerId") != peerId) return
        joined = true
        selfId = data.optString("selfId")
        members.clear()
        val list = data.optJSONArray("members") ?: JSONArray()
        for (i in 0 until list.length()) list.optJSONObject(i)?.optString("socketId")?.let { members.add(it) }
        setHolder(data.optString("holder").takeIf { it.isNotEmpty() && it != "null" })
        watchAlone()
      }
      "walkie:peer-joined" -> {
        data.optString("socketId").takeIf { it.isNotEmpty() }?.let { members.add(it) }
        watchAlone()
        updateNotification()
      }
      "walkie:peer-left" -> {
        val id = data.optString("socketId")
        members.remove(id)
        if (holder == id) setHolder(null)
        watchAlone()
        updateNotification()
      }
      "walkie:floor" -> setHolder(data.optString("holder").takeIf { it.isNotEmpty() && it != "null" })
      "walkie:floor-denied" -> {
        wantTalk = false
        stopRecording()
        updateNotification()
      }
      // Not let in (Auto join off, left before, another device of mine is in,
      // or it is over), or no longer connects: nothing to do here.
      "walkie:auto-denied" -> if (data.optString("peerId") == peerId) end(chose = false, tellServer = false)
      "walkie:error" -> if (!joined) end(chose = false, tellServer = false)
    }
  }

  private fun setHolder(next: String?) {
    val previous = holder
    holder = next
    main.removeCallbacks(quietEnd)
    main.postDelayed(quietEnd, MAX_QUIET_MS)
    acquireWakeLock() // someone talks: stay awake a while longer
    when {
      next != null && next == selfId -> {
        if (wantTalk) startRecording() else socket?.emit("walkie:talk", JSONObject().put("talking", false))
      }
      next != null -> {
        // Their turn: mine is over if I had one, and their voice gets the speaker.
        wantTalk = false
        stopRecording()
        if (WalkiePolicy.callActive(this)) {
          end(chose = true)
          return
        }
        requestFocus()
      }
      else -> {
        if (previous == selfId) {
          // The turn ended (Stop, or the server's time limit for one turn).
          wantTalk = false
          stopRecording()
        }
        main.removeCallbacks(releaseFocus)
        main.postDelayed(releaseFocus, FOCUS_LINGER_MS)
      }
    }
    updateNotification()
    publish()
  }

  /** Nobody else is in the channel: the session is over (or never began). */
  private fun watchAlone() {
    targets = members.toList()
    main.removeCallbacks(aloneEnd)
    if (joined && members.isEmpty()) main.postDelayed(aloneEnd, if (auto) ALONE_AUTO_MS else ALONE_MS)
  }

  private val aloneEnd = Runnable { if (active && !standby && members.isEmpty()) end(chose = false) }
  private val quietEnd = Runnable { if (active && !standby) end(chose = false) }

  /**
   * @param chose the person left (Leave, or a call they are in): this session
   *   must not pull them back in. Otherwise it only went quiet.
   */
  private fun end(chose: Boolean, stop: Boolean = true, tellServer: Boolean = true) {
    main.removeCallbacksAndMessages(null)
    stopRecording()
    closeSocket(leave = tellServer, chose = chose)
    releaseAudio()
    unwatchCalls()
    wakeLock?.let { if (it.isHeld) it.release() }
    wakeLock = null
    active = false
    standby = false
    joined = false
    talkInApp = false
    wantTalk = false
    holder = null
    members.clear()
    targets = emptyList()
    peerId = ""
    publish()
    if (stop) {
      stopForegroundCompat()
      stopSelf()
    }
  }

  private fun closeSocket(leave: Boolean, chose: Boolean) {
    val current = socket ?: return
    socket = null
    if (leave && joined) {
      if (holder == selfId) current.emit("walkie:talk", JSONObject().put("talking", false))
      current.emit("walkie:leave", if (chose) JSONObject() else JSONObject().put("idle", true))
    }
    current.close()
    joined = false
  }

  override fun onDestroy() {
    if (active) end(chose = false, stop = false)
    audioOut?.shutdownNow()
    audioOut = null
    super.onDestroy()
  }

  // The app was swiped away: an app page that owned the session is gone with
  // it, so the service takes the session itself.
  override fun onTaskRemoved(rootIntent: Intent?) {
    if (active && standby) {
      standby = false
      acquireWakeLock()
      watchCalls()
      connect()
      main.postDelayed(quietEnd, MAX_QUIET_MS)
      publish()
    }
    super.onTaskRemoved(rootIntent)
  }

  // ---- talking ------------------------------------------------------------

  private fun toggleTalk() {
    if (standby) return
    if (wantTalk || recording) {
      wantTalk = false
      stopRecording()
      socket?.emit("walkie:talk", JSONObject().put("talking", false))
      updateNotification()
      return
    }
    if (!joined || WalkiePolicy.callActive(this)) return
    if (holder != null && holder != selfId) return // their turn
    val allowed = ContextCompat.checkSelfPermission(this, Manifest.permission.RECORD_AUDIO) ==
      PackageManager.PERMISSION_GRANTED
    // Android only lets a service use the microphone when it is of the
    // microphone type, which it may become on the person's tap. If Android
    // says no (or the permission was never given), talking continues in the app.
    if (!allowed || !enterForeground(true)) {
      if (allowed) enterForeground(false)
      // Android may also refuse to open the app from here; the notification
      // then says to tap it, which always works.
      talkInApp = true
      updateNotification()
      openApp()
      return
    }
    talkInApp = false
    wantTalk = true
    socket?.emit("walkie:talk", JSONObject().put("talking", true))
    updateNotification()
  }

  private fun startRecording() {
    if (recording) return
    val minBuffer = AudioRecord.getMinBufferSize(
      WalkieCodec.SAMPLE_RATE, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT
    )
    val record = try {
      AudioRecord(
        MediaRecorder.AudioSource.VOICE_RECOGNITION,
        WalkieCodec.SAMPLE_RATE,
        AudioFormat.CHANNEL_IN_MONO,
        AudioFormat.ENCODING_PCM_16BIT,
        maxOf(minBuffer, WalkieCodec.CHUNK_SAMPLES * 4)
      ).takeIf { it.state == AudioRecord.STATE_INITIALIZED }
    } catch (error: Exception) {
      Log.w(TAG, "Microphone unavailable", error)
      null
    }
    if (record == null) {
      wantTalk = false
      socket?.emit("walkie:talk", JSONObject().put("talking", false))
      talkInApp = true
      updateNotification()
      openApp()
      return
    }
    recording = true
    val sender = socket
    recorder = Thread({
      val pcm = ShortArray(WalkieCodec.CHUNK_SAMPLES)
      var seq = 0
      try {
        record.startRecording()
        while (recording) {
          var filled = 0
          while (recording && filled < pcm.size) {
            val read = record.read(pcm, filled, pcm.size - filled)
            if (read <= 0) break
            filled += read
          }
          if (!recording || filled < pcm.size) break
          val message = JSONObject()
            .put("seq", ++seq)
            .put("data", Base64.encodeToString(WalkieCodec.encode(pcm), Base64.NO_WRAP))
          val to = JSONArray()
          targets.forEach { to.put(it) }
          message.put("to", to)
          // Nobody has joined yet: the server keeps the words for them.
          if (to.length() == 0) message.put("early", true)
          sender?.emit("walkie:audio", message)
        }
      } catch (error: Exception) {
        Log.w(TAG, "Recording stopped", error)
      } finally {
        try {
          record.stop()
        } catch (_: Exception) {
        }
        record.release()
      }
    }, "walkie-mic").also { it.start() }
  }

  private fun stopRecording() {
    val wasRecording = recording
    recording = false
    recorder?.let {
      try {
        it.join(600)
      } catch (_: InterruptedException) {
      }
    }
    recorder = null
    // Back to a plain playback service: the microphone type goes with the turn.
    if ((wasRecording || micTyped) && active) enterForeground(false)
  }

  // ---- playing ------------------------------------------------------------

  private fun play(base64: String) {
    if (base64.isEmpty()) return
    val executor = audioOut ?: Executors.newSingleThreadExecutor().also { audioOut = it }
    executor.execute {
      try {
        val pcm = WalkieCodec.decode(Base64.decode(base64, Base64.DEFAULT))
        val out = track ?: newTrack().also { track = it }
        if (out.playState != AudioTrack.PLAYSTATE_PLAYING) out.play()
        out.write(pcm, 0, pcm.size) // blocks: chunks that arrive in a burst play one after the other
      } catch (error: Exception) {
        Log.w(TAG, "Could not play", error)
      }
    }
  }

  private fun attributes(): AudioAttributes =
    AudioAttributes.Builder()
      .setUsage(AudioAttributes.USAGE_MEDIA)
      .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
      .build()

  // Media stream, normal audio mode: a headset or Bluetooth speaker in use
  // keeps being used, and nothing about the phone's routing is changed.
  private fun newTrack(): AudioTrack {
    val format = AudioFormat.Builder()
      .setSampleRate(WalkieCodec.SAMPLE_RATE)
      .setEncoding(AudioFormat.ENCODING_PCM_16BIT)
      .setChannelMask(AudioFormat.CHANNEL_OUT_MONO)
      .build()
    val minBuffer = AudioTrack.getMinBufferSize(
      WalkieCodec.SAMPLE_RATE, AudioFormat.CHANNEL_OUT_MONO, AudioFormat.ENCODING_PCM_16BIT
    )
    return AudioTrack(
      attributes(), format, maxOf(minBuffer, WalkieCodec.CHUNK_SAMPLES * 2 * 4),
      AudioTrack.MODE_STREAM, AudioManager.AUDIO_SESSION_ID_GENERATE
    )
  }

  /** Music and videos get quieter while the friend talks, and come back after. */
  private fun requestFocus() {
    main.removeCallbacks(releaseFocus)
    if (focusRequest != null || Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
    val manager = getSystemService(Context.AUDIO_SERVICE) as AudioManager
    val request = AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT_MAY_DUCK)
      .setAudioAttributes(attributes())
      .setOnAudioFocusChangeListener({ change ->
        when (change) {
          AudioManager.AUDIOFOCUS_GAIN -> muted = false
          // A call, an alarm, a voice assistant: be quiet at once.
          AudioManager.AUDIOFOCUS_LOSS, AudioManager.AUDIOFOCUS_LOSS_TRANSIENT -> {
            muted = true
            main.post { if (active && WalkiePolicy.callActive(this)) end(chose = true) }
          }
        }
      }, main)
      .build()
    muted = false
    focusRequest = request
    manager.requestAudioFocus(request)
  }

  private val releaseFocus = Runnable { abandonFocus() }

  private fun abandonFocus() {
    val request = focusRequest ?: return
    focusRequest = null
    muted = false
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      (getSystemService(Context.AUDIO_SERVICE) as AudioManager).abandonAudioFocusRequest(request)
    }
  }

  private fun releaseAudio() {
    abandonFocus()
    val out = track
    track = null
    val executor = audioOut
    audioOut = null
    executor?.shutdownNow()
    try {
      out?.pause()
      out?.flush()
      out?.release()
    } catch (_: Exception) {
    }
  }

  // ---- calls win -------------------------------------------------------------

  private val callPoll = object : Runnable {
    override fun run() {
      if (!active || standby) return
      if (WalkiePolicy.callActive(this@WalkieService)) end(chose = true) else main.postDelayed(this, CALL_POLL_MS)
    }
  }

  private fun watchCalls() {
    unwatchCalls()
    val audio = getSystemService(Context.AUDIO_SERVICE) as AudioManager
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
      val listener = AudioManager.OnModeChangedListener { mode ->
        if (mode != AudioManager.MODE_NORMAL) main.post { if (active && !standby && WalkiePolicy.callActive(this)) end(chose = true) }
      }
      audio.addOnModeChangedListener(ContextCompat.getMainExecutor(this), listener)
      modeListener = listener
    }
    main.postDelayed(callPoll, CALL_POLL_MS)
  }

  private fun unwatchCalls() {
    main.removeCallbacks(callPoll)
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
      (modeListener as? AudioManager.OnModeChangedListener)?.let {
        (getSystemService(Context.AUDIO_SERVICE) as AudioManager).removeOnModeChangedListener(it)
      }
    }
    modeListener = null
  }

  // ---- notification -----------------------------------------------------------

  private fun acquireWakeLock() {
    val lock = wakeLock ?: (getSystemService(Context.POWER_SERVICE) as PowerManager)
      .newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "Connect:Walkie")
      .apply { setReferenceCounted(false) }
      .also { wakeLock = it }
    // Never held for good: it runs out a little after the session would end.
    lock.acquire(MAX_QUIET_MS + 60_000L)
  }

  /** @param withMic also the microphone type, which Android only grants on the person's tap. */
  private fun enterForeground(withMic: Boolean): Boolean {
    val notification = buildNotification()
    return try {
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
        var type = ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK
        if (withMic) type = type or ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE
        startForeground(NOTIFICATION_ID, notification, type)
      } else if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
        startForeground(NOTIFICATION_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK)
      } else {
        startForeground(NOTIFICATION_ID, notification)
      }
      micTyped = withMic
      true
    } catch (error: Exception) {
      Log.w(TAG, "startForeground failed (microphone=$withMic)", error)
      false
    }
  }

  private fun stopForegroundCompat() {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
      stopForeground(STOP_FOREGROUND_REMOVE)
    } else {
      @Suppress("DEPRECATION")
      stopForeground(true)
    }
  }

  private fun updateNotification() {
    if (!active) return
    try {
      (getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager).notify(NOTIFICATION_ID, buildNotification())
    } catch (_: Exception) {
    }
  }

  private fun statusText(): String {
    val first = peerName.substringBefore(' ')
    return when {
      standby -> "Open in Connect"
      talkInApp -> "Tap here to open Connect and talk"
      !joined -> "Connecting…"
      recording -> "You are talking. Tap Stop when you are done."
      wantTalk -> "Starting…"
      holder != null && holder != selfId -> "$first is talking"
      members.isEmpty() -> "Waiting for $first…"
      else -> "Listening. Tap Talk to answer."
    }
  }

  private fun action(code: Int, name: String) = PendingIntent.getService(
    this, code, Intent(this, WalkieService::class.java).setAction(name),
    PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
  )

  private fun buildNotification(): Notification {
    ensureChannels(this)
    val builder = NotificationCompat.Builder(this, CHANNEL_SESSION)
      .setSmallIcon(R.drawable.ic_notification)
      .setContentTitle("Walkie-talkie · $peerName")
      .setContentText(statusText())
      .setCategory(NotificationCompat.CATEGORY_SERVICE)
      .setPriority(NotificationCompat.PRIORITY_LOW)
      // On a locked phone: that a walkie-talkie is on, not with whom.
      .setVisibility(NotificationCompat.VISIBILITY_PRIVATE)
      .setPublicVersion(
        NotificationCompat.Builder(this, CHANNEL_SESSION)
          .setSmallIcon(R.drawable.ic_notification)
          .setContentTitle("Walkie-talkie")
          .setContentText("Connect")
          .build()
      )
      .setSilent(true)
      .setOngoing(true)
      .setOnlyAlertOnce(true)
      .setContentIntent(openAppIntent(this, accountId, peerId, peerName, peerPic, REQUEST_OPEN))
      .setSubText(AccountStore.otherAccountName(this, accountId.ifBlank { null }))
    if (!standby) {
      val talking = wantTalk || recording
      val theirTurn = holder != null && holder != selfId
      if (joined && !theirTurn) {
        builder.addAction(0, if (talking) "Stop" else "Talk", action(REQUEST_TALK, ACTION_TALK))
      }
      builder.addAction(0, "Leave", action(REQUEST_LEAVE, ACTION_LEAVE))
    }
    return builder.build()
  }

  private fun openApp() {
    // From the Talk tap only, so Android lets the app come forward.
    try {
      openAppIntent(this, accountId, peerId, peerName, peerPic, REQUEST_OPEN).send()
    } catch (error: Exception) {
      Log.w(TAG, "Could not open the app", error)
    }
  }

  /** Tells the app (when its JavaScript runs) what the service is doing. */
  private fun publish() {
    state = if (!active) null else JSONObject()
      .put("accountId", accountId)
      .put("peerId", peerId)
      .put("peerName", peerName)
      .put("peerPic", peerPic)
      .put("standby", standby)
      .put("auto", auto)
      .put("talking", if (holder == null) "" else if (holder == selfId) "me" else "them")
      .toString()
    WalkieModule.emitState(state)
  }

  companion object {
    private const val TAG = "WalkieService"
    private const val CHANNEL_SESSION = "walkie_talkie_v1"
    private const val CHANNEL_INVITES = "walkie_invites_v1"
    // Ids and request codes nobody else in the app uses (42001 calls, 42011
    // spoken messages and downloads, 48100 updates).
    private const val NOTIFICATION_ID = 42031
    private const val REQUEST_OPEN = 42032
    private const val REQUEST_TALK = 42033
    private const val REQUEST_LEAVE = 42034
    private const val INVITE_ID = 42040
    private const val INVITE_TAG = "walkie-invite"

    private const val ACTION_JOIN = "com.connect.app.walkie.JOIN"
    private const val ACTION_TAKE_OVER = "com.connect.app.walkie.TAKE_OVER"
    private const val ACTION_STANDBY = "com.connect.app.walkie.STANDBY"
    private const val ACTION_HAND_BACK = "com.connect.app.walkie.HAND_BACK"
    private const val ACTION_TALK = "com.connect.app.walkie.TALK"
    private const val ACTION_LEAVE = "com.connect.app.walkie.LEAVE"
    private const val ACTION_CALL_STARTED = "com.connect.app.walkie.CALL_STARTED"
    private const val ACTION_NOT_NOW = "com.connect.app.walkie.NOT_NOW"
    private const val EXTRA_ACCOUNT = "accountId"
    private const val EXTRA_PEER = "peerId"
    private const val EXTRA_NAME = "peerName"
    private const val EXTRA_PIC = "peerPic"
    private const val EXTRA_AUTO = "auto"
    const val EXTRA_OPEN = "walkieOpen"

    private const val RETRY_MS = 3_000L
    private const val MAX_RETRIES = 20 // about a minute without internet
    private const val ALONE_AUTO_MS = 30_000L
    private const val ALONE_MS = 2 * 60_000L
    private const val MAX_QUIET_MS = 10 * 60_000L // nobody talked for this long
    private const val FOCUS_LINGER_MS = 1_500L
    private const val CALL_POLL_MS = 2_000L
    // The push lives for a minute; an invite older than this is of no use.
    private const val MAX_INVITE_AGE_MS = 90_000L

    /** A session is running or standing by (read by the update guard and other services). */
    @Volatile
    var active: Boolean = false
      private set

    /** JSON of the session, or null (see [publish]). */
    @Volatile
    var state: String? = null
      private set

    private fun sessionIntent(context: Context, action: String, account: String?, peer: String, name: String?, pic: String?, auto: Boolean) =
      Intent(context, WalkieService::class.java)
        .setAction(action)
        .putExtra(EXTRA_ACCOUNT, account.orEmpty())
        .putExtra(EXTRA_PEER, peer)
        .putExtra(EXTRA_NAME, name.orEmpty())
        .putExtra(EXTRA_PIC, pic.orEmpty())
        .putExtra(EXTRA_AUTO, auto)

    private fun startForeground(context: Context, intent: Intent): Boolean = try {
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) context.startForegroundService(intent) else context.startService(intent)
      true
    } catch (error: Exception) {
      Log.w(TAG, "Could not start the walkie-talkie service", error)
      false
    }

    private fun send(context: Context, action: String) {
      if (!active) return
      try {
        context.startService(Intent(context, WalkieService::class.java).setAction(action))
      } catch (error: Exception) {
        Log.w(TAG, "Could not reach the walkie-talkie service ($action)", error)
      }
    }

    /** The app's page has a session: keep the process alive, ready to take over. */
    fun standby(context: Context, account: String?, peer: String, name: String?, pic: String?) =
      startForeground(context, sessionIntent(context, ACTION_STANDBY, account, peer, name, pic, false))

    /** The app left the screen: the service carries the session on. */
    fun takeOver(context: Context, account: String?, peer: String, name: String?, pic: String?, auto: Boolean) =
      startForeground(context, sessionIntent(context, ACTION_TAKE_OVER, account, peer, name, pic, auto))

    /** The app is back on screen (or its session ended): the service lets go. */
    fun handBack(context: Context) = send(context, ACTION_HAND_BACK)

    /** A call rings or starts: it gets the speaker and the microphone at once. */
    fun onCallStarted(context: Context) = send(context, ACTION_CALL_STARTED)

    /**
     * A walkie_invite push arrived while the app is not on screen.
     * @return true when dealt with here (joined, or a notification shown)
     */
    fun onInvitePush(context: Context, data: Map<String, String>, sentAtMs: Long, highPriority: Boolean): Boolean {
      val peer = (data["fromId"] ?: data["senderId"]).orEmpty()
      if (peer.isEmpty()) return false
      val sent = data["sentAt"]?.toLongOrNull() ?: sentAtMs
      if (sent > 0 && System.currentTimeMillis() - sent > MAX_INVITE_AGE_MS) return true // too old to matter
      val account = data["accountId"]
      val name = data["fromName"]
      val pic = data["image"]
      val decision = WalkiePolicy.onInvite(
        context,
        autoJoin = data["autoJoin"] == "1",
        sessionRunning = active,
        spokenMessagePlaying = com.connect.app.SpokenMessageService.isPlaying,
        sameSession = inSessionWith(account, peer)
      )
      if (decision == WalkiePolicy.Invite.IGNORE) return true
      // Android lets a closed app start this service from a high-priority
      // push only; a downgraded one becomes a notification instead.
      if (decision == WalkiePolicy.Invite.JOIN && highPriority &&
        startForeground(context, sessionIntent(context, ACTION_JOIN, account, peer, name, pic, true))
      ) return true
      showInvite(context, account, peer, name, pic, quiet = decision == WalkiePolicy.Invite.DROP)
      return true
    }

    /** This service already has a session (running or standing by) with [peer] for [account]. */
    private fun inSessionWith(account: String?, peer: String): Boolean {
      if (!active) return false
      val session = try {
        JSONObject(state ?: return false)
      } catch (_: Exception) {
        return false
      }
      return session.optString("peerId") == peer &&
        (account.isNullOrEmpty() || session.optString("accountId") == account)
    }

    private fun inviteTag(account: String?, peer: String?) = "$INVITE_TAG:${account.orEmpty()}:${peer.orEmpty()}"

    fun dismissInvite(context: Context, account: String?, peer: String?) {
      (context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager)
        .cancel(inviteTag(account, peer), INVITE_ID)
    }

    /** "X wants to talk": Join really joins (as the person's choice), Not now puts it away. */
    private fun showInvite(context: Context, account: String?, peer: String, name: String?, pic: String?, quiet: Boolean) {
      ensureChannels(context)
      val who = name?.takeIf { it.isNotBlank() } ?: "Someone"
      val code = inviteTag(account, peer).hashCode()
      val flags = PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
      val join = PendingIntent.getService(
        context, code, sessionIntent(context, ACTION_JOIN, account, peer, name, pic, false), flags
      )
      val notNow = PendingIntent.getService(
        context, code + 1,
        Intent(context, WalkieService::class.java).setAction(ACTION_NOT_NOW)
          .putExtra(EXTRA_ACCOUNT, account.orEmpty()).putExtra(EXTRA_PEER, peer),
        flags
      )
      val builder = NotificationCompat.Builder(context, CHANNEL_INVITES)
        .setSmallIcon(R.drawable.ic_notification)
        .setContentTitle("Walkie-talkie")
        .setContentText("$who wants to talk on walkie-talkie")
        .setCategory(NotificationCompat.CATEGORY_MESSAGE)
        .setPriority(NotificationCompat.PRIORITY_HIGH)
        .setAutoCancel(true)
        .setTimeoutAfter(5 * 60_000L)
        .setContentIntent(openAppIntent(context, account.orEmpty(), peer, who, pic.orEmpty(), code + 2))
        .setSubText(AccountStore.otherAccountName(context, account))
        .addAction(0, "Join", join)
        .addAction(0, "Not now", notNow)
      if (quiet) builder.setSilent(true)
      try {
        NotificationAvatar.load(pic)?.let { builder.setLargeIcon(it) }
      } catch (_: Exception) {
      }
      (context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager)
        .notify(inviteTag(account, peer), INVITE_ID, builder.build())
    }

    /** Opens the app on the walkie-talkie with this person (read by MainActivity). */
    private fun openAppIntent(context: Context, account: String, peer: String, name: String, pic: String, code: Int): PendingIntent {
      val open = JSONObject().put("accountId", account).put("peerId", peer).put("peerName", name).put("peerPic", pic)
      val intent = Intent(context, MainActivity::class.java).apply {
        flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP
        putExtra(EXTRA_OPEN, open.toString())
        OwnIntent.sign(context, this)
      }
      return PendingIntent.getActivity(context, code, intent, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
    }

    private fun ensureChannels(context: Context) {
      if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
      val manager = context.getSystemService(NotificationManager::class.java)
      if (manager.getNotificationChannel(CHANNEL_SESSION) == null) {
        manager.createNotificationChannel(
          NotificationChannel(CHANNEL_SESSION, "Walkie-talkie", NotificationManager.IMPORTANCE_LOW).apply {
            description = "Shown while a walkie-talkie is on, with Talk and Leave"
            setSound(null, null)
            enableVibration(false)
            setShowBadge(false)
          }
        )
      }
      if (manager.getNotificationChannel(CHANNEL_INVITES) == null) {
        manager.createNotificationChannel(
          NotificationChannel(CHANNEL_INVITES, "Walkie-talkie invites", NotificationManager.IMPORTANCE_HIGH).apply {
            description = "Someone wants to talk on walkie-talkie"
          }
        )
      }
    }
  }
}
