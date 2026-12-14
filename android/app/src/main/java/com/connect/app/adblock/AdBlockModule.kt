package com.connect.app.adblock

import android.app.Activity
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.net.VpnService
import android.os.Build
import android.provider.Settings
import android.util.Log
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.BaseActivityEventListener
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.bridge.ReadableArray
import com.facebook.react.bridge.UiThreadUtil
import com.facebook.react.bridge.WritableMap
import com.facebook.react.modules.core.DeviceEventManagerModule

/** Menu → Ad blocker (src/lib/adBlock.ts). */
class AdBlockModule(private val reactContext: ReactApplicationContext) :
  ReactContextBaseJavaModule(reactContext) {

  /** Waiting for the user to answer Android's VPN question. */
  private var asking: Promise? = null

  private val consentListener = object : BaseActivityEventListener() {
    override fun onActivityResult(activity: Activity, requestCode: Int, resultCode: Int, data: Intent?) {
      if (requestCode != CONSENT_REQUEST) return
      val promise = asking ?: return
      asking = null
      if (resultCode == Activity.RESULT_OK) turnOn(promise) else promise.resolve("denied")
    }
  }

  private val statusListener: () -> Unit = {
    if (reactContext.hasActiveReactInstance()) {
      reactContext
        .getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)
        .emit(EVENT, status())
    }
  }

  init {
    reactContext.addActivityEventListener(consentListener)
    AdBlock.onChange = statusListener
  }

  override fun invalidate() {
    reactContext.removeActivityEventListener(consentListener)
    if (AdBlock.onChange === statusListener) AdBlock.onChange = null
    super.invalidate()
  }

  override fun getName(): String = "AdBlock"

  @ReactMethod
  fun getStatus(promise: Promise) = promise.resolve(status())

  /** Resolves "on", or "denied" when the user says no to Android's question. */
  @ReactMethod
  fun start(promise: Promise) {
    UiThreadUtil.runOnUiThread {
      try {
        val question = VpnService.prepare(reactContext)
        val activity = reactContext.currentActivity
        when {
          question == null -> turnOn(promise)
          activity == null -> promise.reject("ad_block_no_screen", "The app is not on screen")
          else -> {
            asking?.resolve("denied")
            asking = promise
            activity.startActivityForResult(question, CONSENT_REQUEST)
          }
        }
      } catch (e: Exception) {
        // Some phones are built without Android's VPN question.
        Log.e(AdBlock.TAG, "Could not ask for the VPN", e)
        asking = null
        promise.reject("ad_block_failed", e)
      }
    }
  }

  private fun turnOn(promise: Promise) {
    try {
      AdBlock.setEnabled(reactContext, true)
      AdBlockVpnService.start(reactContext)
      promise.resolve("on")
    } catch (e: Exception) {
      Log.e(AdBlock.TAG, "Could not start ad blocking", e)
      AdBlock.setEnabled(reactContext, false)
      promise.reject("ad_block_failed", e)
    }
  }

  @ReactMethod
  fun stop(promise: Promise) {
    AdBlockVpnService.stop(reactContext)
    promise.resolve(null)
  }

  @ReactMethod
  fun setOptions(phoneAds: Boolean, otherAds: Boolean, promise: Promise) {
    AdBlock.setOptions(reactContext, phoneAds, otherAds)
    AdBlockVpnService.reload()
    // A list that was not needed until now may be missing.
    if (AdBlock.status == AdBlock.Status.ON) updateLists(force = false) {}
    promise.resolve(status())
  }

  @ReactMethod
  fun setAllowed(name: String, allow: Boolean, promise: Promise) {
    AdBlock.setAllowed(reactContext, name, allow)
    AdBlockVpnService.reload()
    promise.resolve(getLog())
  }

  /** Names blocked lately and names the user lets through. */
  @ReactMethod
  fun getLog(promise: Promise) = promise.resolve(getLog())

  private fun getLog(): WritableMap = Arguments.createMap().apply {
    putArray("recent", Arguments.createArray().apply {
      AdBlock.recentlyBlocked().forEach { blocked ->
        pushMap(Arguments.createMap().apply {
          putString("name", blocked.name)
          putBoolean("phoneAd", blocked.phoneAd)
          putInt("count", blocked.count)
          putDouble("at", blocked.at.toDouble())
        })
      }
    })
    putArray("allowed", Arguments.createArray().apply {
      AdBlock.allowed(reactContext).sorted().forEach { pushString(it) }
    })
  }

  /** Downloads the block lists again; resolves false when one failed. */
  @ReactMethod
  fun updateLists(promise: Promise) = updateLists(force = true) { failed -> promise.resolve(!failed) }

  private fun updateLists(force: Boolean, done: (failed: Boolean) -> Unit) {
    AdBlock.updateLists(reactContext, force) { updated, failed ->
      if (updated) AdBlockVpnService.reload()
      done(failed)
    }
  }

  /** Which of these apps are on the phone (they must be in the manifest's queries). */
  @ReactMethod
  fun installedPackages(names: ReadableArray, promise: Promise) {
    val found = Arguments.createArray()
    for (i in 0 until names.size()) {
      val name = names.getString(i) ?: continue
      try {
        reactContext.packageManager.getPackageInfo(name, 0)
        found.pushString(name)
      } catch (e: PackageManager.NameNotFoundException) {
        // Not on this phone.
      }
    }
    promise.resolve(found)
  }

  /** Opens a settings page, or the main Settings where the phone has no such page. */
  @ReactMethod
  fun openSettings(page: String, packageName: String?, promise: Promise) {
    val intent = when (page) {
      "privacy" -> Intent("android.settings.PRIVACY_SETTINGS")
      "google-ads" -> Intent("com.google.android.gms.settings.ADS_PRIVACY")
      "network" -> Intent(Settings.ACTION_WIRELESS_SETTINGS)
      "notifications" -> if (Build.VERSION.SDK_INT >= 26) {
        Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, packageName)
      } else {
        appDetails(packageName)
      }
      "app" -> appDetails(packageName)
      else -> Intent(Settings.ACTION_SETTINGS)
    }
    for (candidate in listOf(intent, Intent(Settings.ACTION_SETTINGS))) {
      try {
        reactContext.startActivity(candidate.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
        promise.resolve(candidate === intent)
        return
      } catch (e: Exception) {
        Log.w(AdBlock.TAG, "No settings page for $page", e)
      }
    }
    promise.reject("ad_block_no_settings", "Could not open Settings")
  }

  private fun appDetails(packageName: String?) =
    Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:$packageName"))

  // NativeEventEmitter asks for these.
  @ReactMethod
  fun addListener(eventName: String) = Unit

  @ReactMethod
  fun removeListeners(count: Int) = Unit

  private fun status(): WritableMap {
    val counts = AdBlock.counts(reactContext)
    return Arguments.createMap().apply {
      putString("status", AdBlock.status.name.lowercase())
      putString("problem", AdBlock.problem)
      putString("brand", AdBlock.brand.id)
      putString("brandLabel", AdBlock.brandLabel)
      putBoolean("phoneAds", AdBlock.blocksPhoneAds(reactContext))
      putBoolean("otherAds", AdBlock.blocksOtherAds(reactContext))
      putInt("blockedToday", counts.today)
      putInt("phoneBlockedToday", counts.phoneToday)
      putDouble("blockedTotal", counts.total.toDouble())
      putInt("listSize", AdBlock.listSize)
      putDouble("listsUpdatedAt", AdBlock.listsUpdatedAt(reactContext).toDouble())
      putBoolean("updating", AdBlock.isUpdating)
      putString("privateDns", AdBlock.privateDns)
    }
  }

  private companion object {
    const val EVENT = "adBlockStatus"
    const val CONSENT_REQUEST = 7362
  }
}
