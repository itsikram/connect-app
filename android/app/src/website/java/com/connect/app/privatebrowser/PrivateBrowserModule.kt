package com.connect.app.privatebrowser

import androidx.webkit.WebViewCompat
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.bridge.ReadableMap
import com.facebook.react.bridge.UiThreadUtil

/** JS side: src/lib/privateBrowser/session.ts. */
class PrivateBrowserModule(private val reactContext: ReactApplicationContext) :
  ReactContextBaseJavaModule(reactContext) {

  override fun getName(): String = "PrivateBrowser"

  /** { supported, chromeVersion }: the phone's own WebView engine. */
  @ReactMethod
  fun describe(promise: Promise) = onMain(promise) {
    val version = WebViewCompat.getCurrentWebViewPackage(reactContext)?.versionName ?: ""
    promise.resolve(
      Arguments.createMap().apply {
        putBoolean("supported", version.isNotEmpty() && PrivateSessions.supported())
        putString("chromeVersion", version)
      },
    )
  }

  /** The page with this id as its nativeID, opened after this, gets it. */
  @ReactMethod
  fun prepare(id: String, config: ReadableMap, promise: Promise) = onMain(promise) {
    val text = { key: String -> requireNotNull(config.getString(key)) { "$key is missing" } }
    PrivateSessions.prepare(
      id,
      PrivateSessions.Config(
        userAgent = text("userAgent"),
        script = text("script"),
        model = text("model"),
        platformVersion = text("platformVersion"),
        chromeVersion = text("chromeVersion"),
      ),
    )
    promise.resolve(null)
  }

  @ReactMethod
  fun erase(keep: String?, promise: Promise) = onMain(promise) {
    if (!PrivateSessions.supported()) promise.resolve(null)
    else PrivateSessions.erase(keep) { promise.resolve(null) }
  }

  private fun onMain(promise: Promise, work: () -> Unit) {
    UiThreadUtil.runOnUiThread {
      try {
        work()
      } catch (e: Exception) {
        promise.reject("private_browser", e.message, e)
      }
    }
  }
}
