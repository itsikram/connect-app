package com.connect.app.walkie

import android.content.Context
import android.media.AudioManager
import android.os.Handler
import android.os.Looper
import com.connect.app.IncomingCallNotifier
import com.connect.app.OngoingCallService
import com.connect.app.ludo.LudoLanHub
import com.connect.app.ludo.lanSocketTo
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.bridge.ReadableArray
import com.facebook.react.common.LifecycleState
import com.facebook.react.modules.core.DeviceEventManagerModule
import org.json.JSONObject
import java.util.concurrent.Executors

/**
 * The walkie-talkie with no internet (src/lib/walkieLan): lines of text over
 * plain TCP between two phones on one Wi-Fi or hotspot. The sockets are the
 * same [LudoLanHub] that Ludo nearby uses, in an instance of its own, so a
 * game and a walkie-talkie never see each other's connections.
 *
 * Events go out as one "ConnectWalkieLan" event, a JSON string with a "type":
 * open, line, close, and call (a phone or Connect call started while
 * [watchCalls] is on; a call always wins).
 */
class WalkieLanModule(private val reactContext: ReactApplicationContext) :
  ReactContextBaseJavaModule(reactContext) {

  private val work = Executors.newCachedThreadPool { r -> Thread(r, "walkie-lan-work").apply { isDaemon = true } }
  private val hub = LudoLanHub(
    socketTo = lanSocketTo(reactContext.applicationContext),
    emit = { event -> emit(event) },
  )

  // Polled on a native handler: the app's own timers stop while it is not on
  // screen, which is exactly where a call's screen puts it.
  private val main = Handler(Looper.getMainLooper())
  private var watching = false
  private var communicationChecks = 0

  /**
   * [WalkiePolicy.callActive], except for one thing: our own microphone puts
   * the phone into communication mode while Talk is held, which is not a call.
   * While Connect is on screen that mode is therefore not counted (another
   * app's call rings first, or takes the screen); off screen it counts once it
   * stays.
   */
  private fun callStarted(): Boolean {
    val context = reactContext.applicationContext
    val audio = context.getSystemService(Context.AUDIO_SERVICE) as AudioManager
    val ownCall = OngoingCallService.isRunning || IncomingCallNotifier.activeCallerId != null
    if (ownCall || audio.mode != AudioManager.MODE_IN_COMMUNICATION) {
      communicationChecks = 0
      return WalkiePolicy.callActive(context)
    }
    val onScreen = reactContext.lifecycleState == LifecycleState.RESUMED
    communicationChecks = if (onScreen) 0 else communicationChecks + 1
    return communicationChecks >= COMMUNICATION_CHECKS
  }

  private val callCheck = object : Runnable {
    override fun run() {
      if (!watching) return
      if (callStarted()) {
        watching = false
        emit(JSONObject().put("type", "call"))
        return
      }
      main.postDelayed(this, CALL_CHECK_MS)
    }
  }

  override fun getName() = NAME

  override fun invalidate() {
    watching = false
    main.removeCallbacks(callCheck)
    hub.shutdown()
    super.invalidate()
  }

  private fun emit(event: JSONObject) {
    if (!reactContext.hasActiveReactInstance()) return
    reactContext.getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java).emit(NAME, event.toString())
  }

  @ReactMethod
  fun watchCalls(on: Boolean) {
    main.post {
      main.removeCallbacks(callCheck)
      watching = on
      communicationChecks = 0
      if (on) callCheck.run()
    }
  }

  @ReactMethod
  fun listen(port: Int, promise: Promise) {
    try {
      promise.resolve(hub.listen(port))
    } catch (error: Exception) {
      promise.reject("listen_failed", error.message ?: "No free port", error)
    }
  }

  @ReactMethod
  fun stopListening() = hub.stopListening()

  @ReactMethod
  fun connect(ip: String, port: Int, timeoutMs: Int, promise: Promise) {
    work.execute {
      var told = false
      try {
        hub.connect(ip, port, timeoutMs) { id ->
          told = true
          promise.resolve(id)
        }
      } catch (error: Exception) {
        if (!told) promise.reject("connect_failed", error.message ?: "Could not connect", error)
      }
    }
  }

  @ReactMethod
  fun send(conn: String, text: String, promise: Promise) = hub.send(conn, text) { ok -> promise.resolve(ok) }

  @ReactMethod
  fun close(conn: String) = hub.close(conn)

  @ReactMethod
  fun scan(ips: ReadableArray, port: Int, hello: String, timeoutMs: Int, promise: Promise) {
    val list = (0 until ips.size()).mapNotNull { ips.getString(it) }
    work.execute {
      val found = try { hub.scan(list, port, hello, timeoutMs).toString() } catch (_: Throwable) { "[]" }
      promise.resolve(found)
    }
  }

  @ReactMethod
  fun addListener(eventName: String) = Unit

  @ReactMethod
  fun removeListeners(count: Int) = Unit

  companion object {
    const val NAME = "ConnectWalkieLan"
    private const val CALL_CHECK_MS = 700L
    // About three seconds: longer than the mode lingers after Talk is let go.
    private const val COMMUNICATION_CHECKS = 5
  }
}
