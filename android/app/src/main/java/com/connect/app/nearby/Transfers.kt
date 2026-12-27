package com.connect.app.nearby

import android.content.Context
import org.json.JSONArray
import org.json.JSONObject
import java.io.Closeable
import java.security.SecureRandom
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.atomic.AtomicBoolean

/** Sends events to JavaScript (NearbyShareModule) as JSON strings. */
object ShareEvents {
  @Volatile var sink: ((String, String) -> Unit)? = null

  fun emit(name: String, data: JSONObject) {
    try { sink?.invoke(name, data.toString()) } catch (_: Exception) {}
  }
}

/** A file inside a transfer, with what has arrived or gone out so far. */
class TransferFile(val name: String, val size: Long, val mime: String, val source: String?) {
  @Volatile var done = 0L
  @Volatile var savedUri: String? = null
  /** Set by the one upload that brings this file. */
  val taken = AtomicBoolean(false)
}

/**
 * One transfer in either direction. The native side owns the bytes, so the
 * transfer keeps going (and its state stays right) while JavaScript is paused
 * with the app in the background.
 */
class Transfer(
  val tid: String,
  /** send or receive */
  val direction: String,
  /** lan or live */
  val via: String,
  val files: List<TransferFile>,
  val peerName: String,
) {
  val total: Long = files.sumOf { maxOf(0L, it.size) }
  val startedAt = System.currentTimeMillis()
  @Volatile var cancelled = false
  @Volatile var cancelledByPeer = false
  @Volatile var state = "waiting"
  @Volatile var current: Closeable? = null
  @Volatile var token: String? = null
  @Volatile var fileIndex = 0
  @Volatile private var lastEmit = 0L
  private val samples = ArrayDeque<Pair<Long, Long>>()

  val bytes: Long get() = files.sumOf { it.done }

  fun abort() {
    cancelled = true
    try { current?.close() } catch (_: Exception) {}
  }

  @Synchronized
  fun speed(): Long {
    val now = System.currentTimeMillis()
    samples.addLast(now to bytes)
    while (samples.size > 2 && now - samples.first().first > 3000) samples.removeFirst()
    val first = samples.first()
    val ms = now - first.first
    return if (ms < 300) 0 else (bytes - first.second) * 1000 / ms
  }

  fun progress(force: Boolean = false) {
    val now = System.currentTimeMillis()
    if (!force && now - lastEmit < 200) return
    lastEmit = now
    ShareEvents.emit("progress", JSONObject().apply {
      put("tid", tid)
      put("direction", direction)
      put("bytes", bytes)
      put("total", total)
      put("file", fileIndex)
      put("speed", speed())
      put("state", state)
    })
    TransferService.update()
  }

  fun toJson(): JSONObject = JSONObject().apply {
    put("tid", tid)
    put("direction", direction)
    put("via", via)
    put("state", state)
    put("bytes", bytes)
    put("total", total)
    put("file", fileIndex)
    put("peerName", peerName)
    put("files", JSONArray().apply {
      files.forEach { f ->
        put(JSONObject().apply {
          put("name", f.name)
          put("size", f.size)
          put("mime", f.mime)
          put("done", f.done)
          put("uri", f.savedUri ?: JSONObject.NULL)
        })
      }
    })
  }
}

object Transfers {
  private val all = ConcurrentHashMap<String, Transfer>()
  private val random = SecureRandom()
  @Volatile var appContext: Context? = null

  fun get(tid: String): Transfer? = all[tid]
  fun list(): List<Transfer> = all.values.toList()
  val isEmpty: Boolean get() = all.isEmpty()

  fun add(context: Context, transfer: Transfer) {
    appContext = context.applicationContext
    all[transfer.tid] = transfer
    TransferService.update()
  }

  /** status: done, failed, cancelled, declined, expired */
  fun end(transfer: Transfer, status: String, error: String? = null) {
    if (all.remove(transfer.tid) == null) return
    transfer.state = status
    ShareEvents.emit("end", JSONObject().apply {
      put("tid", transfer.tid)
      put("direction", transfer.direction)
      put("status", status)
      put("byPeer", transfer.cancelledByPeer)
      put("bytes", transfer.bytes)
      put("total", transfer.total)
      if (error != null) put("error", error)
      put("files", transfer.toJson().getJSONArray("files"))
    })
    TransferService.update()
  }

  fun token(length: Int = 24): String {
    val chars = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789"
    return (1..length).map { chars[random.nextInt(chars.length)] }.joinToString("")
  }

  fun validTid(value: String?): Boolean = value != null && Regex("^[A-Za-z0-9_-]{8,64}$").matches(value)
}
