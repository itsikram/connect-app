package com.connect.app.lan

import android.util.Base64
import com.connect.app.ludo.LudoLanHub
import com.connect.app.ludo.lanSocketTo
import com.facebook.react.ReactPackage
import com.facebook.react.bridge.LifecycleEventListener
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.bridge.ReadableArray
import com.facebook.react.common.LifecycleState
import com.facebook.react.modules.core.DeviceEventManagerModule
import com.facebook.react.uimanager.ViewManager
import org.json.JSONObject
import java.util.concurrent.Executors

/**
 * Connect without internet (src/lib/lan): chat, calls and the walkie-talkie
 * between phones on one Wi-Fi or hotspot. The sockets are the same [LudoLanHub]
 * that Ludo nearby uses, in an instance of its own. What the lines mean, and
 * that nobody else can read them, is JavaScript's business.
 *
 * Events go out as one "ConnectLanLink" event, a JSON string with a "type":
 * open, line or close.
 */
class LanLinkModule(private val reactContext: ReactApplicationContext) :
  ReactContextBaseJavaModule(reactContext), LifecycleEventListener {

  private val work = Executors.newCachedThreadPool { r -> Thread(r, "lan-link-work").apply { isDaemon = true } }
  private val hub = LudoLanHub(
    socketTo = lanSocketTo(reactContext.applicationContext),
    emit = { event -> emit(event) },
  )

  override fun getName() = NAME

  override fun initialize() {
    super.initialize()
    LanLinkService.setAppOnScreen(reactContext.lifecycleState == LifecycleState.RESUMED)
    reactContext.addLifecycleEventListener(this)
  }

  override fun invalidate() {
    reactContext.removeLifecycleEventListener(this)
    LanLinkService.stop()
    hub.shutdown()
    super.invalidate()
  }

  override fun onHostResume() = LanLinkService.setAppOnScreen(true)
  override fun onHostPause() = LanLinkService.setAppOnScreen(false)
  override fun onHostDestroy() = Unit

  private fun emit(event: JSONObject) {
    if (!reactContext.hasActiveReactInstance()) return
    reactContext.getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java).emit(NAME, event.toString())
  }

  /** Base64 in and out; empty when the other key is no real one. */
  @ReactMethod(isBlockingSynchronousMethod = true)
  fun x25519(secret: String, open: String): String = try {
    X25519.exchange(Base64.decode(secret, Base64.NO_WRAP), Base64.decode(open, Base64.NO_WRAP))
      ?.let { Base64.encodeToString(it, Base64.NO_WRAP) } ?: ""
  } catch (_: Exception) {
    ""
  }

  /**
   * on: friends on this network can reach the app while it is off the screen.
   * awake: one of them is here now, so the phone must not sleep in between.
   */
  @ReactMethod
  fun keepAlive(on: Boolean, awake: Boolean, title: String, text: String) {
    if (on) LanLinkService.start(reactContext.applicationContext, awake, title, text) else LanLinkService.stop()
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
    /** The module's name, and the name of its one event. */
    const val NAME = "ConnectLanLink"
  }
}

class LanLinkPackage : ReactPackage {
  override fun createNativeModules(reactContext: ReactApplicationContext): List<NativeModule> =
    listOf(LanLinkModule(reactContext))

  override fun createViewManagers(reactContext: ReactApplicationContext): List<ViewManager<*, *>> =
    emptyList()
}
