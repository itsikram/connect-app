package com.connect.app.vpn

import java.io.IOException
import java.io.InputStream
import java.io.OutputStream
import java.net.InetAddress
import java.net.ServerSocket
import java.net.Socket
import java.util.Collections
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.ExecutorService
import java.util.concurrent.SynchronousQueue
import java.util.concurrent.ThreadPoolExecutor
import java.util.concurrent.TimeUnit

/**
 * A proxy on 127.0.0.1 that the browser's WebView uses. Each connection goes
 * out through the current public proxy; when that one fails, the same
 * connection is retried through the next, so the page keeps loading while
 * servers come and go.
 *
 * It fails closed: with no working server a connection is dropped, never sent
 * directly. Only HTTPS is carried, so a public proxy sees site names but not
 * page content.
 */
class LocalProxyServer(private val listener: Listener) {
  interface Listener {
    /** Another server took over. */
    fun onSwitched(upstream: Upstream, remaining: Int)

    /** A dead server was dropped from the pool. */
    fun onDropped(upstream: Upstream, remaining: Int)

    /** No server could carry a connection. */
    fun onExhausted()
  }

  private class Entry(val upstream: Upstream) {
    var fails = 0
    var workedAt = 0L

    fun workedRecently() = workedAt != 0L && System.nanoTime() - workedAt < RECENT_NANOS
  }

  private val lock = Any()
  private val pool = ArrayList<Entry>()
  private var current: Entry? = null

  private val sockets: MutableSet<Socket> = Collections.newSetFromMap(ConcurrentHashMap())
  private var server: ServerSocket? = null
  private var workers: ExecutorService? = null
  @Volatile private var running = false

  val port: Int get() = server?.localPort ?: 0

  fun currentServer(): Upstream? = synchronized(lock) { current?.upstream }

  fun start(upstreams: List<Upstream>): Int {
    stop()
    synchronized(lock) {
      pool.clear()
      upstreams.forEach { pool.add(Entry(it)) }
      current = pool.firstOrNull()
    }
    val socket = ServerSocket(0, 64, InetAddress.getByName("127.0.0.1"))
    val threads = newWorkers()
    server = socket
    workers = threads
    running = true
    threads.execute { acceptLoop(socket, threads) }
    return socket.localPort
  }

  fun stop() {
    running = false
    try {
      server?.close()
    } catch (_: IOException) {
    }
    server = null
    sockets.forEach { it.closeQuietly() }
    sockets.clear()
    workers?.shutdownNow()
    workers = null
  }

  fun add(upstreams: List<Upstream>) = synchronized(lock) {
    upstreams.forEach { upstream ->
      if (pool.none { it.upstream == upstream }) pool.add(Entry(upstream))
    }
    if (current == null) current = pool.firstOrNull()
  }

  /** Drops the current server and moves to the next; null when none is left. */
  fun next(): Upstream? {
    // Open tunnels still run through the old server.
    val open: List<Socket>
    val chosen = synchronized(lock) {
      open = sockets.toList()
      current?.let { pool.remove(it) }
      current = pool.firstOrNull()
      current?.upstream
    }
    open.forEach { it.closeQuietly() }
    return chosen
  }

  private fun acceptLoop(socket: ServerSocket, threads: ExecutorService) {
    while (running && !socket.isClosed) {
      val client = try {
        socket.accept()
      } catch (_: IOException) {
        break
      }
      sockets.add(client)
      try {
        threads.execute {
          try {
            serve(client, threads)
          } catch (_: Exception) {
            // The browser closed the connection, or every server failed.
          } finally {
            release(client)
          }
        }
      } catch (_: Exception) {
        release(client)
      }
    }
  }

  private fun serve(client: Socket, threads: ExecutorService) {
    client.tcpNoDelay = true
    client.soTimeout = CLIENT_TIMEOUT_MS
    val input = client.getInputStream()
    val output = client.getOutputStream()

    val target = parseConnect(readHead(input, MAX_REQUEST_HEAD))
    if (target == null) {
      output.write(
        "HTTP/1.1 403 Forbidden\r\nContent-Length: 0\r\nConnection: close\r\n\r\n"
          .toByteArray(Charsets.ISO_8859_1),
      )
      return
    }
    // Answer first, then hold the browser's opening TLS message: it can be
    // sent again through another server as long as nothing has come back.
    output.write("HTTP/1.1 200 OK\r\n\r\n".toByteArray(Charsets.ISO_8859_1))
    val hello = readTlsRecord(input) ?: return

    val link = connect(target.first, target.second, hello) ?: return
    try {
      output.write(link.firstBytes)
      client.soTimeout = 0
      link.socket.soTimeout = 0
      link.socket.keepAlive = true
      val upload = link.socket.getOutputStream()
      threads.execute {
        copy(input, upload)
        link.socket.closeQuietly()
        client.closeQuietly()
      }
      copy(link.socket.getInputStream(), output)
    } finally {
      release(link.socket)
    }
  }

