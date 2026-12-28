package com.connect.app.links

import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.SystemClock
import java.util.Locale

/**
 * Links to the website (https://connect-bd.online/...) that Android hands to
 * the app, kept until the app can open them: React Native may still be
 * starting, or the app may be locked or signed out.
 *
 * Which screen belongs to a link is decided in src/lib/appLinkTargets.ts. Any
 * app can send one, so a link only ever opens a screen and never does anything.
 */
object AppLinks {
  private val HOSTS = setOf("connect-bd.online", "www.connect-bd.online")

  /**
   * Pages only the website has. Android cannot leave them out (a profile is
   * connect-bd.online/anyname), so they go on to the browser from here.
   * The same list is in src/lib/appLinkTargets.ts.
   */
  private val WEB_ONLY = setOf(
    ".well-known", "api", "assets", "call", "child-safety", "delete-account", "download-app",
    "expo", "face", "forgot-password", "groups", "images", "marketplace", "portfolio", "privacy",
    "privacy-policy", "reset-password", "static", "terms", "terms-of-service",
    "test-notifications", "video-call", "wallet",
  )

  /** Files of the website. Names of people may hold a dot too, so by ending. */
  private val FILE = Regex(
    "\\.(apk|bin|css|gif|html?|ico|ipa|jpe?g|js|json|map|mjs|mobileconfig|mp3|mp4|ogg|pdf|png|svg|" +
      "ttf|txt|wasm|wav|webm|webmanifest|webp|woff2?|xml)$",
    RegexOption.IGNORE_CASE,
  )

  /** Someone who unlocks or signs in later than this has moved on. */
  private const val MAX_AGE_MS = 10 * 60_000L

  private var waiting: String? = null
  private var since = 0L

  /** Told when a link comes in while the app runs. */
  @Volatile
  var listener: (() -> Unit)? = null

  fun isOurs(uri: Uri): Boolean =
    uri.scheme?.lowercase(Locale.ROOT) in setOf("https", "http") &&
      uri.host?.lowercase(Locale.ROOT) in HOSTS

  fun isForBrowser(uri: Uri): Boolean {
    val first = uri.pathSegments.firstOrNull() ?: return false
    return first.lowercase(Locale.ROOT) in WEB_ONLY || FILE.containsMatchIn(uri.path.orEmpty())
  }

  /**
   * Opens the link in the phone's browser, never in this app again: the
   * selector asks for an app that opens every website, which only browsers do.
   */
  fun openInBrowser(context: Context, uri: Uri): Boolean {
    val anyWebsite = Intent(Intent.ACTION_VIEW, Uri.fromParts("http", "", null))
      .addCategory(Intent.CATEGORY_BROWSABLE)
    val open = Intent(Intent.ACTION_VIEW, uri)
      .addCategory(Intent.CATEGORY_BROWSABLE)
      .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
    open.selector = anyWebsite
    return try {
      context.startActivity(open)
      true
    } catch (_: ActivityNotFoundException) {
      false
    }
  }

  fun offer(link: String) {
    synchronized(this) {
      waiting = link
      since = SystemClock.elapsedRealtime()
    }
    listener?.invoke()
  }

  /** The link that waits, once. */
  @Synchronized
  fun take(): String? {
    val link = waiting
    waiting = null
    return link?.takeIf { SystemClock.elapsedRealtime() - since <= MAX_AGE_MS }
  }
}
