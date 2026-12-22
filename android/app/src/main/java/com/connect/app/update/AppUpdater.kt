package com.connect.app.update

import android.Manifest
import android.app.Activity
import android.app.ActivityManager
import android.app.Application
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.SharedPreferences
import android.content.pm.PackageInfo
import android.content.pm.PackageInstaller
import android.content.pm.PackageManager
import android.media.AudioManager
import android.os.Build
import android.os.Bundle
import android.os.SystemClock
import android.util.Log
import androidx.core.app.NotificationCompat
import com.connect.app.MainActivity
import com.connect.app.R
import org.json.JSONObject
import java.io.File
import java.io.FileInputStream
import java.io.FileOutputStream
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.locks.ReentrantLock

/**
 * Keeps the sideloaded Connect app up to date: finds the version set in admin,
 * downloads its APK (continuing a broken-off download) and installs it.
 * Used by the app itself ([AppUpdateModule]) and, while it is closed, by
 * [AppUpdateJobService]. Blocking: call off the main thread.
 *
 * Android 12+ installs an update of the app by itself without a tap when the
 * user once allowed "Install unknown apps" for Connect. Installing closes the
 * app, so that waits until Connect is off the screen and not in use. Older
 * Android always asks, so there the user gets a "ready to install" prompt.
 */
object AppUpdater {
  private const val TAG = "AppUpdate"

  /** One version offered by the server. */
  data class Release(val version: String, val url: String) {
    val key get() = "$version|$url"
  }

  /** The APK is not a newer build than the installed one. */
  class NotNewerException(message: String) : Exception(message)

  /** This APK can never be installed over this app: trying again is pointless. */
  class RefusedException(message: String) : Exception(message)

  /** The download was told to stop; the part already saved is kept. */
  class StoppedException : Exception("The download was stopped")

  // ---- settings, saved from JavaScript -------------------------------------

  private const val PREFS = "app_update"
  private const val KEY_API = "api"
  private const val KEY_AUTO = "auto"
  private const val KEY_WIFI_ONLY = "wifi_only"
  private const val KEY_READY = "ready"
  private const val KEY_READY_VERSION = "ready_version"
  private const val KEY_REFUSED = "refused"
  private const val KEY_REFUSED_REASON = "refused_reason"
  private const val KEY_REFUSED_UNTIL = "refused_until"
  private const val KEY_FAILED = "failed"
  private const val KEY_FAILED_COUNT = "failed_count"
  private const val KEY_INSTALLING = "installing"
  private const val KEY_NEEDS_TAP = "needs_tap"
  private const val KEY_NOTIFIED = "notified"
  private const val KEY_LAST_VERSION = "last_version"

  // Failures that may pass (a damaged download, a full phone): after this many
  // tries of one version, once a day.
  private const val MAX_TRIES = 3
  private const val PAUSE_MS = 24 * 60 * 60 * 1000L

  private fun prefs(context: Context): SharedPreferences =
    context.applicationContext.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

  fun configure(context: Context, apiBaseUrl: String, auto: Boolean, wifiOnly: Boolean) {
    prefs(context).edit()
      .putString(KEY_API, apiBaseUrl.trimEnd('/'))
      .putBoolean(KEY_AUTO, auto)
      .putBoolean(KEY_WIFI_ONLY, wifiOnly)
      .apply()
  }

  /** Off until the app ran once and passed its settings on. */
  fun isAutomatic(context: Context): Boolean =
    prefs(context).getBoolean(KEY_AUTO, false) && !prefs(context).getString(KEY_API, "").isNullOrEmpty()

  fun isWifiOnly(context: Context): Boolean = prefs(context).getBoolean(KEY_WIFI_ONLY, false)

  // ---- which version -------------------------------------------------------

  /** The version the server offers, or null when none is set. */
  fun latest(context: Context): Release? {
    val api = prefs(context).getString(KEY_API, "").orEmpty()
    if (api.isEmpty()) return null
    val connection = open("$api/connect/", null)
    try {
      val json = JSONObject(connection.inputStream.bufferedReader().use { it.readText() })
      val version = json.optString("appVersion").trim()
      val url = json.optString("apkUrl").trim()
      return if (version.isEmpty() || url.isEmpty()) null else Release(version, url)
    } finally {
      connection.disconnect()
    }
  }