  private class Link(val socket: Socket, val firstBytes: ByteArray)

  private fun connect(host: String, port: Int, hello: ByteArray): Link? {
    val missed = ArrayList<Entry>()
    while (running && missed.size < MAX_ATTEMPTS) {
      val entry = synchronized(lock) {
        current?.takeIf { it !in missed } ?: pool.firstOrNull { it !in missed }
      } ?: break
      var socket: Socket? = null
      try {
        socket = ProxyTunnel.open(entry.upstream, host, port, CONNECT_TIMEOUT_MS, REPLY_TIMEOUT_MS) {
          sockets.add(it)
          if (!running) throw IOException("Stopped")
        }
        socket.getOutputStream().write(hello)
        val buffer = ByteArray(BUFFER_SIZE)
        val count = socket.getInputStream().read(buffer)
        if (count <= 0) throw IOException("No answer through the tunnel")
        // A proxy that answers with its own web page instead of the site.
        if (buffer[0].toInt() != TLS_HANDSHAKE && buffer[0].toInt() != TLS_ALERT) {
          throw IOException("Not a TLS answer")
        }
        // Another server reached the site, so these misses were theirs.
        missed.forEach { failed(it) }
        succeeded(entry)
        return Link(socket, buffer.copyOf(count))
      } catch (_: Exception) {
        socket?.let { release(it) }
        missed.add(entry)
      }
    }
    if (!running) return null
    // Nobody reached it. If a server worked moments ago the site is down, not
    // the servers; otherwise the servers (or this device's network) are.
    if (missed.none { it.workedRecently() }) {
      missed.forEach { failed(it) }
      listener.onExhausted()
    }
    return null
  }

  private fun succeeded(entry: Entry) {
    val switched = synchronized(lock) {
      entry.fails = 0
      entry.workedAt = System.nanoTime()
      val active = current
      // One miss on the current server is normal; repeated ones move on.
      if (active != null && active !== entry && active.fails >= SWITCH_AFTER_FAILS && entry in pool) {
        current = entry
        pool.size
      } else null
    }
    if (switched != null) listener.onSwitched(entry.upstream, switched)
  }

  private fun failed(entry: Entry) {
    var dropped: Int? = null
    var replacement: Upstream? = null
    synchronized(lock) {
      entry.fails++
      if (entry.fails >= DROP_AFTER_FAILS && pool.remove(entry)) {
        dropped = pool.size
        if (current === entry) {
          current = pool.firstOrNull()
          replacement = current?.upstream
        }
      }
    }
    val left = dropped ?: return
    listener.onDropped(entry.upstream, left)
    replacement?.let { listener.onSwitched(it, left) }
  }

  private fun release(socket: Socket) {
    sockets.remove(socket)
    socket.closeQuietly()
  }

  private fun copy(from: InputStream, to: OutputStream) {
    val buffer = ByteArray(BUFFER_SIZE)
    try {
      while (true) {
        val count = from.read(buffer)
        if (count < 0) return
        to.write(buffer, 0, count)
      }
    } catch (_: IOException) {
      // Either side closed.
    }
  }

  private fun parseConnect(head: String): Pair<String, Int>? {
    val match = Regex("^CONNECT (\\[[0-9a-fA-F:.]+]|[^\\s:]+):(\\d{1,5}) HTTP/1\\.[01]\r\n").find(head)
      ?: return null
    return match.groupValues[1].trim('[', ']') to match.groupValues[2].toInt()
  }

  /** The browser's first TLS record, or null when it is not speaking TLS. */
  private fun readTlsRecord(input: InputStream): ByteArray? {
    val header = input.readExactly(5)
    if (header[0].toInt() != TLS_HANDSHAKE) return null
    val length = ((header[3].toInt() and 0xff) shl 8) or (header[4].toInt() and 0xff)
    if (length > MAX_TLS_RECORD) return null
    return header + input.readExactly(length)
  }

  companion object {
    private const val MAX_ATTEMPTS = 4
    private const val RECENT_NANOS = 45_000_000_000L
    private const val SWITCH_AFTER_FAILS = 2
    private const val DROP_AFTER_FAILS = 4
    private const val CLIENT_TIMEOUT_MS = 30_000
    private const val CONNECT_TIMEOUT_MS = 5_000
    private const val REPLY_TIMEOUT_MS = 8_000
    private const val MAX_REQUEST_HEAD = 16 * 1024
    private const val MAX_TLS_RECORD = 18 * 1024
    private const val BUFFER_SIZE = 16 * 1024
    private const val TLS_HANDSHAKE = 0x16
    private const val TLS_ALERT = 0x15

    private fun newWorkers(): ExecutorService =
      ThreadPoolExecutor(0, 256, 20, TimeUnit.SECONDS, SynchronousQueue()) { task ->
        Thread(task, "vpn-proxy").apply { isDaemon = true }
      }
  }
}
