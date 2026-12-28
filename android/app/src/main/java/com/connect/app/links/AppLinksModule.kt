package com.connect.app.links

import android.net.Uri
import android.util.Log
import com.facebook.react.ReactPackage
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.modules.core.DeviceEventManagerModule
import com.facebook.react.uimanager.ViewManager

/** Gives the links Android handed over to the app's code (src/lib/appLinks.ts). */
class AppLinksModule(private val reactContext: ReactApplicationContext) :
  ReactContextBaseJavaModule(reactContext) {

  private val onLink: () -> Unit = {
    try {
      if (reactContext.hasActiveReactInstance()) {
        reactContext
          .getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)
          .emit(EVENT, null)
      }
    } catch (e: Exception) {
      // The app asks by itself when it comes to the front.
      Log.w(NAME, "Could not tell the app about a link", e)
    }
  }

  init {
    AppLinks.listener = onLink
  }

  override fun invalidate() {
    if (AppLinks.listener === onLink) AppLinks.listener = null
    super.invalidate()
  }

  override fun getName(): String = NAME

  /** The link that opened the app, or null. Each one is given out once. */
  @ReactMethod
  fun take(promise: Promise) = promise.resolve(AppLinks.take())

  /** For our own pages: Linking.openURL would bring them back to this app. */
  @ReactMethod
  fun openInBrowser(link: String, promise: Promise) {
    val uri = Uri.parse(link)
    promise.resolve(AppLinks.isOurs(uri) && AppLinks.openInBrowser(reactContext, uri))
  }

  companion object {
    private const val NAME = "AppLinks"
    private const val EVENT = "AppLinkReceived"
  }
}

class AppLinksPackage : ReactPackage {
  override fun createNativeModules(reactContext: ReactApplicationContext): List<NativeModule> =
    listOf(AppLinksModule(reactContext))

  override fun createViewManagers(reactContext: ReactApplicationContext): List<ViewManager<*, *>> =
    emptyList()
}