  fun isNewer(context: Context, release: Release): Boolean =
    compareVersions(release.version, installedPackageInfo(context).versionName.orEmpty()) > 0

  /** Compares 1.2.3-style versions like compareVersions in src/lib/appUpdate.ts. */
  fun compareVersions(a: String, b: String): Int {
    fun parts(version: String) =
      version.split('.').map { part -> part.takeWhile(Char::isDigit).toIntOrNull() ?: 0 }
    val left = parts(a)
    val right = parts(b)
    for (i in 0 until maxOf(left.size, right.size)) {
      val diff = (left.getOrNull(i) ?: 0).compareTo(right.getOrNull(i) ?: 0)
      if (diff != 0) return diff
    }
    return 0
  }

  // ---- state ---------------------------------------------------------------

  /** Version that is downloaded, checked and waiting to be installed, or null. */
  fun readyVersion(context: Context): String? {
    val version = prefs(context).getString(KEY_READY_VERSION, null) ?: return null
    return if (apkFile(context, version).exists()) version else null
  }

  fun isReady(context: Context, release: Release) =
    prefs(context).getString(KEY_READY, null) == release.key && apkFile(context, release.version).exists()

  private fun markReady(context: Context, release: Release) {
    prefs(context).edit().putString(KEY_READY, release.key).putString(KEY_READY_VERSION, release.version).apply()
  }

  fun isRefused(context: Context, release: Release): Boolean = refusedKey(context) == release.key

  /** "version|url" of the update that is not tried by itself now, or null. */
  fun refusedKey(context: Context): String? =
    prefs(context).getString(KEY_REFUSED, null)
      ?.takeIf { System.currentTimeMillis() < prefs(context).getLong(KEY_REFUSED_UNTIL, Long.MAX_VALUE) }

  fun refusedReason(context: Context): String? = prefs(context).getString(KEY_REFUSED_REASON, null)

  /** Leaves this version and link alone, for good or for [pauseMs]. */
  private fun refuse(context: Context, key: String, reason: String?, pauseMs: Long? = null) {
    Log.w(TAG, "Not trying $key by itself ${if (pauseMs == null) "again" else "for a while"}: $reason")
    prefs(context).edit()
      .putString(KEY_REFUSED, key)
      .putString(KEY_REFUSED_REASON, reason)
      .putLong(KEY_REFUSED_UNTIL, if (pauseMs == null) Long.MAX_VALUE else System.currentTimeMillis() + pauseMs)
      .apply()
    dropDownload(context)
  }

  private fun dropDownload(context: Context) {
    prefs(context).edit().remove(KEY_READY).remove(KEY_READY_VERSION).apply()
    updatesDir(context).listFiles()?.forEach { it.delete() }
  }

  /** The running version is what the server offers: forget everything about older updates. */
  fun clear(context: Context) {
    prefs(context).edit()
      .remove(KEY_REFUSED).remove(KEY_REFUSED_REASON).remove(KEY_REFUSED_UNTIL)
      .remove(KEY_FAILED).remove(KEY_FAILED_COUNT)
      .remove(KEY_INSTALLING).remove(KEY_NOTIFIED)
      .apply()
    dropDownload(context)
  }

  // ---- download ------------------------------------------------------------

  private const val MAX_REDIRECTS = 6
  private const val SPARE_BYTES = 50L * 1024 * 1024
  private val downloadLock = ReentrantLock()

  private fun updatesDir(context: Context) = File(context.cacheDir, "updates").apply { mkdirs() }

  private fun apkFile(context: Context, version: String): File {
    val safe = version.replace(Regex("[^0-9A-Za-z._-]"), "").ifEmpty { "latest" }
    return File(updatesDir(context), "Connect-$safe.apk")
  }

