package com.connect.app

import android.content.Intent
import android.os.Build
import android.os.Bundle
import android.util.Log
import com.connect.app.assistant.AssistantLaunch
import com.connect.app.share.ShareIntentModule
import com.facebook.react.ReactActivity
import com.facebook.react.ReactActivityDelegate
import com.facebook.react.defaults.DefaultNewArchitectureEntryPoint.fabricEnabled
import com.facebook.react.defaults.DefaultReactActivityDelegate
import expo.modules.ReactActivityDelegateWrapper

class MainActivity : ReactActivity() {

  override fun getMainComponentName(): String = "main"

  override fun createReactActivityDelegate(): ReactActivityDelegate {
    return ReactActivityDelegateWrapper(
        this,
        BuildConfig.IS_NEW_ARCHITECTURE_ENABLED,
        object : DefaultReactActivityDelegate(
            this,
            mainComponentName,
            fabricEnabled
        ) {})
  }

  override fun onCreate(savedInstanceState: Bundle?) {
    setTheme(R.style.AppTheme)
    super.onCreate(null)
    LockScreenCallMode.attach(this)
    ShareIntentModule.onShareIntent(this, intent, restored = savedInstanceState != null)
    AssistantLaunch.onIntent(intent, restored = savedInstanceState != null)
    handleIncomingCallIntent(intent)
    handleNotificationTap(intent)
    com.connect.app.walkie.WalkieModule.onOpenIntent(this, intent)
    StoreFeatures.onActivityCreate(this)
  }

  override fun onDestroy() {
    LockScreenCallMode.detach(this)
    super.onDestroy()
  }

  private fun handleIncomingCallIntent(intent: Intent?) {
    val callType = intent?.getStringExtra("type")
    val callAction = intent?.getStringExtra("callAction") ?: intent?.getStringExtra("action")
    val isCall = OwnIntent.isOurs(this, intent) && (
        callType == "incoming_call" ||
        callAction == "incoming_call" ||
        callAction == "accept_call" ||
        callAction == "decline_call")
    if (intent == null || !isCall) {
      // Not a call: keep the app behind the lock screen (asks to unlock if locked).
      LockScreenCallMode.onNonCallIntent(this)
      return
    }

    Log.d("MainActivity", "Incoming call intent action=$callAction")
    // Show over the lock screen and wake the display before the first frame.
    if (callAction == "decline_call") {
      LockScreenCallMode.releaseIfNoCall()
    } else {
      LockScreenCallMode.onCallIntent(ringing = callAction != "accept_call")
    }
    IncomingCallStore.savePendingFromIntent(this, intent)
    // Accept / decline end the native ringing here. When the call screen is
    // only being shown, keep ringing (and keep the Accept/Decline
    // notification) until the JS call screen takes over and calls
    // CallNotificationModule.cancelNativeIncomingCall, so a cold start does
    // not go silent while React Native loads.
    if (callAction == "accept_call" || callAction == "decline_call") {
      IncomingCallNotifier.cancel(this, intent.getStringExtra("channelName"))
    }

    val pendingJson = IncomingCallStore.peekPendingJson(this)
    val payload = CallNotificationModule.jsonToMap(pendingJson)
    if (payload != null) {
      CallNotificationModule.emitIncomingCallAction(payload)
    }
  }

  /**
   * A notification this app drew itself (not Expo) was tapped. When it belongs
   * to another account signed in here, the app opens that account
   * (AccountSwitcher.tsx, accountStart.ts).
   */
  private fun handleNotificationTap(intent: Intent?) {
    // Reopened from the recent apps list: Android hands over the old intent.
    if (intent == null || intent.flags and Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY != 0) return
    if (!OwnIntent.isOurs(this, intent)) return
    @Suppress("DEPRECATION")
    val extra = try {
      intent.getSerializableExtra("notificationData") as? Map<*, *>
    } catch (_: RuntimeException) {
      null
    } ?: return
    val data = extra.entries
      .filter { it.value != null }
      .associate { it.key.toString() to it.value.toString() }
    if (AccountStore.isOther(this, data["accountId"])) AccountStore.savePendingOpen(this, data)
  }

  override fun onNewIntent(intent: Intent) {
    super.onNewIntent(intent)
    setIntent(intent)
    ShareIntentModule.onShareIntent(this, intent)
    AssistantLaunch.onIntent(intent)
    handleIncomingCallIntent(intent)
    handleNotificationTap(intent)
    com.connect.app.walkie.WalkieModule.onOpenIntent(this, intent)
  }

  override fun invokeDefaultOnBackPressed() {
    if (Build.VERSION.SDK_INT <= Build.VERSION_CODES.R) {
      if (!moveTaskToBack(false)) {
        super.invokeDefaultOnBackPressed()
      }
      return
    }
    super.invokeDefaultOnBackPressed()
  }
}
