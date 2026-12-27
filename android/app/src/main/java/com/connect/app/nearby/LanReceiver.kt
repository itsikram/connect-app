package com.connect.app.nearby

import android.content.Context
import android.util.Log
import org.json.JSONArray
import org.json.JSONObject
import java.io.BufferedInputStream
import java.net.InetSocketAddress
import java.net.ServerSocket
import java.net.Socket
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.CountDownLatch
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit

/**
 * This phone's receiver on the local network, running while the Connect
 * Share screen is open (and while files are still coming in). See LanHttp
 * for the requests.
 */
class LanReceiver(private val context: Context) {
  /** Who this phone is; sent back to a probe that knows the key. */
  @Volatile var card: JSONObject = JSONObject()
  @Volatile var key: String = ""
  @Volatile private var server: ServerSocket? = null
  private val pool = Executors.newCachedThreadPool { r -> Thread(r, "share-lan").apply { isDaemon = true } }
  private val pending = ConcurrentHashMap<String, PendingOffer>()
  /** Open connections by address, so one phone cannot use up this one. */
  private val connections = HashMap<String, Int>()

  private class PendingOffer(val tid: String, val address: String) {
    val latch = CountDownLatch(1)
    @Volatile var accept = false
    @Volatile var reason: String? = null
  }

  val port: Int get() = server?.localPort ?: 0
  val running: Boolean get() = server?.isClosed == false

  @Synchronized
  fun start(card: JSONObject, key: String): Int {
    this.card = card
    this.key = key
    server?.takeIf { !it.isClosed }?.let { return it.localPort }
    val socket = bind(LanHttp.PORT) ?: bind(0) ?: throw IllegalStateException("No free port")
    server = socket
    Thread({ acceptLoop(socket) }, "share-lan-accept").apply { isDaemon = true }.start()
    Log.i(TAG, "receiver on port ${socket.localPort}")
    return socket.localPort
  }

  private fun bind(port: Int): ServerSocket? = try {
    ServerSocket().apply {
      reuseAddress = true
      receiveBufferSize = 512 * 1024
      bind(InetSocketAddress(port), 16)
    }
  } catch (_: Exception) {
    null
  }

  @Synchronized
  fun stop() {
    try { server?.close() } catch (_: Exception) {}
    server = null
    // Offers still on screen can no longer be answered.
    pending.values.forEach { it.reason = "closed"; it.latch.countDown() }
  }

  /** JavaScript's answer to an offer. */
  fun answer(tid: String, accept: Boolean, reason: String?): Boolean {
    val offer = pending[tid] ?: return false
    offer.accept = accept
    offer.reason = reason
    offer.latch.countDown()
    return true
  }

  private fun acceptLoop(socket: ServerSocket) {
    while (!socket.isClosed) {
      try {
        val client = socket.accept()
        val address = addressOf(client)
        if (!enter(address)) {
          client.close()
          continue
        }
        try {
          pool.execute { try { handle(client) } finally { leave(address) } }
        } catch (_: Throwable) { // no thread left
          leave(address)
          client.close()
        }
      } catch (_: Exception) {
        if (socket.isClosed) break
      }
    }
  }

  private fun addressOf(socket: Socket): String = socket.inetAddress?.hostAddress ?: ""

  private fun enter(address: String): Boolean = synchronized(connections) {
    val mine = connections[address] ?: 0
    if (mine >= MAX_PER_ADDRESS || connections.values.sum() >= MAX_CONNECTIONS) return@synchronized false
    connections[address] = mine + 1
    true
  }

  private fun leave(address: String) = synchronized(connections) {
    val left = (connections[address] ?: 1) - 1
    if (left > 0) connections[address] = left else connections.remove(address)
    Unit
  }

  private fun handle(socket: Socket) {
    try {
      socket.use {
        socket.soTimeout = 10_000
        socket.receiveBufferSize = 512 * 1024
        val input = BufferedInputStream(socket.getInputStream(), 128 * 1024)
        val out = socket.getOutputStream()
        val head = LanHttp.parseRequest(input) ?: return
        socket.soTimeout = 30_000
        if (!head.path.startsWith(LanHttp.PREFIX)) return LanHttp.respond(out, 404, "{}")
        when (head.method to head.path.removePrefix(LanHttp.PREFIX)) {
          "GET" to "hello" -> hello(head, out)
          "POST" to "offer" -> offer(socket, head, input, out)
          "PUT" to "file" -> file(socket, head, input, out)
          "GET" to "state" -> state(head, out)
          "POST" to "cancel" -> cancel(socket, head, out)
          else -> LanHttp.respond(out, 404, "{}")
        }
      }
    } catch (error: Exception) {
      Log.w(TAG, "request failed: ${error.message}")
    }
  }