  /**
   * Downloads [release] and checks that it can update this app. A download
   * that broke off goes on where it stopped. Only one runs at a time: a second
   * caller waits for the first and gets the same file.
   */
  fun fetch(
    context: Context,
    release: Release,
    stopped: () -> Boolean = { false },
    onProgress: (Double) -> Unit = {}
  ): File {
    val refusedBefore = isRefused(context, release)
    downloadLock.lock()
    try {
      // The caller we waited for found out that it cannot be installed. (Asked
      // again later, for "Update now", it does get another try.)
      if (!refusedBefore && isRefused(context, release)) {
        val reason = refusedReason(context).orEmpty()
        throw if (reason == NOT_NEWER) NotNewerException(reason) else RefusedException(reason)
      }
      val apk = apkFile(context, release.version)
      if (isReady(context, release)) {
        onProgress(1.0)
        return apk
      }
      download(context, release, apk, stopped, onProgress)
      check(context, release, apk)
      markReady(context, release)
      return apk
    } finally {
      downloadLock.unlock()
    }
  }

  private fun download(
    context: Context,
    release: Release,
    target: File,
    stopped: () -> Boolean,
    onProgress: (Double) -> Unit
  ) {
    val part = File(target.path + ".part")
    val source = File(target.path + ".source") // which link the part came from
    // Drop older updates, and this version's APK when admin replaced it.
    updatesDir(context).listFiles()?.forEach { if (it != part && it != source) it.delete() }
    if (!part.exists() || !source.exists() || source.readText() != release.url) {
      part.delete()
      source.writeText(release.url)
    }

    var have = part.length()
    val connection = open(release.url, if (have > 0) have else null)
    try {
      // "bytes 1000-1999/2000"
      val range = connection.getHeaderField("Content-Range")
      val resumed = connection.responseCode == HttpURLConnection.HTTP_PARTIAL &&
        range?.substringAfter("bytes ")?.substringBefore('-')?.trim()?.toLongOrNull() == have
      if (!resumed) have = 0
      val total = if (resumed) {
        range?.substringAfterLast('/')?.toLongOrNull() ?: -1L
      } else {
        connection.contentLengthLong
      }
      // Android needs room for its own copy while it installs.
      if (total > 0 && updatesDir(context).usableSpace < 2 * total - have + SPARE_BYTES) {
        throw IllegalStateException("No space left for the update")
      }

      var lastEmit = 0L
      connection.inputStream.use { input ->
        FileOutputStream(part, resumed).use { output ->
          val buffer = ByteArray(64 * 1024)
          while (true) {
            if (stopped()) throw StoppedException()
            val read = input.read(buffer)
            if (read < 0) break
            output.write(buffer, 0, read)
            have += read
            val now = SystemClock.elapsedRealtime()
            if (total > 0 && now - lastEmit > 250) {
              lastEmit = now
              onProgress(have.toDouble() / total)
            }
          }
        }
      }
      if (total > 0 && have != total) {
        if (have > total) part.delete()
        throw IllegalStateException("Download incomplete ($have of $total bytes)")
      }
    } finally {
      connection.disconnect()
    }

    if (!part.renameTo(target)) {
      part.delete()
      throw IllegalStateException("Could not save the update")
    }
    source.delete()
    onProgress(1.0)
  }

  // HttpURLConnection does not follow redirects between http and https, and
  // APK hosts (GitHub releases, Drive, CDNs) usually redirect.
  private fun open(url: String, from: Long?): HttpURLConnection {
    var current = URL(url)
    repeat(MAX_REDIRECTS) {
      val connection = (current.openConnection() as HttpURLConnection).apply {
        connectTimeout = 15_000
        readTimeout = 30_000
        instanceFollowRedirects = false
        if (from != null) {
          setRequestProperty("Range", "bytes=$from-")
          // A compressed body would not match the byte range.
          setRequestProperty("Accept-Encoding", "identity")
        }
      }
      val code = connection.responseCode
      if (code in 300..399) {
        val location = connection.getHeaderField("Location")
        connection.disconnect()
        if (location.isNullOrEmpty()) throw IllegalStateException("Redirect without location")
        current = URL(current, location)
        return@repeat
      }
      if (code == 416 && from != null) {
        // The saved part does not fit this file: start over.
        connection.disconnect()
        return open(url, null)
      }
      if (code != HttpURLConnection.HTTP_OK && code != HttpURLConnection.HTTP_PARTIAL) {
        connection.disconnect()
        throw IllegalStateException("Download failed (HTTP $code)")
      }
      return connection
    }
    throw IllegalStateException("Too many redirects")
  }

