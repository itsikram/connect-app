package com.connect.app.vpn

import android.util.Log
import androidx.webkit.ProxyConfig
import androidx.webkit.ProxyController
import androidx.webkit.WebViewFeature
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.bridge.ReadableArray
import com.facebook.react.bridge.ReadableMap
import com.facebook.react.bridge.UiThreadUtil
import com.facebook.react.bridge.WritableMap
import com.facebook.react.modules.core.DeviceEventManagerModule
import java.util.concurrent.CountDownLatch
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit

/**
 * VPN Browser: sends the app's WebViews through free public proxies by way of
 * [LocalProxyServer]. Android only lets an app set one proxy for all its
 * WebViews, so JS turns it on only while the browser screen is open, and call
 * servers are always reached directly.
 */
class VpnProxyModule(private val reactContext: ReactApplicationContext) :
  ReactContextBaseJavaModule(reactContext), LocalProxyServer.Listener {

  private val finder = ProxyFinder()
  private val proxy = LocalProxyServer(this)

  // Starts and stops run one after the other, in the order they were asked.
  private val worker = Executors.newSingleThreadExecutor()

  /** WebViews were pointed at the proxy and not yet put back (worker only). */
  private var overridden = false

  override fun getName(): String = "VpnProxy"

  @ReactMethod
  fun isSupported(promise: Promise) {
    UiThreadUtil.runOnUiThread { promise.resolve(proxyOverrideSupported()) }
  }

  /**
   * Checks proxies ("http://host:port", "socks5://host:port") in order.
   * Emits vpnProxyEvent "found" and "progress"; resolves with how many passed.
   */
  @ReactMethod
  fun findServers(runId: Int, keys: ReadableArray, options: ReadableMap, promise: Promise) {
    val candidates = upstreamsOf(keys)
    val want = if (options.hasKey("want")) options.getInt("want") else 5
    val country = options.stringOrNull("country")
    val avoid = options.stringOrNull("avoid")
    Thread({
      try {
        val count = finder.find(
          candidates, want, country, avoid,
          onFound = { result ->
            emit("found") {
              putInt("runId", runId)
              putString("key", result.upstream.key)
              putString("ip", result.ip)
              putString("country", result.country)
              putDouble("ms", result.ms.toDouble())
            }
          },
          onProgress = { checked ->
            if (checked % 10 == 0) {
              emit("progress") {
                putInt("runId", runId)
                putInt("checked", checked)
              }
            }
          },
        )
        promise.resolve(count)
      } catch (e: Exception) {
        promise.reject("vpn_find_failed", e)
      }
    }, "vpn-find").start()
  }

  @ReactMethod
  fun cancelFind() = finder.cancel()

  /** Starts the local proxy with these servers and points WebViews at it. */
  @ReactMethod
  fun start(keys: ReadableArray, promise: Promise) {
    val upstreams = upstreamsOf(keys)
    if (upstreams.isEmpty()) {
      promise.reject("vpn_no_server", "No proxy server to use")
      return
    }
    worker.execute {
      try {
        val port = proxy.start(upstreams)
        // No addDirect(): if the local proxy stops answering, pages fail
        // instead of loading over the normal connection.
        val config = ProxyConfig.Builder().addProxyRule("http://127.0.0.1:$port")
        CALL_HOSTS.forEach { config.addBypassRule(it) }
        overridden = true
        onWebViewProxy { controller, done ->
          controller.setProxyOverride(config.build(), { it.run() }, done)
        }
        promise.resolve(null)
      } catch (e: Exception) {
        Log.e(TAG, "Could not start the browser proxy", e)
        proxy.stop()
        promise.reject("vpn_start_failed", e)
      }
    }
  }

  @ReactMethod
  fun addServers(keys: ReadableArray) = proxy.add(upstreamsOf(keys))

  /** Drops the current server; resolves with the next one or null. */
  @ReactMethod
  fun nextServer(promise: Promise) {
    Thread({ promise.resolve(proxy.next()?.key) }, "vpn-next").start()
  }

  /** WebViews go back to the normal connection. */
  @ReactMethod
  fun stop(promise: Promise) {
    finder.cancel()
    worker.execute {
      stopProxy()
      promise.resolve(null)
    }
  }

  override fun invalidate() {
    finder.cancel()
    worker.execute { stopProxy() }
    worker.shutdown()
    super.invalidate()
  }

  private fun stopProxy() {
    if (!overridden) return
    try {
      onWebViewProxy { controller, done -> controller.clearProxyOverride({ it.run() }, done) }
      overridden = false
    } catch (e: Exception) {
      Log.e(TAG, "Could not clear the browser proxy", e)
    }
    proxy.stop()
  }

  /** Runs [change] on the UI thread and waits until WebViews applied it. */
  private fun onWebViewProxy(change: (ProxyController, Runnable) -> Unit) {
    val applied = CountDownLatch(1)
    var failure: Throwable? = null
    UiThreadUtil.runOnUiThread {
      try {
        change(ProxyController.getInstance(), Runnable { applied.countDown() })
      } catch (e: Throwable) {
        failure = e
        applied.countDown()
      }
    }
    if (!applied.await(10, TimeUnit.SECONDS)) throw IllegalStateException("WebView did not answer")
    failure?.let { throw IllegalStateException("WebView refused the proxy", it) }
  }

  override fun onSwitched(upstream: Upstream, remaining: Int) = emit("switched") {
    putString("key", upstream.key)
    putInt("remaining", remaining)
  }

  override fun onDropped(upstream: Upstream, remaining: Int) = emit("dropped") {
    putString("key", upstream.key)
    putInt("remaining", remaining)
  }

  override fun onExhausted() = emit("exhausted") {}

  private fun emit(type: String, fill: WritableMap.() -> Unit) {
    if (!reactContext.hasActiveReactInstance()) return
    val event = Arguments.createMap().apply {
      putString("type", type)
      fill()
    }
    reactContext
      .getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)
      .emit(EVENT, event)
  }

  private fun proxyOverrideSupported(): Boolean = try {
    WebViewFeature.isFeatureSupported(WebViewFeature.PROXY_OVERRIDE)
  } catch (e: Throwable) {
    // No WebView on this device, or it is being updated.
    Log.w(TAG, "WebView features unavailable", e)
    false
  }

  private fun upstreamsOf(keys: ReadableArray): List<Upstream> =
    (0 until keys.size()).mapNotNull { index -> keys.getString(index)?.let(Upstream::parse) }

  private fun ReadableMap.stringOrNull(key: String): String? =
    if (hasKey(key) && !isNull(key)) getString(key) else null

  private companion object {
    const val TAG = "VpnProxy"
    const val EVENT = "vpnProxyEvent"

    // The call page (src/lib/agoraWebHtml.ts) runs in a WebView too.
    val CALL_HOSTS = listOf("*.agora.io", "*.sd-rtn.com", "*.agoraio.cn")
  }
}
