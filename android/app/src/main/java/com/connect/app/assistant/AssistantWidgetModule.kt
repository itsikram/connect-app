package com.connect.app.assistant

import android.appwidget.AppWidgetManager
import android.content.ComponentName
import android.os.Build
import android.util.Log
import com.facebook.react.ReactPackage
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.modules.core.DeviceEventManagerModule
import com.facebook.react.uimanager.ViewManager

/** What the app's code needs of the home screen widgets (src/lib/assistantWidget.ts). */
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

  /** A button of the Music widget, for the app's own player. Throws when the app cannot hear it. */
  private val onMusic: (String) -> Unit = { command ->
    check(reactContext.hasActiveReactInstance()) { "The app's code is not running" }
    reactContext
      .getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)
      .emit(MUSIC_EVENT, Arguments.createMap().apply { putString("command", command) })
  }

  init {
    AssistantLaunch.listener = onLaunch
    AssistantMusic.bridge = onMusic
  }

  override fun invalidate() {
    if (AssistantLaunch.listener === onLaunch) AssistantLaunch.listener = null
    if (AssistantMusic.bridge === onMusic) AssistantMusic.bridge = null
    super.invalidate()
  }

  override fun getName(): String = NAME

  /** The widget button that opened the app, or null. Each tap is given out once. */
  @ReactMethod
  fun takeLaunch(promise: Promise) = promise.resolve(AssistantLaunch.take())

  /** "bn" or "en". */
  @ReactMethod
  fun setLanguage(language: String) = AssistantWords.set(reactContext, language)

  /** What was typed or said in the ask window before "Continue in Connect", once. */
  @ReactMethod
  fun takeText(promise: Promise) = promise.resolve(AssistantLaunch.takeText())

  /** App Lock is on: the widgets show nothing of the person's own. */
  @ReactMethod
  fun setPrivate(on: Boolean) {
    if (AssistantData.setPrivate(reactContext, on)) AssistantWidget.refresh(reactContext.applicationContext)
  }

  /** The newest blood pressure and heart rate, which exist on this phone only. Empty: none. */
  @ReactMethod
  fun setHealth(json: String) {
    AssistantBoards.setLocal(reactContext, json)
    AssistantWidget.refresh(reactContext.applicationContext)
  }

  /** The blood pressure readings typed in the Health widget for this account, once. */
  @ReactMethod
  fun takeHealth(account: String, promise: Promise) =
    promise.resolve(AssistantBoards.takePressure(reactContext, account))

  /** What the app's player has in its list and is doing. Empty: nothing. */
  @ReactMethod
  fun setMusic(json: String) = AssistantMusic.mirror(reactContext, json)

  /** The app's own player is about to play: the widget's small player stops. */
  @ReactMethod
  fun stopMusic() = AssistantMusic.stop(reactContext)

  /** How far the widget's small player got while the app was away, once. */
  @ReactMethod
  fun takeMusic(promise: Promise) = promise.resolve(AssistantMusic.take(reactContext))

  /** Something changed in the app: the widgets on the home screen load again. */
  @ReactMethod
  fun refresh() = AssistantActions.loadAll(reactContext.applicationContext, null)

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
    private const val MUSIC_EVENT = "AssistantWidgetMusic"
  }
}

class AssistantWidgetPackage : ReactPackage {
  override fun createNativeModules(reactContext: ReactApplicationContext): List<NativeModule> =
    listOf(AssistantWidgetModule(reactContext))

  override fun createViewManagers(reactContext: ReactApplicationContext): List<ViewManager<*, *>> =
    emptyList()
}