  // ---- check ---------------------------------------------------------------

  /** Guards against a wrong APK link, another app, another signer or an older build. */
  private fun check(context: Context, release: Release, apk: File) {
    val archive = archiveInfo(context, apk, 0)
    if (archive == null) {
      apk.delete()
      noteFailure(context, release.key, "The downloaded file is not a valid APK")
      throw IllegalStateException("The downloaded file is not a valid APK")
    }
    val problem = when {
      archive.packageName != context.packageName -> "The APK is for another app (${archive.packageName})"
      !isSignedLikeUs(context, apk) -> "The signatures do not match the installed app"
      else -> null
    }
    if (problem != null) {
      refuse(context, release.key, problem)
      throw RefusedException(problem)
    }
    val installed = installedPackageInfo(context)
    val archiveCode = versionCodeOf(archive)
    val installedCode = versionCodeOf(installed)
    // Android itself would take the same build number again, whatever the version says.
    val newer = archiveCode > installedCode ||
      archiveCode == installedCode &&
      compareVersions(archive.versionName.orEmpty(), installed.versionName.orEmpty()) > 0
    if (!newer) {
      val reason = "APK is ${archive.versionName} ($archiveCode), installed is ${installed.versionName} ($installedCode)"
      refuse(context, release.key, NOT_NEWER)
      throw NotNewerException(reason)
    }
  }

