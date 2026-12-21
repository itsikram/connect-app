package com.connect.app.update

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.PackageInstaller
import android.os.Build
import android.util.Log

/**
 * Result of an APK install session committed by [AppUpdater]. When Android
 * wants the user to confirm (always before Android 12) it hands us the system
 * confirmation screen to show. Also told when the new version is in place.
 */
class AppUpdateInstallReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    if (intent.action == Intent.ACTION_MY_PACKAGE_REPLACED) {
      AppUpdater.onReplaced(context)
      AppUpdateJobService.apply(context)
      return
    }
    if (intent.action != ACTION) return
    val background = intent.getBooleanExtra(EXTRA_BACKGROUND, false)
    val status = intent.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE)
    val message = intent.getStringExtra(PackageInstaller.EXTRA_STATUS_MESSAGE)
    Log.d(TAG, "Install status $status: $message")

    if (status == PackageInstaller.STATUS_PENDING_USER_ACTION && background) {
      // A screen may not be opened from the background. Drop this session (it
      // holds a copy of the APK) and let a notification ask for the tap.
      AppUpdater.onTapNeeded(context)
      try {
        context.packageManager.packageInstaller
          .abandonSession(intent.getIntExtra(PackageInstaller.EXTRA_SESSION_ID, -1))
      } catch (e: Exception) {
        Log.w(TAG, "Could not drop the install session", e)
      }
      return
    }

    if (status == PackageInstaller.STATUS_PENDING_USER_ACTION) {
      val confirm = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
        intent.getParcelableExtra(Intent.EXTRA_INTENT, Intent::class.java)
      } else {
        @Suppress("DEPRECATION")
        intent.getParcelableExtra(Intent.EXTRA_INTENT)
      }
      if (confirm != null) {
        try {
          AppUpdateModule.startConfirmActivity(context, confirm)
        } catch (e: Exception) {
          Log.e(TAG, "Could not open install confirmation", e)
          AppUpdateModule.emitInstallStatus("failed", e.message)
        }
      }
      AppUpdateModule.emitInstallStatus("pending_user_action", message)
      return
    }

    if (status != PackageInstaller.STATUS_SUCCESS) AppUpdater.onInstallFailed(context, status, message)
    // Dropped above, not cancelled by the user.
    if (background && status == PackageInstaller.STATUS_FAILURE_ABORTED &&
      !AppUpdater.isBlockedByPhone(message)
    ) return
    AppUpdateModule.emitInstallStatus(
      if (status == PackageInstaller.STATUS_SUCCESS) "success" else "failed",
      message ?: "Install failed ($status)",
      status
    )
  }

  companion object {
    private const val TAG = "AppUpdateInstall"
    const val ACTION = "com.connect.app.update.INSTALL_STATUS"
    const val EXTRA_BACKGROUND = "background"
  }
}
