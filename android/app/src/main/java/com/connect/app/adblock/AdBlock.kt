package com.connect.app.adblock

import android.app.AlarmManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.net.VpnService
import android.os.Build
import android.os.SystemClock
import android.util.Log
import java.io.File
import java.util.TimeZone
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean

/**
 * What the ad blocker is set to and what it has done, shared by the service
 * that blocks and the screen that shows it. Names looked up stay in memory,
 * never on disk or off the phone.
 */
internal object AdBlock {
  enum class Status { OFF, STARTING, ON }

  /** A blocked name, for "Recently blocked". */
  class Blocked(val name: String, val phoneAd: Boolean, val count: Int, val at: Long)

  val brand = PhoneBrand.detect(Build.BRAND, Build.MANUFACTURER)
  val brandLabel = PhoneBrand.label(Build.BRAND, Build.MANUFACTURER)

  @Volatile var status = Status.OFF
    private set

  /** Why it went off by itself: "replaced", "permission" or "failed". */
  @Volatile var problem: String? = null
    private set

  /** Server set under Settings → Private DNS; lookups then go around us. */
  @Volatile var privateDns: String? = null

  /** Names being blocked right now. */
  @Volatile var listSize = 0

  @Volatile var onChange: (() -> Unit)? = null

  fun setStatus(next: Status, why: String? = null) {
    status = next
    problem = why
    changed()
  }

  fun changed() {
    onChange?.invoke()
  }

  // --- Settings ------------------------------------------------------------

  private fun prefs(context: Context) =
    context.applicationContext.getSharedPreferences("ad_block", Context.MODE_PRIVATE)

  fun isEnabled(context: Context) = prefs(context).getBoolean("enabled", false)
  fun setEnabled(context: Context, on: Boolean) = prefs(context).edit().putBoolean("enabled", on).apply()

  fun blocksPhoneAds(context: Context) = prefs(context).getBoolean("phone_ads", true)
  fun blocksOtherAds(context: Context) = prefs(context).getBoolean("other_ads", true)
  fun setOptions(context: Context, phoneAds: Boolean, otherAds: Boolean) =
    prefs(context).edit().putBoolean("phone_ads", phoneAds).putBoolean("other_ads", otherAds).apply()

  fun allowed(context: Context): Set<String> = prefs(context).getStringSet("allowed", null).orEmpty()
  fun setAllowed(context: Context, name: String, allow: Boolean) {
    val names = if (allow) allowed(context) + name else allowed(context) - name
    prefs(context).edit().putStringSet("allowed", names).apply()
    if (allow) synchronized(recent) { recent.remove(name) }
  }

  // --- Counters ------------------------------------------------------------

  private var countsLoaded = false
  private var day = 0L
  private var today = 0
  private var phoneToday = 0
  private var total = 0L
  private var unsaved = 0

  // Most recent last.
  private val recent = LinkedHashMap<String, Blocked>()

  class Counts(val today: Int, val phoneToday: Int, val total: Long)

  fun counts(context: Context): Counts = synchronized(recent) {
    loadCounts(context)
    Counts(today, phoneToday, total)
  }

  fun recentlyBlocked(): List<Blocked> = synchronized(recent) { recent.values.toList().asReversed() }

  fun countBlocked(context: Context, name: String, phoneAd: Boolean) = synchronized(recent) {
    loadCounts(context)
    today += 1
    if (phoneAd) phoneToday += 1
    total += 1
    unsaved += 1
    val before = recent.remove(name)
    recent[name] = Blocked(name, phoneAd, (before?.count ?: 0) + 1, System.currentTimeMillis())
    if (recent.size > RECENT_LIMIT) recent.remove(recent.keys.first())
    if (unsaved >= SAVE_EVERY) saveCounts(context)
  }

  fun saveCounts(context: Context): Unit = synchronized(recent) {
    if (unsaved == 0) return
    unsaved = 0
    prefs(context).edit()
      .putLong("day", day).putInt("today", today).putInt("phone_today", phoneToday).putLong("total", total)
      .apply()
  }

  private fun loadCounts(context: Context) {
    val now = System.currentTimeMillis()
    val currentDay = (now + TimeZone.getDefault().getOffset(now)) / TimeUnit.DAYS.toMillis(1)
    if (!countsLoaded) {
      val saved = prefs(context)
      day = saved.getLong("day", currentDay)
      today = saved.getInt("today", 0)
      phoneToday = saved.getInt("phone_today", 0)
      total = saved.getLong("total", 0)
      countsLoaded = true
    }
    if (day != currentDay) {
      day = currentDay
      today = 0
      phoneToday = 0
    }
  }

