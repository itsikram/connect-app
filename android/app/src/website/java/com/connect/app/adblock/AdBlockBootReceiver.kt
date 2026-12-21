package com.connect.app.adblock

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent

/** Turns the ad blocker back on after a restart, an update or the app being killed. */
class AdBlockBootReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    when (intent.action) {
      Intent.ACTION_BOOT_COMPLETED, Intent.ACTION_MY_PACKAGE_REPLACED, AdBlock.ACTION_CHECK -> AdBlock.resume(context)
    }
  }
}
