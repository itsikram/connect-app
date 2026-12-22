package com.connect.app.update

import android.app.job.JobInfo
import android.app.job.JobParameters
import android.app.job.JobScheduler
import android.app.job.JobService
import android.content.ComponentName
import android.content.Context
import android.os.Build
import android.util.Log
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean

/**
 * Looks for a new version of Connect every few hours, also when the app is
 * closed, downloads it and installs it once nobody is using the app.
 *
 * With the app closed this only uses Wi-Fi (an APK is over 100 MB); on mobile
 * data the download happens when the app is opened, unless "Wi-Fi only" is on.
 */
class AppUpdateJobService : JobService() {
  private enum class Outcome { DONE, TRY_AGAIN, INSTALL_LATER }

  override fun onStartJob(params: JobParameters): Boolean {
    val stop = AtomicBoolean(false)
    running[params.jobId] = stop
    Thread {
      val outcome = try {
        // The install job runs on any network: it must not start a download.
        run(stop, mayDownload = params.jobId != JOB_INSTALL)
      } catch (e: Exception) {
        Log.w(TAG, "Update check failed, trying again later: ${e.message}")
        AppUpdateModule.emitInstallStatus("paused", e.message)
        Outcome.TRY_AGAIN
      }
      running.remove(params.jobId, stop)
      if (!stop.get()) jobFinished(params, outcome == Outcome.TRY_AGAIN)
      if (outcome == Outcome.INSTALL_LATER) installLater(this)
    }.start()
    return true
  }

  // Out of time, or the network went away. The part already downloaded is kept.
  override fun onStopJob(params: JobParameters): Boolean {
    running.remove(params.jobId)?.set(true)
    return true
  }

  private fun run(stop: AtomicBoolean, mayDownload: Boolean): Outcome {
    if (!AppUpdater.isAutomatic(this)) return Outcome.DONE
    val release = AppUpdater.latest(this) ?: return Outcome.DONE
    if (!AppUpdater.isNewer(this, release)) {
      AppUpdater.clear(this)
      return Outcome.DONE
    }
    if (AppUpdater.isRefused(this, release)) return Outcome.DONE
    if (!mayDownload && !AppUpdater.isReady(this, release)) return Outcome.DONE

    val apk = try {
      AppUpdater.fetch(this, release, { stop.get() }) { AppUpdateModule.emitDownloadProgress(it) }
    } catch (e: AppUpdater.StoppedException) {
      AppUpdateModule.emitInstallStatus("paused", null)
      return Outcome.TRY_AGAIN
    } catch (e: Exception) {
      if (e is AppUpdater.NotNewerException || e is AppUpdater.RefusedException) {
        AppUpdateModule.emitInstallStatus("refused", e.message)
        return Outcome.DONE
      }
      throw e
    }
    AppUpdateModule.emitInstallStatus("ready", null)

    // On screen: the app asks, or onAppLeft installs it later.
    if (AppUpdater.isOnScreen) return Outcome.DONE
    if (!AppUpdater.installsSilently(this)) {
      AppUpdater.notifyReady(this, release.version)
      return Outcome.DONE
    }
    if (!AppUpdater.canInstallNow(this)) return Outcome.INSTALL_LATER
    return try {
      AppUpdater.install(this, release, apk, background = true)
      Outcome.DONE
    } catch (e: AppUpdater.StoppedException) {
      Outcome.INSTALL_LATER
    }
  }

  companion object {
    private const val TAG = "AppUpdate"
    private const val JOB_REGULAR = 48101
    private const val JOB_NOW = 48102
    private const val JOB_INSTALL = 48103
    private val CHECK_EVERY_MS = TimeUnit.HOURS.toMillis(6)

    // Job id -> set to true to stop it.
    private val running = ConcurrentHashMap<Int, AtomicBoolean>()

    private fun scheduler(context: Context) =
      context.getSystemService(Context.JOB_SCHEDULER_SERVICE) as JobScheduler

    private fun builder(context: Context, id: Int) =
      JobInfo.Builder(id, ComponentName(context, AppUpdateJobService::class.java))
        .setBackoffCriteria(TimeUnit.MINUTES.toMillis(5), JobInfo.BACKOFF_POLICY_EXPONENTIAL)

    private fun schedule(context: Context, job: JobInfo) {
      try {
        scheduler(context).schedule(job)
      } catch (e: Exception) {
        Log.w(TAG, "Could not schedule the update check", e)
      }
    }

    /** Starts, or with automatic updates off stops, the regular check. */
    fun apply(context: Context) {
      val jobs = scheduler(context)
      if (!AppUpdater.isAutomatic(context)) {
        listOf(JOB_REGULAR, JOB_NOW, JOB_INSTALL).forEach(jobs::cancel)
        return
      }
      // Scheduling it again would start its waiting time over.
      if (jobs.getPendingJob(JOB_REGULAR) != null) return
      schedule(
        context,
        builder(context, JOB_REGULAR)
          .setPeriodic(CHECK_EVERY_MS)
          .setPersisted(true)
          .setRequiredNetworkType(JobInfo.NETWORK_TYPE_UNMETERED)
          .apply { if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) setRequiresStorageNotLow(true) }
          .build()
      )
    }

    /** The open app found a new version: download it without getting in the way. */
    fun downloadNow(context: Context) {
      val network = if (AppUpdater.isWifiOnly(context)) JobInfo.NETWORK_TYPE_UNMETERED else JobInfo.NETWORK_TYPE_ANY
      // Scheduling it again would cut off a running download, but starts one
      // that is waiting (up to hours) after a network error right away.
      @Suppress("DEPRECATION")
      if (running.containsKey(JOB_NOW) && scheduler(context).getPendingJob(JOB_NOW)?.networkType == network) return
      schedule(context, builder(context, JOB_NOW).setRequiredNetworkType(network).build())
    }

    /** The app went off the screen: a downloaded update may go in after a while. */
    fun onAppLeft(context: Context) {
      if (AppUpdater.isAutomatic(context) && AppUpdater.readyVersion(context) != null) installLater(context)
    }

    private fun installLater(context: Context) {
      schedule(
        context,
        builder(context, JOB_INSTALL)
          .setMinimumLatency(AppUpdater.AWAY_MS + TimeUnit.SECONDS.toMillis(10))
          .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY)
          .build()
      )
    }
  }
}
