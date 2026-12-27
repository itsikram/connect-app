package com.connect.app.assistant

import android.appwidget.AppWidgetManager
import android.content.ComponentName
import android.os.Build
import android.util.Log
import com.facebook.react.ReactPackage
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.modules.core.DeviceEventManagerModule
import com.facebook.react.uimanager.ViewManager

/** What the app's code needs of the Connect AI widgets (src/lib/assistantWidget.ts). */
class AssistantWidgetModule(private val reactContext: ReactApplicationContext) :
  ReactContextBaseJavaModule(reactContext) {

  private val onLaunch: () -> Unit = {
    try {
      if (reactContext.hasActiveReactInstance()) {
        reactContext
          .getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)
          .emit(EVENT, null)
      }
    } catch (e: Exception) {
      // The app asks by itself when it comes to the front.
      Log.w(NAME, "Could not tell the app about a widget tap", e)
    }
  }

  init {
    AssistantLaunch.listener = onLaunch
  }

  override fun invalidate() {
    if (AssistantLaunch.listener === onLaunch) AssistantLaunch.listener = null
    super.invalidate()
  }

  override fun getName(): String = NAME

  /** The widget button that opened the app, or null. Each tap is given out once. */
  @ReactMethod
  fun takeLaunch(promise: Promise) = promise.resolve(AssistantLaunch.take())

  /** "bn" or "en". */
  @ReactMethod
  fun setLanguage(language: String) = AssistantWords.set(reactContext, language)

  /** Can this home screen be asked to add a widget? */
  @ReactMethod
  fun canAdd(promise: Promise) = promise.resolve(
    Build.VERSION.SDK_INT >= Build.VERSION_CODES.O &&
      AppWidgetManager.getInstance(reactContext)?.isRequestPinAppWidgetSupported == true,
  )

  /** Shows Android's own "Add to home screen" question. */
  @ReactMethod
  fun add(kind: String, promise: Promise) {
    val widget = AssistantWidget.KINDS[kind]
    if (widget == null || Build.VERSION.SDK_INT < Build.VERSION_CODES.O) {
      promise.resolve(false)
      return
    }
    try {
      val manager = AppWidgetManager.getInstance(reactContext)
      promise.resolve(manager?.requestPinAppWidget(ComponentName(reactContext, widget), null, null) == true)
    } catch (e: IllegalStateException) {
      // Android only shows the question while the app is in front.
      promise.resolve(false)
    }
  }

  companion object {
    private const val NAME = "AssistantWidget"
    private const val EVENT = "AssistantWidgetLaunch"
  }
}

class AssistantWidgetPackage : ReactPackage {
  override fun createNativeModules(reactContext: ReactApplicationContext): List<NativeModule> =
    listOf(AssistantWidgetModule(reactContext))

  override fun createViewManagers(reactContext: ReactApplicationContext): List<ViewManager<*, *>> =
    emptyList()
}
