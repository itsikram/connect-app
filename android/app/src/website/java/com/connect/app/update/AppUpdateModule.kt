package com.connect.app.update

import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.provider.Settings
import android.system.Os
import android.system.OsConstants
import android.util.Log
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.modules.core.DeviceEventManagerModule
import java.io.File
import java.util.concurrent.atomic.AtomicBoolean

/**
 * Self-update for the sideloaded APK: downloads the APK set in admin
 * (Settings → General → APK URL) and installs it. The work is in [AppUpdater];
 * [AppUpdateJobService] does the same by itself, also while the app is closed.
 */
class AppUpdateModule(private val reactContext: ReactApplicationContext) :
  ReactContextBaseJavaModule(reactContext) {

  init {
    instance = this
  }

  override fun getName(): String = "AppUpdate"

  @ReactMethod
  fun getInstalledVersion(promise: Promise) {
    try {
      val info = AppUpdater.installedPackageInfo(reactContext)
      val map = Arguments.createMap()
      map.putString("versionName", info.versionName ?: "")
      map.putDouble("versionCode", AppUpdater.versionCodeOf(info).toDouble())
      promise.resolve(map)
    } catch (e: Exception) {
      promise.reject("version_error", e)
    }
  }

  /** Build, install and device details for the About screen. */
  @ReactMethod
  fun getAppInfo(promise: Promise) {
    try {
      val info = AppUpdater.installedPackageInfo(reactContext)
      val app = reactContext.applicationInfo
      val map = Arguments.createMap()
      map.putString("packageName", reactContext.packageName)
      map.putString("versionName", info.versionName ?: "")
      map.putDouble("versionCode", AppUpdater.versionCodeOf(info).toDouble())
      map.putDouble("firstInstallTime", info.firstInstallTime.toDouble())
      map.putDouble("lastUpdateTime", info.lastUpdateTime.toDouble())
      map.putInt("targetSdk", app.targetSdkVersion)
      map.putInt("minSdk", app.minSdkVersion)
      map.putString("installer", installerPackage())
      // lib/arm64, lib/arm, lib/x86 or lib/x86_64: the native code this device runs.
      map.putString("abi", app.nativeLibraryDir?.let { File(it).name } ?: "")
      val abis = Arguments.createArray()
      Build.SUPPORTED_ABIS.forEach { abis.pushString(it) }
      map.putArray("supportedAbis", abis)
      map.putDouble("pageSize", Os.sysconf(OsConstants._SC_PAGESIZE).toDouble())
      promise.resolve(map)
    } catch (e: Exception) {
      promise.reject("app_info_error", e)
    }
  }

  private fun installerPackage(): String? =
    try {
      val pm = reactContext.packageManager
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
        pm.getInstallSourceInfo(reactContext.packageName).installingPackageName
      } else {
        @Suppress("DEPRECATION")
        pm.getInstallerPackageName(reactContext.packageName)
      }
    } catch (_: Exception) {
      null
    }

  /** Whether the user allowed this app to install apps ("Install unknown apps"). */
  @ReactMethod
  fun canInstallPackages(promise: Promise) {
    promise.resolve(AppUpdater.mayInstall(reactContext))
  }

  @ReactMethod
  fun openInstallPermissionSettings(promise: Promise) {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) {
      promise.resolve(false)
      return
    }
    try {
      val intent = Intent(
        Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
        Uri.parse("package:" + reactContext.packageName)
      ).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      reactContext.startActivity(intent)
      promise.resolve(true)
    } catch (e: Exception) {
      promise.reject("settings_error", e)
    }
  }

  /**
   * Settings for updates that happen by themselves; also starts or stops the
   * regular check that runs while the app is closed.
   */
  @ReactMethod
  fun configure(apiBaseUrl: String, automatic: Boolean, wifiOnly: Boolean, promise: Promise) {
    try {
      AppUpdater.configure(reactContext, apiBaseUrl, automatic, wifiOnly)
      AppUpdateJobService.apply(reactContext)
      promise.resolve(true)
    } catch (e: Exception) {
      promise.reject("configure_error", e)
    }
  }

  /**
   * Downloads the new version without showing anything. "AppUpdateStatus"
   * says "ready" when it is there; where Android allows it, it is installed
   * after the user left the app.
   */
  @ReactMethod
  fun downloadInBackground(promise: Promise) {
    AppUpdateJobService.downloadNow(reactContext)
    promise.resolve(true)
  }

  /** What the automatic update has done so far. */
  @ReactMethod
  fun getUpdateStatus(promise: Promise) {
    val map = Arguments.createMap()
    map.putString("readyVersion", AppUpdater.readyVersion(reactContext))
    map.putBoolean("silent", AppUpdater.installsSilently(reactContext))
    // "version|url" of an update that cannot go on this phone, and why.
    map.putString("refused", AppUpdater.refusedKey(reactContext))
    map.putString("refusedReason", AppUpdater.refusedReason(reactContext))
    promise.resolve(map)
  }

  /**
   * Downloads [url] (unless it is already there) and installs it now. Resolves
   * once Android has it; the outcome arrives as an "AppUpdateStatus" event.
   * Rejects with "not_newer" when the APK is not a newer build of this app.
   */
  @ReactMethod
  fun downloadAndInstall(url: String, version: String, promise: Promise) {
    if (!running.compareAndSet(false, true)) {
      promise.reject("busy", "An update is already downloading")
      return
    }
    Thread {
      try {
        val release = AppUpdater.Release(version, url)
        val apk = AppUpdater.fetch(reactContext, release) { emitDownloadProgress(it) }
        emitStatus("installing", null)
        AppUpdater.install(reactContext, release, apk, background = false)
        promise.resolve(true)
      } catch (e: AppUpdater.NotNewerException) {
        promise.reject("not_newer", e.message)
      } catch (e: Exception) {
        Log.e(TAG, "Update failed", e)
        promise.reject("update_error", e.message ?: "Update failed")
      } finally {
        running.set(false)
      }
    }.start()
  }

  // Required by NativeEventEmitter.
  @ReactMethod
  fun addListener(eventName: String) {}

  @ReactMethod
  fun removeListeners(count: Double) {}

  private fun emitProgress(progress: Double) {
    val map = Arguments.createMap()
    map.putDouble("progress", progress.coerceIn(0.0, 1.0))
    emit("AppUpdateProgress", map)
  }

  private fun emitStatus(status: String, message: String?, code: Int? = null) {
    val map = Arguments.createMap()
    map.putString("status", status)
    if (message != null) map.putString("message", message)
    // PackageInstaller.STATUS_* of a finished install session.
    if (code != null) map.putInt("code", code)
    emit("AppUpdateStatus", map)
  }

  private fun emit(event: String, payload: Any) {
    try {
      if (reactContext.hasActiveReactInstance()) {
        reactContext
          .getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)
          .emit(event, payload)
      }
    } catch (e: Exception) {
      Log.w(TAG, "Could not emit $event", e)
    }
  }

  companion object {
    private const val TAG = "AppUpdate"
    private val running = AtomicBoolean(false)

    @Volatile
    private var instance: AppUpdateModule? = null

    fun emitDownloadProgress(progress: Double) {
      instance?.emitProgress(progress)
    }

    fun emitInstallStatus(status: String, message: String?, code: Int? = null) {
      instance?.emitStatus(status, message, code)
    }

    /** Shows Android's install confirmation, from the app's screen when it is open. */
    fun startConfirmActivity(context: Context, confirm: Intent) {
      val activity = instance?.reactContext?.currentActivity
      if (activity != null) {
        activity.startActivity(confirm)
      } else {
        context.startActivity(confirm.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
      }
    }
  }
}
