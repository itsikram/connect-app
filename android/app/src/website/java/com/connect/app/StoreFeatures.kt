package com.connect.app

import android.app.Activity
import android.app.Application
import com.connect.app.adblock.AdBlock
import com.connect.app.adblock.AdBlockPackage
import com.connect.app.overlay.FloatingOverlayPackage
import com.connect.app.privatebrowser.PrivateBrowserPackage
import com.connect.app.update.AppUpdatePackage
import com.connect.app.update.AppUpdater
import com.connect.app.vpn.VpnProxyPackage
import com.facebook.react.ReactPackage

/**
 * What the APK on our own website has and the Google Play version may not
 * have: self-update, the ad blocker, the VPN and Private Browsers, the floating overlay.
 * android/app/build.gradle picks this file or src/play's StoreFeatures.kt.
 */
object StoreFeatures {
  /** Connect Share may hand a received .apk to Android's installer. */
  const val OPENS_APP_FILES = true

  fun packages(): List<ReactPackage> =
    listOf(
      FloatingOverlayPackage(),
      AppUpdatePackage(),
      VpnProxyPackage(),
      PrivateBrowserPackage(),
      AdBlockPackage(),
    )

  fun backgroundPackages(): List<ReactPackage> = listOf(FloatingOverlayPackage())

  fun onApplicationCreate(application: Application) {
    // Updates install by themselves only while the app is off the screen.
    AppUpdater.watch(application)
  }

  fun onActivityCreate(activity: Activity) {
    // Battery savers may have closed the app and the ad blocker with it.
    AdBlock.resume(activity)
  }
}