  private fun hello(head: LanHttp.Head, out: java.io.OutputStream) {
    val body = JSONObject().put("app", LanHttp.APP).put("v", 1)
    if (head.query["k"] != key || key.isEmpty()) return LanHttp.respond(out, 403, body.toString())
    for (name in listOf("pid", "name", "pic", "device")) body.put(name, card.optString(name))
    LanHttp.respond(out, 200, body.toString())
  }

  private fun offer(socket: Socket, head: LanHttp.Head, input: java.io.InputStream, out: java.io.OutputStream) {
    val text = LanHttp.readBody(input, head.contentLength, 512 * 1024) ?: return LanHttp.respond(out, 413, "{}")
    val body = try { JSONObject(text) } catch (_: Exception) { return LanHttp.respond(out, 400, "{}") }
    if (key.isEmpty() || body.optString("k") != key) return LanHttp.respond(out, 403, "{\"accept\":false,\"reason\":\"key\"}")
    val tid = body.optString("tid")
    if (!Transfers.validTid(tid) || pending.containsKey(tid) || Transfers.get(tid) != null) {
      return LanHttp.respond(out, 409, "{\"accept\":false,\"reason\":\"duplicate\"}")
    }
    val from = body.optJSONObject("from") ?: JSONObject()
    val rawFiles = body.optJSONArray("files") ?: JSONArray()
    if (rawFiles.length() == 0 || rawFiles.length() > 500) return LanHttp.respond(out, 400, "{}")
    val files = (0 until rawFiles.length()).map { i ->
      val f = rawFiles.getJSONObject(i)
      val (name, mime) = FileStore.honest(f.optString("name", "file"), f.optString("mime", "application/octet-stream").take(120))
      TransferFile(name, f.optLong("size", -1L).coerceAtLeast(0L), mime, null)
    }
    if (files.any { it.size > MAX_FILE_BYTES }) return LanHttp.respond(out, 400, "{}")
    val offer = PendingOffer(tid, addressOf(socket))
    val room = synchronized(pending) {
      val fits = pending.size < MAX_OFFERS && pending.values.count { it.address == offer.address } < MAX_OFFERS_PER_ADDRESS
      fits && pending.putIfAbsent(tid, offer) == null
    }
    if (!room) return LanHttp.respond(out, 200, "{\"accept\":false,\"reason\":\"busy\"}")
    ShareEvents.emit("offer", JSONObject().apply {
      put("tid", tid)
      put("via", "lan")
      put("nfc", body.optBoolean("nfc", false))
      put("ip", offer.address)
      put("from", JSONObject().apply {
        put("profileId", from.optString("pid").take(64))
        put("name", from.optString("name").take(80))
        put("profilePic", from.optString("pic").take(600))
        put("deviceName", from.optString("device").take(48))
      })
      put("files", JSONArray().apply {
        files.forEach { put(JSONObject().put("name", it.name).put("size", it.size).put("mime", it.mime)) }
      })
      put("total", files.sumOf { it.size })
    })
    val answered = offer.latch.await(OFFER_WAIT_S, TimeUnit.SECONDS)
    pending.remove(tid)
    if (!answered || offer.reason == "closed") {
      ShareEvents.emit("end", JSONObject().put("tid", tid).put("direction", "receive").put("status", "expired"))
      return LanHttp.respond(out, 200, "{\"accept\":false,\"reason\":\"timeout\"}")
    }
    if (offer.reason == "cancelled") {
      return LanHttp.respond(out, 200, "{\"accept\":false,\"reason\":\"cancelled\"}")
    }
    if (!offer.accept) {
      return LanHttp.respond(out, 200, JSONObject().put("accept", false).put("reason", offer.reason ?: "declined").toString())
    }
    val transfer = Transfer(tid, "receive", "lan", files, from.optString("name").ifBlank { "someone" })
    transfer.token = Transfers.token()
    transfer.state = "transferring"
    Transfers.add(context, transfer)
    transfer.progress(true)
    LanHttp.respond(out, 200, JSONObject().put("accept", true).put("token", transfer.token).toString())
  }

  /** Only a transfer accepted here over the Wi-Fi, and only with the token handed out for it. */
  private fun mayTouch(transfer: Transfer, head: LanHttp.Head): Boolean =
    transfer.direction == "receive" && transfer.via == "lan" && transfer.token != null && head.query["t"] == transfer.token

