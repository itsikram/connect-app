package com.connect.app.vpn

import java.io.IOException
import java.io.InputStream
import java.net.InetSocketAddress
import java.net.Socket
import java.util.concurrent.ScheduledExecutorService
import java.util.concurrent.TimeUnit
import javax.net.ssl.SSLSocket
import javax.net.ssl.SSLSocketFactory

/** One proxy server, written as "http://host:port" or "socks5://host:port". */
data class Upstream(val type: String, val host: String, val port: Int) {
  val key: String get() = "$type://$host:$port"

  companion object {
    private val PATTERN = Regex("^(http|socks5)://([A-Za-z0-9.-]+):(\\d{1,5})$")

    fun parse(key: String): Upstream? {
      val match = PATTERN.find(key.trim()) ?: return null
      val port = match.groupValues[3].toInt()
      if (port !in 1..65535) return null
      return Upstream(match.groupValues[1], match.groupValues[2], port)
    }
  }
}

/** A proxy that passed the check, with where its traffic comes out. */
data class ProbeResult(val upstream: Upstream, val ip: String, val country: String, val ms: Long)

/**
 * Tunnels through public proxies. No Android classes here, so it also runs
 * (and is tested) on a plain JVM.
 */
object ProxyTunnel {
  private const val MAX_REPLY_HEAD = 8 * 1024

  /**
   * Asks [upstream] for a connection to the target. The target's name goes to
   * the proxy as text, so it is never looked up from this device.
   */
  fun open(
    upstream: Upstream,
    targetHost: String,
    targetPort: Int,
    connectTimeoutMs: Int,
    replyTimeoutMs: Int,
    onSocket: (Socket) -> Unit = {},
  ): Socket {
    val socket = Socket()
    try {
      onSocket(socket)
      socket.tcpNoDelay = true
      socket.connect(InetSocketAddress(upstream.host, upstream.port), connectTimeoutMs)
      socket.soTimeout = replyTimeoutMs
      if (upstream.type == "socks5") socks5(socket, targetHost, targetPort)
      else httpConnect(socket, targetHost, targetPort)
      return socket
    } catch (e: Exception) {
      socket.closeQuietly()
      throw if (e is IOException) e else IOException(e)
    }
  }

  private fun httpConnect(socket: Socket, host: String, port: Int) {
    val target = if (host.contains(':')) "[$host]:$port" else "$host:$port"
    socket.getOutputStream().write(
      "CONNECT $target HTTP/1.1\r\nHost: $target\r\n\r\n".toByteArray(Charsets.ISO_8859_1),
    )
    val head = readHead(socket.getInputStream(), MAX_REPLY_HEAD)
    if (!Regex("^HTTP/1\\.[01] 200\\b").containsMatchIn(head)) {
      throw IOException("Proxy refused: ${head.lineSequence().firstOrNull()}")
    }
  }

  private fun socks5(socket: Socket, host: String, port: Int) {
    val out = socket.getOutputStream()
    val input = socket.getInputStream()
    out.write(byteArrayOf(5, 1, 0))
    val greeting = input.readExactly(2)
    if (greeting[0].toInt() != 5 || greeting[1].toInt() != 0) throw IOException("SOCKS login needed")
    val name = host.toByteArray(Charsets.ISO_8859_1)
    if (name.size > 255) throw IOException("Host name too long")
    out.write(
      byteArrayOf(5, 1, 0, 3, name.size.toByte()) + name +
        byteArrayOf((port shr 8).toByte(), port.toByte()),
    )
    val reply = input.readExactly(4)
    if (reply[1].toInt() != 0) throw IOException("SOCKS refused: ${reply[1]}")
    val addressLength = when (reply[3].toInt()) {
      1 -> 4
      4 -> 16
      3 -> input.readExactly(1)[0].toInt() and 0xff
      else -> throw IOException("Bad SOCKS reply")
    }
    input.readExactly(addressLength + 2)
  }

  /**
   * Checks a proxy the way the browser will use it: Google must open through
   * it and present its real certificate (many public proxies swap in their
   * own to read the traffic), then Cloudflare says where the traffic exits.
   */
  fun probe(upstream: Upstream, timeoutMs: Int, watchdog: ScheduledExecutorService): ProbeResult? {
    val sockets = ArrayList<Socket>()
    var expired = false
    // Per-read timeouts do not stop a proxy that drips a byte at a time.
    val deadline = watchdog.schedule({
      synchronized(sockets) {
        expired = true
        sockets.forEach { it.closeQuietly() }
      }
    }, timeoutMs.toLong(), TimeUnit.MILLISECONDS)
    val track: (Socket) -> Unit = {
      synchronized(sockets) {
        if (expired) throw IOException("Timed out")
        sockets.add(it)
      }
    }
    return try {
      val google = httpsGet(upstream, "www.google.com", "/generate_204", timeoutMs, track)
      if (!google.startsWith("HTTP/1.1 204")) return null
      val startedAt = System.nanoTime()
      val trace = httpsGet(upstream, "www.cloudflare.com", "/cdn-cgi/trace", timeoutMs, track)
      val ms = (System.nanoTime() - startedAt) / 1_000_000
      val ip = Regex("(?m)^ip=(\\S+)").find(trace)?.groupValues?.get(1) ?: return null
      val country = Regex("(?m)^loc=([A-Z0-9]{2})").find(trace)?.groupValues?.get(1) ?: return null
      ProbeResult(upstream, ip, country, ms)
    } catch (_: Exception) {
      null
    } finally {
      deadline.cancel(false)
      synchronized(sockets) { sockets.forEach { it.closeQuietly() } }
    }
  }

  private fun httpsGet(
    upstream: Upstream,
    host: String,
    path: String,
    timeoutMs: Int,
    track: (Socket) -> Unit,
  ): String {
    val raw = open(upstream, host, 443, timeoutMs, timeoutMs, track)
    val factory = SSLSocketFactory.getDefault() as SSLSocketFactory
    val tls = factory.createSocket(raw, host, 443, true) as SSLSocket
    tls.use {
      it.sslParameters = it.sslParameters.apply { endpointIdentificationAlgorithm = "HTTPS" }
      it.startHandshake()
      it.outputStream.write(
        "GET $path HTTP/1.1\r\nHost: $host\r\nConnection: close\r\n\r\n".toByteArray(Charsets.ISO_8859_1),
      )
      val body = StringBuilder()
      val buffer = ByteArray(2048)
      while (body.length < 16 * 1024) {
        val count = it.inputStream.read(buffer)
        if (count < 0) break
        body.append(String(buffer, 0, count, Charsets.ISO_8859_1))
      }
      return body.toString()
    }
  }
}

/** Reads up to and including the blank line, leaving what follows unread. */
internal fun readHead(input: InputStream, limit: Int): String {
  val head = StringBuilder()
  while (head.length < limit) {
    val byte = input.read()
    if (byte < 0) throw IOException("Closed before the reply ended")
    head.append(byte.toChar())
    if (byte == '\n'.code && head.endsWith("\r\n\r\n")) return head.toString()
  }
  throw IOException("Reply too long")
}

internal fun InputStream.readExactly(count: Int): ByteArray {
  val bytes = ByteArray(count)
  var offset = 0
  while (offset < count) {
    val read = read(bytes, offset, count - offset)
    if (read < 0) throw IOException("Closed early")
    offset += read
  }
  return bytes
}

internal fun Socket.closeQuietly() {
  try {
    close()
  } catch (_: Exception) {
  }
}
