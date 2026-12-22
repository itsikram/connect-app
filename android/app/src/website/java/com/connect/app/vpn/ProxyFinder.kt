package com.connect.app.vpn

import java.util.concurrent.CountDownLatch
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicInteger

/** Checks many public proxies at once; only a few in a hundred work. */
class ProxyFinder {
  @Volatile private var run = 0

  /** Ends the current search; checks already under way are ignored. */
  fun cancel() {
    run++
  }

  /**
   * Blocks until [want] proxies passed or every candidate was checked.
   * [country] keeps only servers that exit there, [avoid] skips servers that
   * exit in that country.
   */
  fun find(
    candidates: List<Upstream>,
    want: Int,
    country: String?,
    avoid: String?,
    onFound: (ProbeResult) -> Unit,
    onProgress: (checked: Int) -> Unit,
  ): Int {
    val id = ++run
    val nextIndex = AtomicInteger(0)
    val checked = AtomicInteger(0)
    val found = AtomicInteger(0)
    val threadCount = minOf(CONCURRENCY, candidates.size)
    if (threadCount == 0) return 0
    val done = CountDownLatch(threadCount)
    val watchdog = Executors.newSingleThreadScheduledExecutor { task ->
      Thread(task, "vpn-probe-timer").apply { isDaemon = true }
    }
    repeat(threadCount) {
      Thread({
        try {
          while (run == id && found.get() < want) {
            val candidate = candidates.getOrNull(nextIndex.getAndIncrement()) ?: break
            val result = ProxyTunnel.probe(candidate, TIMEOUT_MS, watchdog)
            if (run != id) break
            onProgress(checked.incrementAndGet())
            if (result == null) continue
            if (country != null && result.country != country) continue
            if (avoid != null && result.country == avoid) continue
            if (found.incrementAndGet() <= want) onFound(result)
          }
        } catch (_: Exception) {
          // The search ended while this check was starting.
        } finally {
          done.countDown()
        }
      }, "vpn-probe").apply { isDaemon = true }.start()
    }
    // Once enough are found, do not wait for the slow checks still running.
    while (run == id && found.get() < want) {
      if (done.await(100, TimeUnit.MILLISECONDS)) break
    }
    // Lets checks still running use their timers, then the thread ends.
    watchdog.shutdown()
    return minOf(found.get(), want)
  }

  private companion object {
    const val CONCURRENCY = 40
    const val TIMEOUT_MS = 8_000
  }
}
