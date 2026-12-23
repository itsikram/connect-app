package com.connect.app.ludo

import org.json.JSONArray
import org.json.JSONObject
import java.io.ByteArrayOutputStream
import java.net.InetSocketAddress
import java.net.ServerSocket
import java.net.Socket
import java.security.SecureRandom
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.ConcurrentLinkedQueue
import java.util.concurrent.ExecutorService
import java.util.concurrent.Executors
import java.util.concurrent.RejectedExecutionException
import java.util.concurrent.Semaphore
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicLong

/**
 * Ludo between phones on the same Wi-Fi or hotspot, with no internet: a small
 * TCP server and client that pass lines of text (UTF-8, one message per line,
 * ending in "\n"). What the lines mean is JavaScript's business
 * (src/lib/ludo/lan); the iPhone side is modules/connect-nearby-share/ios/LudoLanHub.swift.
 *
 * Raw sockets for the same reason as Connect Share (nearby/LanHttp.kt): the
 * app forbids clear-text HTTP, and these never leave the local network.
 *
 * Events, each a JSON object with a "type":
 *   open  {conn, ip}    the server accepted a connection
 *   line  {conn, text}  one received line, without its line end
 *   close {conn}        once per connection, whatever ended it
 * A connection's events keep that order: open, its lines, then close.
 */
