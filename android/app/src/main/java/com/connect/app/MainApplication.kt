package com.connect.app

import android.app.Application
import android.app.NotificationChannel
import android.app.NotificationManager
import android.content.res.Configuration
import android.os.Process
import android.util.Log
import android.os.Build
import com.connect.app.CallNotificationPackage
import com.connect.app.assistant.AssistantWidgetPackage
import com.connect.app.bugreport.BugReportPackage
import com.connect.app.links.AppLinksPackage
import com.connect.app.security.DirectUnlockPackage
import com.connect.app.share.ShareIntentPackage
import com.connect.app.download.DownloadPackage
import com.connect.app.lan.LanLinkPackage
import com.connect.app.ludo.LudoLanPackage
import com.connect.app.nearby.NearbySharePackage
import com.connect.app.walkie.WalkiePackage
import com.facebook.react.PackageList
import com.facebook.react.ReactApplication
import com.facebook.react.ReactHost
import com.facebook.react.ReactNativeApplicationEntryPoint.loadReactNative
import com.facebook.react.ReactPackage
import com.facebook.react.common.ReleaseLevel
import com.facebook.react.defaults.DefaultNewArchitectureEntryPoint
import expo.modules.ApplicationLifecycleDispatcher
import expo.modules.ExpoReactHostFactory

class MainApplication : Application(), ReactApplication {
  private val TAG = "MainApplication"
  private val isBackgroundProcess: Boolean
    get() = packageName.endsWith(":bg")

  override val reactHost: ReactHost by lazy {
    ExpoReactHostFactory.getDefaultReactHost(
      context = applicationContext,
      packageList = getPackages()
    )
  }

  private fun getPackages(): List<ReactPackage> {
    val packages = PackageList(this).packages.toMutableList()

    if (isBackgroundProcess) {
      Log.d(TAG, "All packages before filtering (${packages.size} total):")
      packages.forEach { pkg ->
        Log.d(TAG, "  - ${pkg.javaClass.name}")
      }

      val filteredPackages = packages.filter { pkg ->
        val packageName = pkg.javaClass.name
        val simpleName = pkg.javaClass.simpleName
        val packageNameLower = packageName.lowercase()
        val simpleNameLower = simpleName.lowercase()

        val isCameraPackage = packageNameLower.contains("mrousavy") ||
            packageNameLower.contains("vision.camera") ||
            packageNameLower.contains("visioncamera") ||
            packageNameLower.contains("cameradevices") ||
            packageNameLower.contains("cameradevicesmanager") ||
            packageNameLower.contains("camera.react") ||
            packageNameLower.contains("react.camera") ||
            simpleNameLower == "visioncamerapackage" ||
            simpleNameLower.contains("visioncamera") ||
            simpleNameLower.contains("camerapackage") ||
            (simpleNameLower.contains("camera") &&
                (simpleNameLower.contains("device") ||
                    simpleNameLower.contains("vision") ||
                    simpleNameLower.contains("mrousavy") ||
                    simpleNameLower.contains("react") ||
                    simpleNameLower.contains("package")))

        if (isCameraPackage) {
          Log.w(TAG, "Filtering out camera package in background process: $packageName (simple: $simpleName)")
        }
        !isCameraPackage
      }.toMutableList()

      val remainingCameraPackages = filteredPackages.filter { pkg ->
        val name = pkg.javaClass.name.lowercase()
        name.contains("mrousavy") || name.contains("visioncamera") || name.contains("camera.react")
      }
      remainingCameraPackages.forEach { filteredPackages.remove(it) }

      filteredPackages.addAll(StoreFeatures.backgroundPackages())
      filteredPackages.add(CallNotificationPackage())
      return filteredPackages
    }

    packages.addAll(StoreFeatures.packages())
    packages.add(CallNotificationPackage())
    packages.add(ShareIntentPackage())
    packages.add(AssistantWidgetPackage())
    packages.add(AppLinksPackage())
    packages.add(DirectUnlockPackage())
    packages.add(DownloadPackage())
    packages.add(NearbySharePackage())
    packages.add(LudoLanPackage())
    packages.add(WalkiePackage())
    packages.add(LanLinkPackage())
    packages.add(BugReportPackage())
    return packages
  }

  override fun onCreate() {
    super.onCreate()
    StoreFeatures.onApplicationCreate(this)
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      val manager = getSystemService(NotificationManager::class.java)
      manager.createNotificationChannel(
        NotificationChannel(
          "messages_chat_peek_v3",
          "Chat messages",
          NotificationManager.IMPORTANCE_HIGH
        )
      )
      manager.createNotificationChannel(
        NotificationChannel(
          "messages_high",
          "Messages",
          NotificationManager.IMPORTANCE_HIGH
        )
      )
      // Live voice was removed: take its channel out of the phone's
      // notification settings and forget a start it had saved.
      try {
        manager.deleteNotificationChannel("live_voice_v1")
        getSharedPreferences("live_voice_push", MODE_PRIVATE).edit().clear().apply()
      } catch (e: Exception) {
        Log.w(TAG, "Could not remove the old live voice channel", e)
      }
      // Per-connection message sounds: the channels must exist before a push
      // drawn by Android itself (app swiped away) arrives on one.
      try {
        MessageSoundChannels.ensureAll(this)
      } catch (e: Exception) {
        Log.w(TAG, "Could not create message sound channels", e)
      }
    }

    DefaultNewArchitectureEntryPoint.releaseLevel = try {
      ReleaseLevel.valueOf(BuildConfig.REACT_NATIVE_RELEASE_LEVEL.uppercase())
    } catch (e: IllegalArgumentException) {
      ReleaseLevel.STABLE
    }

    Log.d(TAG, "MainApplication onCreate - Process: ${if (isBackgroundProcess) "background" else "main"} (PID: ${Process.myPid()})")

    try {
      loadReactNative(this)
      Log.d(TAG, "React Native loaded in ${if (isBackgroundProcess) "background" else "main"} process")
    } catch (e: Exception) {
      Log.e(TAG, "Error loading React Native in ${if (isBackgroundProcess) "background" else "main"} process", e)
      if (isBackgroundProcess) {
        Log.w(TAG, "Background process React Native initialization failed, but continuing...")
        return
      }
      Log.w(TAG, "Main process React Native initialization had errors, but continuing...")
    }

    ApplicationLifecycleDispatcher.onApplicationCreate(this)
  }

  override fun onConfigurationChanged(newConfig: Configuration) {
    super.onConfigurationChanged(newConfig)
    ApplicationLifecycleDispatcher.onConfigurationChanged(this, newConfig)
  }
}