  // --- Block lists -----------------------------------------------------------

  private val downloads = Executors.newSingleThreadExecutor { Thread(it, "ad-block-lists") }
  private val downloading = AtomicBoolean(false)
  @Volatile private var lastTry = 0L

  val isUpdating: Boolean get() = downloading.get()

  private fun lists(context: Context) = BlockLists(File(context.applicationContext.filesDir, "adblock"))

  private fun wantedLists(context: Context): List<String> = listOfNotNull(
    brand.remoteList.takeIf { blocksPhoneAds(context) },
    BlockLists.GENERAL.takeIf { blocksOtherAds(context) },
  )

  /** When the oldest list in use was downloaded; 0 when one is missing. */
  fun listsUpdatedAt(context: Context): Long {
    val lists = lists(context)
    return wantedLists(context).minOfOrNull { lists.updatedAt(it) } ?: 0
  }

  fun buildFilter(context: Context): DnsFilter {
    val lists = lists(context)
    val phoneAds = if (blocksPhoneAds(context)) {
      listOf(
        DomainSet.of(brand.domains + LOCK_SCREEN_AD_DOMAINS),
        brand.remoteList?.let { lists.load(it) } ?: DomainSet.EMPTY,
      )
    } else {
      emptyList()
    }
    val otherAds = if (blocksOtherAds(context)) {
      listOf(DomainSet.of(AD_NETWORK_DOMAINS), lists.load(BlockLists.GENERAL))
    } else {
      emptyList()
    }
    return DnsFilter(phoneAds, otherAds, allowed(context)).also { listSize = it.size }
  }

  /**
   * Downloads lists that are missing or a week old, or all with [force].
   * [done] gets whether any list changed and whether any failed.
   */
  fun updateLists(context: Context, force: Boolean, done: (updated: Boolean, failed: Boolean) -> Unit) {
    val now = System.currentTimeMillis()
    val lists = lists(context)
    val due = wantedLists(context).filter { force || now - lists.updatedAt(it) > LIST_MAX_AGE_MS }
    if (due.isEmpty() || (!force && now - lastTry < RETRY_GAP_MS) || !downloading.compareAndSet(false, true)) {
      done(false, false)
      return
    }
    lastTry = now
    changed()
    downloads.execute {
      var updated = false
      var failed = false
      for (name in due) {
        try {
          lists.download(name)
          updated = true
        } catch (e: Exception) {
          Log.w(TAG, "Could not update $name", e)
          failed = true
        }
      }
      downloading.set(false)
      done(updated, failed)
      changed()
    }
  }

  // --- On and off ------------------------------------------------------------

  /**
   * Turns blocking back on after a restart, an app update or the phone maker's
   * battery saver closing the app. Does nothing when it was off, or when the
   * user has since given the VPN place to another app.
   */
  fun resume(context: Context) {
    if (!isEnabled(context) || status != Status.OFF) return
    try {
      if (VpnService.prepare(context) == null) {
        AdBlockVpnService.start(context)
      } else {
        setEnabled(context, false)
        setStatus(Status.OFF, "permission")
      }
    } catch (e: Exception) {
      Log.w(TAG, "Could not resume ad blocking", e)
    }
  }

  /**
   * While on, looks every 15 minutes whether blocking still runs: after the
   * app is killed Android drops the VPN and does not start it again, and some
   * phones kill often. The alarm waits for the phone to be awake.
   */
  fun keepWatch(context: Context, on: Boolean) {
    val alarms = context.getSystemService(AlarmManager::class.java)
    val check = PendingIntent.getBroadcast(
      context, 0, Intent(context, AdBlockBootReceiver::class.java).setAction(ACTION_CHECK),
      PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
    )
    if (on) {
      alarms.setInexactRepeating(
        AlarmManager.ELAPSED_REALTIME, SystemClock.elapsedRealtime() + CHECK_EVERY_MS, CHECK_EVERY_MS, check,
      )
    } else {
      alarms.cancel(check)
    }
  }

  const val TAG = "AdBlock"
  const val ACTION_CHECK = "com.connect.app.adblock.CHECK"
  private val CHECK_EVERY_MS = TimeUnit.MINUTES.toMillis(15)
  private const val RECENT_LIMIT = 60
  private const val SAVE_EVERY = 20
  private val LIST_MAX_AGE_MS = TimeUnit.DAYS.toMillis(7)
  private val RETRY_GAP_MS = TimeUnit.MINUTES.toMillis(30)
}