class LudoLanHub(
  /** A connected socket to a phone on the local network (LanHttp.socketTo). */
  private val socketTo: (ip: String, port: Int, connectTimeoutMs: Int, readTimeoutMs: Int) -> Socket,
  private val emit: (JSONObject) -> Unit,
) {
  private class Conn(val id: String, val socket: Socket, val accepted: Boolean) {
    /** Held while one of this connection's events goes out, so none follows its close. */
    val gate = Any()
    val ended = AtomicBoolean(false)
    @Volatile var closing = false
    /** Bytes given to send() that are not written yet. */
    val waiting = AtomicLong(0)
    /** One thread per connection, so lines go out whole and in the order they were sent. */
    val writer: ExecutorService =
      Executors.newSingleThreadExecutor { r -> Thread(r, "ludo-lan-write").apply { isDaemon = true } }
  }

  private val conns = ConcurrentHashMap<String, Conn>()
  private val random = SecureRandom()
  private val timer =
    Executors.newSingleThreadScheduledExecutor { r -> Thread(r, "ludo-lan-timer").apply { isDaemon = true } }
  private val probes = Semaphore(SCAN_SOCKETS)
  @Volatile private var server: ServerSocket? = null
  @Volatile private var dead = false

  // ---------------------------------------------------------------- server

  /** The port now listening: the wanted one, or one of the next nine when it is taken. */
  @Synchronized
  fun listen(port: Int): Int {
    server?.takeIf { !it.isClosed }?.let { return it.localPort }
    if (dead) throw IllegalStateException("Closed")
    val first = port.coerceIn(0, 65535)
    for (candidate in first until first + PORT_TRIES) {
      if (candidate > 65535) break
      val bound = bind(candidate) ?: continue
      server = bound
      Thread({ acceptLoop(bound) }, "ludo-lan-accept").apply { isDaemon = true }.start()
      return bound.localPort
    }
    throw IllegalStateException("No free port")
  }

  private fun bind(port: Int): ServerSocket? {
    val socket = try { ServerSocket() } catch (_: Exception) { return null }
    return try {
      socket.reuseAddress = true
      socket.bind(InetSocketAddress(port), 32) // every interface: Wi-Fi and this phone's own hotspot
      socket
    } catch (_: Exception) {
      try { socket.close() } catch (_: Exception) {}
      null
    }
  }

  /** Stops the server and closes the connections it accepted (not the ones made with connect). */
  fun stopListening() {
    val old = synchronized(this) { server.also { server = null } }
    try { old?.close() } catch (_: Exception) {}
    conns.values.filter { it.accepted }.forEach { closeSoon(it) }
  }

  private fun acceptLoop(server: ServerSocket) {
    while (!server.isClosed) {
      val socket = try {
        server.accept()
      } catch (_: Exception) {
        if (server.isClosed) break
        try { Thread.sleep(200) } catch (_: InterruptedException) { break }
        continue
      }
      val conn = Conn(newId(), socket, true)
      try { tune(socket) } catch (_: Exception) {}
      val ip = socket.inetAddress?.hostAddress ?: ""
      val added = synchronized(conn.gate) {
        val ok = add(conn, server)
        if (ok) tell(JSONObject().put("type", "open").put("conn", conn.id).put("ip", ip))
        ok
      }
      if (added) startReader(conn) else discard(conn)
    }
  }

  // ----------------------------------------------------------- connections

  /**
   * Blocks until connected, or throws when the phone is not there in time.
   * opened gets the connection id before any of its lines go out.
   */
  fun connect(ip: String, port: Int, timeoutMs: Int, opened: (String) -> Unit) {
    if (dead) throw IllegalStateException("Closed")
    if (!isIpv4(ip) || port !in 1..65535) throw IllegalArgumentException("Bad address")
    val socket = socketTo(ip, port, timeoutMs.coerceIn(MIN_TIMEOUT_MS, MAX_CONNECT_MS), 0)
    val conn = Conn(newId(), socket, false)
    try { tune(socket) } catch (_: Exception) {}
    if (!add(conn, null)) {
      discard(conn)
      throw IllegalStateException("Closed")
    }
    opened(conn.id)
    startReader(conn)
  }

  /**
   * Queues one line; done(true) once it is written. Never blocks the caller.
   * A failed write closes the connection.
   */
  fun send(id: String, text: String, done: (Boolean) -> Unit) {
    val conn = conns[id]
    if (conn == null || conn.closing || conn.ended.get()) return done(false)
    val bytes = (text + "\n").toByteArray(Charsets.UTF_8)
    val size = bytes.size.toLong()
    if (conn.waiting.addAndGet(size) > MAX_WAITING) {
      // The other phone stopped reading a long time ago.
      conn.waiting.addAndGet(-size)
      drop(conn)
      return done(false)
    }
    try {
      conn.writer.execute {
        var ok = false
        try {
          if (!conn.ended.get()) {
            val out = conn.socket.getOutputStream()
            out.write(bytes)
            out.flush()
            ok = true
          }
        } catch (_: Exception) {
        } finally {
          conn.waiting.addAndGet(-size)
        }
        if (!ok) drop(conn)
        done(ok)
      }
    } catch (_: RejectedExecutionException) {
      conn.waiting.addAndGet(-size)
      done(false)
    }
  }

  fun close(id: String) {
    conns[id]?.let { closeSoon(it) }
  }

  /** The app is going away: everything closes at once. */
  fun shutdown() {
    val old = synchronized(this) {
      dead = true
      server.also { server = null }
    }
    try { old?.close() } catch (_: Exception) {}
    conns.values.toList().forEach { drop(it) }
    timer.shutdownNow()
  }

  /** Accepted connections count only while their server is still the one listening. */
  @Synchronized
  private fun add(conn: Conn, from: ServerSocket?): Boolean {
    if (dead) return false
    if (from != null) {
      if (from.isClosed || server !== from) return false
      if (conns.values.count { it.accepted } >= MAX_ACCEPTED) return false
    }
    return conns.putIfAbsent(conn.id, conn) == null
  }

  /** A socket that never became a connection JavaScript knows about. */
  private fun discard(conn: Conn) {
    conn.ended.set(true)
    try { conn.socket.close() } catch (_: Exception) {}
    conn.writer.shutdown()
  }

  private fun tune(socket: Socket) {
    socket.tcpNoDelay = true
    socket.keepAlive = true
    socket.soTimeout = 0 // JavaScript sends its own heartbeats and closes what went quiet
  }

  private fun startReader(conn: Conn) {
    try {
      Thread({ readLoop(conn) }, "ludo-lan-read").apply { isDaemon = true }.start()
    } catch (_: Throwable) {
      drop(conn)
    }
  }

  private fun readLoop(conn: Conn) {
    try {
      val input = conn.socket.getInputStream()
      val chunk = ByteArray(16 * 1024)
      val line = ByteArrayOutputStream(1024)
      while (!conn.ended.get()) {
        val n = input.read(chunk)
        if (n < 0) break
        var from = 0
        for (i in 0 until n) {
          if (chunk[i] != NEWLINE) continue
          line.write(chunk, from, i - from)
          from = i + 1
          if (line.size() > MAX_LINE) return
          val text = text(line)
          line.reset()
          synchronized(conn.gate) {
            if (!conn.ended.get()) tell(JSONObject().put("type", "line").put("conn", conn.id).put("text", text))
          }
        }
        line.write(chunk, from, n - from)
        if (line.size() > MAX_LINE) return
      }
    } catch (_: Exception) {
    } finally {
      drop(conn)
    }
  }

  /**
   * close() and stopListening(): what was already given to send() still goes
   * out first ("bye", then close), but never for longer than a second.
   */
  private fun closeSoon(conn: Conn) {
    if (conn.waiting.get() <= 0L) return drop(conn)
    conn.closing = true
    try {
      conn.writer.execute { drop(conn) }
      timer.schedule(Runnable { drop(conn) }, CLOSE_WAIT_MS, TimeUnit.MILLISECONDS)
    } catch (_: RejectedExecutionException) {
      drop(conn)
    }
  }

  /** The one place a connection ends; says "close" exactly once. */
  private fun drop(conn: Conn) {
    if (!conn.ended.compareAndSet(false, true)) return
    conns.remove(conn.id, conn)
    try { conn.socket.close() } catch (_: Exception) {}
    conn.writer.shutdown()
    synchronized(conn.gate) { tell(JSONObject().put("type", "close").put("conn", conn.id)) }
  }

  private fun tell(event: JSONObject) {
    try { emit(event) } catch (_: Exception) {}
  }

  private fun newId(): String {
    val chars = "abcdefghijkmnopqrstuvwxyz23456789"
    return (1..ID_LENGTH).map { chars[random.nextInt(chars.length)] }.joinToString("")
  }

  // ------------------------------------------------------------------ scan

  /**
   * Says hello to every address and collects the one-line answers as
   * [{ip, reply}]. Blocks until all are done; never throws. These sockets
   * are not connections: no events, and they are closed right away.
   */
  fun scan(ips: List<String>, port: Int, hello: String, timeoutMs: Int): JSONArray {
    val out = JSONArray()
    try {
      val list = ips.filter { isIpv4(it) }.distinct()
      if (dead || list.isEmpty() || port !in 1..65535) return out
      val timeout = timeoutMs.coerceIn(MIN_TIMEOUT_MS, MAX_SCAN_MS)
      val request = (hello + "\n").toByteArray(Charsets.UTF_8)
      val found = ConcurrentLinkedQueue<Pair<String, String>>()
      val threads = minOf(SCAN_SOCKETS, list.size)
      val pool = Executors.newFixedThreadPool(threads) { r -> Thread(r, "ludo-lan-scan").apply { isDaemon = true } }
      try {
        for (ip in list) {
          pool.execute { ask(ip, port, request, timeout)?.let { found.add(ip to it) } }
        }
        pool.shutdown()
        // Connecting and reading each take the timeout at most.
        val rounds = (list.size + threads - 1) / threads
        pool.awaitTermination(rounds * (2L * timeout + 200L) + 1000L, TimeUnit.MILLISECONDS)
      } finally {
        pool.shutdownNow()
      }
      for ((ip, reply) in found) out.put(JSONObject().put("ip", ip).put("reply", reply))
    } catch (_: Exception) {
    }
    return out
  }

  private fun ask(ip: String, port: Int, request: ByteArray, timeoutMs: Int): String? {
    try {
      probes.acquire() // 48 sockets at most, also with two scans at once
    } catch (_: InterruptedException) {
      return null
    }
    return try {
      socketTo(ip, port, timeoutMs, timeoutMs).use { socket ->
        val out = socket.getOutputStream()
        out.write(request)
        out.flush()
        firstLine(socket, timeoutMs)
      }
    } catch (_: Exception) {
      null
    } finally {
      probes.release()
    }
  }

  /** The first line the other side sends, when all of it comes within the timeout. */
  private fun firstLine(socket: Socket, timeoutMs: Int): String? {
    val input = socket.getInputStream()
    val deadline = System.nanoTime() + timeoutMs * 1_000_000L
    val line = ByteArrayOutputStream(256)
    val chunk = ByteArray(2048)
    while (true) {
      val left = (deadline - System.nanoTime()) / 1_000_000L
      if (left <= 0) return null
      socket.soTimeout = left.toInt().coerceAtLeast(1)
      val n = input.read(chunk)
      if (n < 0) return null
      val end = (0 until n).firstOrNull { chunk[it] == NEWLINE }
      line.write(chunk, 0, end ?: n)
      if (line.size() > MAX_REPLY) return null
      if (end != null) return text(line)
    }
  }

  /** Addresses are numbers only: a name would be looked up first, for longer than any timeout here. */
  private fun isIpv4(ip: String): Boolean {
    val parts = ip.split('.')
    return parts.size == 4 && parts.all { part -> part.length in 1..3 && part.all { it in '0'..'9' } && part.toInt() <= 255 }
  }

  /** The line as text, without the "\r" of a "\r\n" ending. */
  private fun text(line: ByteArrayOutputStream): String {
    val bytes = line.toByteArray()
    val length = if (bytes.isNotEmpty() && bytes[bytes.size - 1] == RETURN) bytes.size - 1 else bytes.size
    return String(bytes, 0, length, Charsets.UTF_8)
  }

  companion object {
    private const val NEWLINE: Byte = 10
    private const val RETURN: Byte = 13
    private const val PORT_TRIES = 10
    private const val ID_LENGTH = 10
    /** Players, plus the phones that are only looking for a game. */
    private const val MAX_ACCEPTED = 64
    private const val MAX_LINE = 512 * 1024
    private const val MAX_REPLY = 16 * 1024
    private const val MAX_WAITING = 4L * 1024 * 1024
    private const val SCAN_SOCKETS = 48
    private const val CLOSE_WAIT_MS = 1000L
    private const val MIN_TIMEOUT_MS = 100
    private const val MAX_CONNECT_MS = 30_000
    private const val MAX_SCAN_MS = 10_000
  }
}
