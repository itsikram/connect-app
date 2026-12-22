package com.connect.app

import android.app.Activity
import android.app.Application
import com.facebook.react.ReactPackage

/**
 * The Google Play version: updates come from Play, and the ad blocker, the VPN
 * Browser and the floating overlay are left out (see src/website and
 * docs/google-play/README.md).
 */
object StoreFeatures {
  /** Apps come from Google Play only: Connect Share does not open a received .apk. */
  const val OPENS_APP_FILES = false

  fun packages(): List<ReactPackage> = emptyList()

  fun backgroundPackages(): List<ReactPackage> = emptyList()

  @Suppress("UNUSED_PARAMETER")
  fun onApplicationCreate(application: Application) = Unit

  @Suppress("UNUSED_PARAMETER")
  fun onActivityCreate(activity: Activity) = Unit
}
