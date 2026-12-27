package com.connect.app.security

import android.annotation.SuppressLint
import android.app.Activity
import android.app.KeyguardManager
import android.content.Context
import android.content.Intent
import android.hardware.biometrics.BiometricManager.Authenticators
import android.hardware.biometrics.BiometricPrompt
import android.os.Build
import android.os.CancellationSignal
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.util.Log
import android.view.WindowManager
import androidx.annotation.RequiresApi
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.BaseActivityEventListener
import com.facebook.react.bridge.LifecycleEventListener
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.bridge.UiThreadUtil

/**
 * The phone's own unlock prompt, used everywhere Connect asks for the phone's
 * lock (src/lib/deviceSecurity.ts).
 *
 * With biometrics on, Android's prompt opens straight on the fingerprint or
 * face sensor. Its button, too many wrong tries, or a sensor that can't be
 * used go on to the phone's PIN, pattern or password. With biometrics off it
 * starts there. No passkey and no account is involved: the answer never
 * leaves the phone.
 *
 * Needs Android 9. Below that JS uses expo-local-authentication.
 */
class DirectUnlockModule(private val reactContext: ReactApplicationContext) :
  ReactContextBaseJavaModule(reactContext) {

  private val main = Handler(Looper.getMainLooper())

  /** The prompt on the screen, if any (main thread only). */
  private var current: Attempt? = null

  private val pinScreenListener = object : BaseActivityEventListener() {
    override fun onActivityResult(activity: Activity, requestCode: Int, resultCode: Int, data: Intent?) {
      if (requestCode != PIN_SCREEN_REQUEST) return
      current?.finish(if (resultCode == Activity.RESULT_OK) null else "user_cancel")
    }
  }

  /** With app lock on, the list of recent apps does not show the last chat. */
  @Volatile
  private var hiddenInRecents = false

  // Android 12 and older can only hide a window by refusing all captures of it.
  // So only while Connect is left: screenshots and sharing the screen still work.
  private val leaveListener = object : LifecycleEventListener {
    override fun onHostPause() {
      if (hiddenInRecents) refuseCaptures(true)
    }

    override fun onHostResume() = refuseCaptures(false)

    override fun onHostDestroy() = Unit
  }

  init {
    reactContext.addActivityEventListener(pinScreenListener)
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) {
      reactContext.addLifecycleEventListener(leaveListener)
    }
  }

  override fun invalidate() {
    reactContext.removeActivityEventListener(pinScreenListener)
    reactContext.removeLifecycleEventListener(leaveListener)
    main.post { current?.cancel() }
    super.invalidate()
  }

  override fun getName(): String = "DirectUnlock"

  /** Resolves with { success, error? }; the errors are expo-local-authentication's. */
  @ReactMethod
  fun authenticate(title: String, biometrics: Boolean, screenLockLabel: String, promise: Promise) {
    UiThreadUtil.runOnUiThread {
      val activity = reactContext.currentActivity
      when {
        Build.VERSION.SDK_INT < Build.VERSION_CODES.P || activity == null ->
          promise.resolve(answer("not_available"))
        // One prompt at a time; the one on the screen stays.
        current != null -> promise.resolve(answer("app_cancel"))
        !keyguard().isDeviceSecure -> promise.resolve(answer("not_enrolled"))
        else -> {
          val attempt = Attempt(activity, title, screenLockLabel, promise)
          current = attempt
          if (biometrics) attempt.askForBiometrics() else attempt.askForScreenLock()
        }
      }
    }
  }

  /** Takes the prompt off the screen, e.g. when a call starts ringing. */
  @ReactMethod
  fun cancel() {
    UiThreadUtil.runOnUiThread { current?.cancel() }
  }

  @ReactMethod
  fun hideInRecents(hide: Boolean) {
    hiddenInRecents = hide
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) return
    UiThreadUtil.runOnUiThread { reactContext.currentActivity?.setRecentsScreenshotEnabled(!hide) }
  }

  private fun refuseCaptures(refuse: Boolean) {
    val window = reactContext.currentActivity?.window ?: return
    if (refuse) window.addFlags(WindowManager.LayoutParams.FLAG_SECURE)
    else window.clearFlags(WindowManager.LayoutParams.FLAG_SECURE)
  }

  private fun keyguard() =
    reactContext.getSystemService(Context.KEYGUARD_SERVICE) as KeyguardManager

  private fun answer(error: String?) = Arguments.createMap().apply {
    putBoolean("success", error == null)
    if (error != null) putString("error", error)
  }

  /** One question to the user: the sensor, then the screen lock if needed. */
  @RequiresApi(Build.VERSION_CODES.P)
  private inner class Attempt(
    private val activity: Activity,
    private val title: String,
    private val screenLockLabel: String,
    private val promise: Promise,
  ) {
    private var signal = CancellationSignal()

    /** Goes up with every prompt; answers from an earlier one are ignored. */
    private var step = 0
    private var done = false

    @SuppressLint("MissingPermission")
    fun askForBiometrics() {
      val mine = nextStep()
      try {
        val builder = BiometricPrompt.Builder(activity)
          .setTitle(title)
          .setNegativeButton(screenLockLabel, activity.mainExecutor) { _, _ ->
            if (isCurrent(mine)) askForScreenLock()
          }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) builder.setConfirmationRequired(false)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
          builder.setAllowedAuthenticators(Authenticators.BIOMETRIC_WEAK)
        }
        builder.build().authenticate(
          signal,
          activity.mainExecutor,
          callback(mine) { code ->
            when (code) {
              BiometricPrompt.BIOMETRIC_ERROR_USER_CANCELED,
              BiometricPrompt.BIOMETRIC_ERROR_CANCELED -> finish("user_cancel")
              BiometricPrompt.BIOMETRIC_ERROR_TIMEOUT -> finish("timeout")
              // Locked after wrong tries, nothing enrolled, sensor busy or broken.
              else -> askForScreenLock()
            }
          },
        )
      } catch (e: Exception) {
        Log.w(TAG, "biometric prompt failed", e)
        if (isCurrent(mine)) askForScreenLock()
      }
    }

    fun askForScreenLock(retry: Boolean = true) {
      val mine = nextStep()
      if (Build.VERSION.SDK_INT < Build.VERSION_CODES.R) {
        openPinScreen()
        return
      }
      val askedAt = SystemClock.elapsedRealtime()
      try {
        BiometricPrompt.Builder(activity)
          .setTitle(title)
          .setAllowedAuthenticators(Authenticators.DEVICE_CREDENTIAL)
          .build()
          .authenticate(
            signal,
            activity.mainExecutor,
            callback(mine) { code ->
              val closedAtOnce = code == BiometricPrompt.BIOMETRIC_ERROR_CANCELED &&
                SystemClock.elapsedRealtime() - askedAt < CLOSED_AT_ONCE_MS
              when {
                // The sensor prompt was still closing and took this one with it.
                closedAtOnce && retry ->
                  main.postDelayed({ if (isCurrent(mine)) askForScreenLock(false) }, RETRY_AFTER_MS)
                code == BiometricPrompt.BIOMETRIC_ERROR_USER_CANCELED ||
                  code == BiometricPrompt.BIOMETRIC_ERROR_CANCELED -> finish("user_cancel")
                code == BiometricPrompt.BIOMETRIC_ERROR_LOCKOUT ||
                  code == BiometricPrompt.BIOMETRIC_ERROR_LOCKOUT_PERMANENT -> finish("lockout")
                code == BiometricPrompt.BIOMETRIC_ERROR_TIMEOUT -> finish("timeout")
                code == BiometricPrompt.BIOMETRIC_ERROR_NO_DEVICE_CREDENTIAL -> finish("not_enrolled")
                else -> finish("not_available")
              }
            },
          )
      } catch (e: Exception) {
        Log.w(TAG, "screen lock prompt failed", e)
        if (isCurrent(mine)) finish("not_available")
      }
    }

    /** Android 9 and 10 show the PIN, pattern or password on a screen of its own. */
    @Suppress("DEPRECATION")
    private fun openPinScreen() {
      val intent = keyguard().createConfirmDeviceCredentialIntent(title, null)
      if (intent == null) finish("not_enrolled")
      else activity.startActivityForResult(intent, PIN_SCREEN_REQUEST)
    }

    private fun callback(mine: Int, onError: (Int) -> Unit) =
      object : BiometricPrompt.AuthenticationCallback() {
        override fun onAuthenticationSucceeded(result: BiometricPrompt.AuthenticationResult?) {
          if (isCurrent(mine)) finish(null)
        }

        override fun onAuthenticationError(errorCode: Int, errString: CharSequence?) {
          if (isCurrent(mine)) onError(errorCode)
        }
      }

    private fun nextStep(): Int {
      signal = CancellationSignal()
      step += 1
      return step
    }

    private fun isCurrent(mine: Int) = !done && step == mine

    fun cancel() {
      if (done) return
      val closing = signal
      finish("user_cancel")
      closing.cancel()
      if (Build.VERSION.SDK_INT < Build.VERSION_CODES.R) activity.finishActivity(PIN_SCREEN_REQUEST)
    }

    /** Answers JS once; null means unlocked. */
    fun finish(error: String?) {
      if (done) return
      done = true
      if (current === this) current = null
      promise.resolve(answer(error))
    }
  }

  private companion object {
    const val TAG = "DirectUnlock"
    const val PIN_SCREEN_REQUEST = 7316
    const val CLOSED_AT_ONCE_MS = 600L
    const val RETRY_AFTER_MS = 350L
  }
}
