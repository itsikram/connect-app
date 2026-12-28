package com.connect.app.ludo

import android.content.Context
import android.content.Intent
import android.os.Build
import android.provider.Settings
import com.connect.app.nearby.LanHttp
import com.facebook.react.bridge.LifecycleEventListener
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.bridge.ReadableArray
import com.facebook.react.bridge.UiThreadUtil
import com.facebook.react.modules.core.DeviceEventManagerModule
import org.json.JSONObject
import java.util.concurrent.Executors

/**
 * Ludo on the local network for JavaScript (src/lib/ludo/lan/native.ts);
 * the sockets are in LudoLanHub. Events go out as one "ConnectLudoLan"
 * event whose payload is a JSON string with a "type": open, line, close.
 *
 * listen, stopListening, send and close do their work right here, on the
 * one thread React Native calls native methods on, so they take effect in
 * the order JavaScript called them. None of them waits for the network.
 */
class LudoLanModule(private val reactContext: ReactApplicationContext) :
  ReactContextBaseJavaModule(reactContext) {

  private val work = Executors.newCachedThreadPool { r -> Thread(r, "ludo-lan-work").apply { isDaemon = true } }
  private val hub = LudoLanHub(
    socketTo = lanSocketTo(reactContext.applicationContext),
    emit = { event -> emit(event) },
  )

  // Android drops NFC reader mode whenever the screen leaves the front.
  private val lifecycle = object : LifecycleEventListener {
    override fun onHostResume() {
      reactContext.currentActivity?.let { LudoNfc.resume(it) }
    }
    override fun onHostPause() = LudoNfc.pause()
    override fun onHostDestroy() = LudoNfc.stopReading()
  }

  init {
    LudoNfc.sink = { type, text -> emit(JSONObject().put("type", type).put("text", text)) }
    reactContext.addLifecycleEventListener(lifecycle)
  }

  override fun getName() = NAME

  override fun invalidate() {
    hub.shutdown()
    reactContext.removeLifecycleEventListener(lifecycle)
    LudoNfc.card = null
    LudoNfc.hello = null
    LudoNfc.sink = null
    UiThreadUtil.runOnUiThread { LudoNfc.stopReading() }
    super.invalidate()
  }

  private fun emit(event: JSONObject) {
    if (!reactContext.hasActiveReactInstance()) return
    reactContext.getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java).emit(NAME, event.toString())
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
      // Never a rejection: no answer at all is an empty list.
      val found = try { hub.scan(list, port, hello, timeoutMs).toString() } catch (_: Throwable) { "[]" }
      promise.resolve(found)
    }
  }

  // ------------------------------------------------- tap to join (NFC)
  // Events: {type: "nfcCard" | "nfcTapped" | "nfcError", text}. See LudoNfc.

  @ReactMethod
  fun nfcState(promise: Promise) = promise.resolve(LudoNfc.state(reactContext).toString())

  /** What this phone answers when another phone reads it; null for nothing. */
  @ReactMethod
  fun nfcSetCard(card: String?) {
    LudoNfc.card = LudoNfc.bytes(card)
  }

  /**
   * Reads phones held against this one and writes `hello` back to them.
   * With `breaks`, reading pauses now and then so that a phone that can
   * only read (an iPhone) can read this one. Resolves whether reading is on.
   */
  @ReactMethod
  fun nfcSetReader(enabled: Boolean, hello: String?, breaks: Boolean, promise: Promise) {
    LudoNfc.hello = LudoNfc.bytes(hello)
    UiThreadUtil.runOnUiThread {
      if (!enabled) {
        LudoNfc.stopReading()
        promise.resolve(false)
      } else {
        val activity = reactContext.currentActivity
        promise.resolve(activity != null && LudoNfc.startReading(activity, breaks))
      }
    }
  }

  /** Opens the phone's NFC switch. */
  @ReactMethod
  fun nfcOpenSettings() {
    val intents = listOfNotNull(
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) Intent(Settings.Panel.ACTION_NFC) else null,
      Intent(Settings.ACTION_NFC_SETTINGS),
      Intent(Settings.ACTION_WIRELESS_SETTINGS),
    )
    val from = reactContext.currentActivity
    for (intent in intents) {
      try {
        if (from != null) from.startActivity(intent)
        else reactContext.startActivity(intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
        return
      } catch (_: Exception) {
        // This phone has no such settings page: try the next one.
      }
    }
  }

  @ReactMethod
  fun addListener(eventName: String) = Unit

  @ReactMethod
  fun removeListeners(count: Int) = Unit

  companion object {
    /** The module's name, and the name of its one event. */
    const val NAME = "ConnectLudoLan"
  }
}

/**
 * A socket to a phone on the local network, for [LudoLanHub] (also used by the
 * nearby walkie-talkie). Tied to the network that holds the address: Wi-Fi
 * with no internet is skipped otherwise.
 */
fun lanSocketTo(context: Context): (String, Int, Int, Int) -> java.net.Socket =
  { ip, port, connectTimeoutMs, readTimeoutMs ->
    val started = System.nanoTime()
    try {
      LanHttp.socketTo(context, ip, port, connectTimeoutMs, readTimeoutMs)
    } catch (error: java.io.IOException) {
      // "Network is unreachable" comes back at once when Android has no route for
      // the network the socket was tied to. One more try on the phone's default
      // network then. A phone that is simply not there times out and is not retried.
      val quick = (System.nanoTime() - started) < 120_000_000L
      if (!quick || error is java.net.SocketTimeoutException) throw error
      java.net.Socket().apply {
        try {
          tcpNoDelay = true
          soTimeout = readTimeoutMs
          connect(java.net.InetSocketAddress(ip, port), connectTimeoutMs)
        } catch (again: Exception) {
          try { close() } catch (_: Exception) {}
          throw again
        }
      }
    }
  }