  /** Android refuses an update from another signer; find out before asking it. */
  private fun isSignedLikeUs(context: Context, apk: File): Boolean {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.P) return true
    val flag = PackageManager.GET_SIGNING_CERTIFICATES
    val theirs = archiveInfo(context, apk, flag)?.signingInfo ?: return true
    @Suppress("DEPRECATION")
    val ours = context.packageManager.getPackageInfo(context.packageName, flag).signingInfo ?: return true
    if (theirs.hasMultipleSigners() || ours.hasMultipleSigners()) return true
    val known = ours.apkContentsSigners ?: return true
    // The history also lists the keys a newer one replaced.
    return theirs.signingCertificateHistory.orEmpty().any { it in known }
  }

  private fun archiveInfo(context: Context, apk: File, flags: Int): PackageInfo? =
    @Suppress("DEPRECATION")
    context.packageManager.getPackageArchiveInfo(apk.absolutePath, flags)

  fun installedPackageInfo(context: Context): PackageInfo =
    @Suppress("DEPRECATION")
    context.packageManager.getPackageInfo(context.packageName, 0)

  fun versionCodeOf(info: PackageInfo): Long =
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
      info.longVersionCode
    } else {
      @Suppress("DEPRECATION")
      info.versionCode.toLong()
    }

  // ---- install -------------------------------------------------------------

  const val NOT_NEWER = "not_newer"

  /** "Install unknown apps" is allowed for Connect. */
  fun mayInstall(context: Context): Boolean =
    Build.VERSION.SDK_INT < Build.VERSION_CODES.O || context.packageManager.canRequestPackageInstalls()

  /** Android will install an update of Connect without asking. */
  fun installsSilently(context: Context): Boolean =
    Build.VERSION.SDK_INT >= Build.VERSION_CODES.S &&
      context.checkSelfPermission(Manifest.permission.UPDATE_PACKAGES_WITHOUT_USER_ACTION) ==
      PackageManager.PERMISSION_GRANTED &&
      mayInstall(context) &&
      // Some phone makers ask anyway; found out at the first try of each version.
      !prefs(context).getBoolean(KEY_NEEDS_TAP, false)

  /**
   * Hands [apk] to Android. The outcome comes to [AppUpdateInstallReceiver].
   * [background]: nobody is looking, so a needed tap becomes a notification.
   */
  fun install(context: Context, release: Release, apk: File, background: Boolean) {
    val installer = context.packageManager.packageInstaller
    // Sessions nobody finished each hold a copy of their APK.
    installer.mySessions.forEach {
      try {
        installer.abandonSession(it.sessionId)
      } catch (_: Exception) {
      }
    }
    prefs(context).edit().putString(KEY_INSTALLING, release.key).apply()
    val params = PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL).apply {
      setAppPackageName(context.packageName)
      setSize(apk.length())
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
        setRequireUserAction(PackageInstaller.SessionParams.USER_ACTION_NOT_REQUIRED)
      }
    }
    val sessionId = installer.createSession(params)
    try {
      installer.openSession(sessionId).use { session ->
        FileInputStream(apk).use { input ->
          session.openWrite("base.apk", 0, apk.length()).use { output ->
            input.copyTo(output)
            session.fsync(output)
          }
        }
        // Copying took a while: the app may have been opened meanwhile.
        if (background && !canInstallNow(context)) throw StoppedException()
        val intent = Intent(context, AppUpdateInstallReceiver::class.java)
          .setAction(AppUpdateInstallReceiver.ACTION)
          .putExtra(AppUpdateInstallReceiver.EXTRA_BACKGROUND, background)
        // The system adds the status extras, so the intent must be mutable.
        val flags = PendingIntent.FLAG_UPDATE_CURRENT or
          (if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) PendingIntent.FLAG_MUTABLE else 0)
        session.commit(PendingIntent.getBroadcast(context, sessionId, intent, flags).intentSender)
      }
    } catch (e: Exception) {
      try {
        installer.abandonSession(sessionId)
      } catch (_: Exception) {
      }
      throw e
    }
  }

  /** Android asked for a tap although nobody is looking: ask with a notification instead. */
  fun onTapNeeded(context: Context) {
    prefs(context).edit().putBoolean(KEY_NEEDS_TAP, true).apply()
    readyVersion(context)?.let { notifyReady(context, it) }
  }

  /**
   * Play Protect or the phone's own security stopped the install. Android reports
   * these with the codes of other failures: a failed check as "aborted", a phone
   * that restricts installs as "incompatible". Only the message tells them apart.
   */
  fun isBlockedByPhone(message: String?): Boolean =
    message != null && (message.contains("VERIFICATION") || message.contains("USER_RESTRICTED"))

  /** An install session failed with PackageInstaller.STATUS_* [code]. */
  fun onInstallFailed(context: Context, code: Int, message: String?) {
    val blocked = isBlockedByPhone(message)
    if (code == PackageInstaller.STATUS_FAILURE_ABORTED && !blocked) return // the user said no
    val key = prefs(context).getString(KEY_INSTALLING, null) ?: return
    when {
      // May pass once the user allows it, so pause instead of giving up on the version.
      blocked -> noteFailure(context, key, message ?: "Install failed ($code)")
      code == PackageInstaller.STATUS_FAILURE_CONFLICT ||
        code == PackageInstaller.STATUS_FAILURE_INCOMPATIBLE ->
        refuse(context, key, message ?: "Install failed ($code)")
      else -> {
        // Damaged on the way: get a fresh copy next time.
        if (code == PackageInstaller.STATUS_FAILURE_INVALID) dropDownload(context)
        noteFailure(context, key, message ?: "Install failed ($code)")
      }
    }
  }

  private fun noteFailure(context: Context, key: String, reason: String) {
    val stored = prefs(context)
    val count = if (stored.getString(KEY_FAILED, null) == key) stored.getInt(KEY_FAILED_COUNT, 0) + 1 else 1
    stored.edit().putString(KEY_FAILED, key).putInt(KEY_FAILED_COUNT, count).apply()
    if (count >= MAX_TRIES) refuse(context, key, reason, PAUSE_MS)
  }

  // ---- is Connect in use? --------------------------------------------------

  /** Time away before an update may close the app: it can be behind a camera or file picker. */
  const val AWAY_MS = 5 * 60 * 1000L

  // Foreground services that mean a call, voice, playback or download is going on.
  private val BUSY_SERVICES = setOf(
    "com.connect.app.OngoingCallService",
    "com.connect.app.IncomingCallRingService",
    "com.connect.app.SpokenMessageService",
    "com.connect.app.walkie.WalkieService",
    "com.connect.app.download.DownloadService",
    "app.notifee.core.ForegroundService",
    "expo.modules.video.playbackService.ExpoVideoPlaybackService"
  )

  @Volatile private var started = 0
  @Volatile private var leftAt = 0L // 0: not opened since this process started

  val isOnScreen get() = started > 0

  /** Follows whether the app is on screen. Call once, from Application.onCreate. */
  fun watch(application: Application) {
    application.registerActivityLifecycleCallbacks(object : Application.ActivityLifecycleCallbacks {
      override fun onActivityStarted(activity: Activity) {
        started += 1
        notifications(activity)?.cancel(NOTIFICATION_ID)
      }

      override fun onActivityStopped(activity: Activity) {
        started = maxOf(0, started - 1)
        if (started > 0) return
        leftAt = SystemClock.elapsedRealtime()
        AppUpdateJobService.onAppLeft(application)
      }

      override fun onActivityCreated(activity: Activity, state: Bundle?) {}
      override fun onActivityResumed(activity: Activity) {}
      override fun onActivityPaused(activity: Activity) {}
      override fun onActivitySaveInstanceState(activity: Activity, state: Bundle) {}
      override fun onActivityDestroyed(activity: Activity) {}
    })
  }

  fun canInstallNow(context: Context): Boolean {
    if (isOnScreen) return false
    if (leftAt > 0 && SystemClock.elapsedRealtime() - leftAt < AWAY_MS) return false
    val audio = context.getSystemService(Context.AUDIO_SERVICE) as AudioManager
    if (audio.mode != AudioManager.MODE_NORMAL || audio.isMusicActive) return false
    // Only ever lists the app's own services.
    @Suppress("DEPRECATION")
    val services = (context.getSystemService(Context.ACTIVITY_SERVICE) as ActivityManager)
      .getRunningServices(Int.MAX_VALUE)
    return services.none { it.foreground && it.service.className in BUSY_SERVICES }
  }

  // ---- notifications -------------------------------------------------------

  private const val NOTIFICATION_ID = 48100
  private const val CHANNEL_READY = "app_update_ready"
  private const val CHANNEL_DONE = "app_update_done"

  private fun notifications(context: Context): NotificationManager? =
    context.getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager

  /** Once per version: tapping opens Connect, which then installs it. */
  fun notifyReady(context: Context, version: String) {
    if (prefs(context).getString(KEY_NOTIFIED, null) == version) return
    prefs(context).edit().putString(KEY_NOTIFIED, version).apply()
    show(
      context, CHANNEL_READY, "App updates", NotificationManager.IMPORTANCE_DEFAULT,
      "Connect $version is ready", "Tap to install the update."
    )
  }

  /** The app was just replaced by a new version (or reinstalled). */
  fun onReplaced(context: Context) {
    val version = installedPackageInfo(context).versionName.orEmpty()
    val before = prefs(context).getString(KEY_LAST_VERSION, null)
    val byUs = prefs(context).getString(KEY_INSTALLING, null) != null
    clear(context)
    prefs(context).edit().remove(KEY_NEEDS_TAP).putString(KEY_LAST_VERSION, version).apply()
    if (byUs && before != version && !isOnScreen) {
      show(
        context, CHANNEL_DONE, "App updated", NotificationManager.IMPORTANCE_LOW,
        "Connect was updated", "You now have version $version. Tap to open."
      )
    }
  }

  private fun show(
    context: Context, channel: String, channelName: String, importance: Int, title: String, text: String
  ) {
    val manager = notifications(context) ?: return
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      manager.createNotificationChannel(NotificationChannel(channel, channelName, importance))
    }
    val open = PendingIntent.getActivity(
      context, NOTIFICATION_ID,
      Intent(context, MainActivity::class.java)
        .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP),
      PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
    )
    try {
      manager.notify(
        NOTIFICATION_ID,
        NotificationCompat.Builder(context, channel)
          .setSmallIcon(R.drawable.ic_notification)
          .setContentTitle(title)
          .setContentText(text)
          .setContentIntent(open)
          .setAutoCancel(true)
          .build()
      )
    } catch (e: SecurityException) {
      Log.w(TAG, "Notifications are not allowed", e)
    }
  }
}