  private fun file(socket: Socket, head: LanHttp.Head, input: java.io.InputStream, out: java.io.OutputStream) {
    val transfer = Transfers.get(head.query["tid"] ?: "") ?: return LanHttp.respond(out, 410, "{}")
    if (!mayTouch(transfer, head)) return LanHttp.respond(out, 403, "{}")
    if (transfer.cancelled) return LanHttp.respond(out, 410, "{}")
    val index = head.query["i"]?.toIntOrNull() ?: return LanHttp.respond(out, 400, "{}")
    val entry = transfer.files.getOrNull(index) ?: return LanHttp.respond(out, 400, "{}")
    val length = head.contentLength
    if (length != entry.size) return LanHttp.respond(out, 400, "{\"error\":\"size\"}")
    // Each file once: again and again would fill the phone.
    if (!entry.taken.compareAndSet(false, true)) return LanHttp.respond(out, 409, "{}")
    transfer.fileIndex = index
    transfer.current = socket
    val saved = try {
      FileStore.create(context, entry.name, entry.mime)
    } catch (error: Exception) {
      LanHttp.respond(out, 507, "{\"error\":\"storage\"}")
      transfer.abort()
      Transfers.end(transfer, "failed", "storage")
      return
    }
    var remaining = length
    entry.done = 0
    try {
      val buffer = ByteArray(256 * 1024)
      while (remaining > 0) {
        if (transfer.cancelled) throw java.io.IOException("cancelled")
        val n = input.read(buffer, 0, minOf(buffer.size.toLong(), remaining).toInt())
        if (n < 0) break
        saved.stream.write(buffer, 0, n)
        remaining -= n
        entry.done += n
        transfer.progress()
      }
    } catch (error: Exception) {
      remaining = maxOf(remaining, 1)
    }
    if (remaining > 0) {
      saved.discard(context)
      entry.done = 0
      // The sender either stopped (it says so with cancel) or the Wi-Fi went.
      Thread.sleep(1500)
      if (Transfers.get(transfer.tid) != null) {
        if (transfer.cancelled) Transfers.end(transfer, "cancelled") else Transfers.end(transfer, "failed", "connection")
      }
      return
    }
    saved.finish(context)
    entry.savedUri = saved.shareUri.toString()
    ShareEvents.emit("file", JSONObject().apply {
      put("tid", transfer.tid)
      put("index", index)
      put("uri", entry.savedUri)
      put("name", entry.name)
      put("mime", entry.mime)
      put("size", entry.size)
    })
    LanHttp.respond(out, 200, "{\"ok\":true}")
    transfer.current = null
    transfer.progress(true)
    if (transfer.files.all { it.savedUri != null }) Transfers.end(transfer, "done")
  }

  private fun state(head: LanHttp.Head, out: java.io.OutputStream) {
    val tid = head.query["tid"] ?: ""
    val transfer = Transfers.get(tid)
    val state = when {
      transfer == null -> "gone"
      !mayTouch(transfer, head) -> return LanHttp.respond(out, 403, "{}")
      transfer.cancelled -> "cancelled"
      else -> transfer.state
    }
    LanHttp.respond(out, 200, JSONObject().put("state", state).toString())
  }

  private fun cancel(socket: Socket, head: LanHttp.Head, out: java.io.OutputStream) {
    val tid = head.query["tid"] ?: ""
    pending[tid]?.let { offer ->
      if (key.isNotEmpty() && head.query["k"] == key && offer.address == addressOf(socket)) {
        offer.reason = "cancelled"
        offer.latch.countDown()
        ShareEvents.emit("end", JSONObject().put("tid", tid).put("direction", "receive").put("status", "cancelled").put("byPeer", true))
        return LanHttp.respond(out, 200, "{\"ok\":true}")
      }
    }
    val transfer = Transfers.get(tid) ?: return LanHttp.respond(out, 200, "{\"ok\":true}")
    if (!mayTouch(transfer, head)) return LanHttp.respond(out, 403, "{}")
    transfer.cancelledByPeer = true
    transfer.abort()
    LanHttp.respond(out, 200, "{\"ok\":true}")
    Transfers.end(transfer, "cancelled")
  }

  /** Our side stops a transfer: the sender sees the connection drop and asks state. */
  fun cancel(tid: String) {
    pending[tid]?.let { it.reason = "declined"; it.latch.countDown() }
    val transfer = Transfers.get(tid) ?: return
    transfer.abort()
    Transfers.end(transfer, "cancelled")
  }

  companion object {
    private const val TAG = "ConnectShareLan"
    private const val OFFER_WAIT_S = 80L
    private const val MAX_CONNECTIONS = 32
    private const val MAX_PER_ADDRESS = 8
    private const val MAX_OFFERS = 5
    private const val MAX_OFFERS_PER_ADDRESS = 3
    private const val MAX_FILE_BYTES = 1L shl 40
  }
}
