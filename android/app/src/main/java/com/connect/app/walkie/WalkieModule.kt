package com.connect.app.walkie

import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.PowerManager
import android.provider.Settings
import com.connect.app.OwnIntent
import com.connect.app.SpokenMessageService
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.modules.core.DeviceEventManagerModule
import java.lang.ref.WeakReference

/**
 * The app's side of [WalkieService] (src/lib/walkieNative.ts): hand the
 * session over when the app leaves the screen, take it back on return, and
 * ask [WalkiePolicy] before joining by itself.
 */
class WalkieModule(private val reactContext: ReactApplicationContext) :
  ReactContextBaseJavaModule(reactContext) {

  init {
    current = WeakReference(reactContext)
  }

  override fun getName() = "ConnectWalkie"

  private val app: Context get() = reactContext.applicationContext

  /** The page in the app has a session: keep the process alive, ready to take over. */
  @ReactMethod
  fun standby(accountId: String, peerId: String, peerName: String, peerPic: String, promise: Promise) =
    promise.resolve(WalkieService.standby(app, accountId, peerId, peerName, peerPic))

  /** The app left the screen: the service carries the session on. */
  @ReactMethod
  fun takeOver(accountId: String, peerId: String, peerName: String, peerPic: String, auto: Boolean, promise: Promise) =
    promise.resolve(WalkieService.takeOver(app, accountId, peerId, peerName, peerPic, auto))

  /** The app is back on screen, or its session ended. */
  @ReactMethod
  fun handBack() = WalkieService.handBack(app)

  /** JSON of the service's session, or null. */
  @ReactMethod
  fun getState(promise: Promise) = promise.resolve(WalkieService.state)

  /** May a session join by itself now? "" when yes, else why not: call | quiet | spoken. */
  @ReactMethod
  fun autoJoinBlock(promise: Promise) = promise.resolve(
    when {
      WalkiePolicy.callActive(app) -> "call"
      WalkiePolicy.quietMode(app) -> "quiet"
      SpokenMessageService.isPlaying -> "spoken"
      else -> ""
    }
  )

  /** A walkie-talkie notification that opened the app: JSON of who to open, once. */
  @ReactMethod
  fun consumePendingOpen(promise: Promise) {
    val pending = pendingOpen
    pendingOpen = null
    promise.resolve(pending)
  }

  @ReactMethod
  fun dismissInvite(accountId: String, peerId: String) = WalkieService.dismissInvite(app, accountId, peerId)

  /** Phones that close background apps need Connect left out of battery saving. */
  @ReactMethod
  fun isBatteryUnrestricted(promise: Promise) {
    val power = app.getSystemService(Context.POWER_SERVICE) as PowerManager
    promise.resolve(Build.VERSION.SDK_INT < Build.VERSION_CODES.M || power.isIgnoringBatteryOptimizations(app.packageName))
  }

  /** Opens Android's own battery screen for Connect; the person decides there. */
  @ReactMethod
  fun openBatterySettings(promise: Promise) {
    val intents = listOf(
      Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + app.packageName)),
      Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS)
    )
    for (intent in intents) {
      try {
        app.startActivity(intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
        promise.resolve(true)
        return
      } catch (_: Exception) {
      }
    }
    promise.resolve(false)
  }

  @ReactMethod
  fun addListener(eventName: String) {
  }

  @ReactMethod
  fun removeListeners(count: Int) {
  }

  companion object {
    private const val EVENT_STATE = "ConnectWalkieState"
    private const val EVENT_OPEN = "ConnectWalkieOpen"
    private const val EVENT_LEAVE = "ConnectWalkieLeave"
    private var current: WeakReference<ReactApplicationContext>? = null

    @Volatile
    private var pendingOpen: String? = null

    private fun emit(event: String, payload: String?) {
      val context = current?.get() ?: return
      try {
        if (!context.hasActiveReactInstance()) return
        context.getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java).emit(event, payload)
      } catch (_: Exception) {
      }
    }

    fun emitState(state: String?) = emit(EVENT_STATE, state)

    /** Leave on the notification while the app's page has the session. */
    fun emitLeave() = emit(EVENT_LEAVE, null)

    /** MainActivity was opened from a walkie-talkie notification. */
    fun onOpenIntent(context: Context, intent: Intent?) {
      if (intent == null || intent.flags and Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY != 0) return
      if (!OwnIntent.isOurs(context, intent)) return
      val open = intent.getStringExtra(WalkieService.EXTRA_OPEN) ?: return
      intent.removeExtra(WalkieService.EXTRA_OPEN)
      pendingOpen = open
      emit(EVENT_OPEN, open)
    }
  }
}
