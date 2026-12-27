package com.connect.app.nearby

import android.content.Context
import android.net.ConnectivityManager
import android.net.Network
import java.io.ByteArrayOutputStream
import java.io.InputStream
import java.io.OutputStream
import java.net.Inet4Address
import java.net.InetSocketAddress
import java.net.Socket
import java.net.URLDecoder
import java.net.URLEncoder

/**
 * The little HTTP/1.1 both phones speak on the local network. Raw sockets on
 * purpose: the app forbids clear-text HTTP for its own requests
 * (usesCleartextTraffic=false), and these never leave the Wi-Fi.
 *
 * Phone to phone, port 53317 (or any free port), paths under /cs/v1:
 *   GET  hello?k=KEY                         who is there (probe)
 *   POST offer        JSON {k, tid, from, files: [{name,size,mime}], total, nfc}
 *                     -> {accept, token} once the receiver answers (up to 80 s)
 *   PUT  file?tid=&i=&t=TOKEN  body = the file (Content-Length = its size)
 *   GET  state?tid=&t=TOKEN    -> {state}
 *   POST cancel?tid=&t=TOKEN|&k=KEY
 */
object LanHttp {
  const val PORT = 53317
  const val PREFIX = "/cs/v1/"
  const val APP = "connect-share"
  private const val MAX_ANSWER = 1024 * 1024

  class Head(val method: String, val path: String, val query: Map<String, String>, val headers: Map<String, String>) {
    val contentLength: Long get() = headers["content-length"]?.toLongOrNull() ?: -1L
  }

  class Response(val code: Int, val body: String)

  /** Reads the request or response head; null when the stream ends first or it is too big. */
  fun readHead(input: InputStream): Pair<String, Map<String, String>>? {
    val buf = ByteArrayOutputStream(512)
    var last = 0
    while (true) {
      val b = input.read()
      if (b < 0) return null
      buf.write(b)
      last = (last shl 8) or b
      if (last == 0x0d0a0d0a) break
      if (buf.size() > 16 * 1024) return null
    }
    val lines = buf.toString("ISO-8859-1").split("\r\n")
    val headers = HashMap<String, String>()
    for (line in lines.drop(1)) {
      val colon = line.indexOf(':')
      if (colon > 0) headers[line.substring(0, colon).trim().lowercase()] = line.substring(colon + 1).trim()
    }
    return lines.first() to headers
  }

  fun parseRequest(input: InputStream): Head? {
    val (first, headers) = readHead(input) ?: return null
    val parts = first.split(' ')
    if (parts.size < 2) return null
    val target = parts[1]
    val path = target.substringBefore('?')
    val query = HashMap<String, String>()
    if (target.contains('?')) {
      for (pair in target.substringAfter('?').split('&')) {
        if (pair.isEmpty()) continue
        val key = decode(pair.substringBefore('='))
        query[key] = decode(pair.substringAfter('=', ""))
      }
    }
    return Head(parts[0].uppercase(), path, query, headers)
  }

  fun readBody(input: InputStream, length: Long, max: Int): String? {
    if (length < 0 || length > max) return null
    val out = ByteArray(length.toInt())
    var read = 0
    while (read < out.size) {
      val n = input.read(out, read, out.size - read)
      if (n < 0) return null
      read += n
    }
    return String(out, Charsets.UTF_8)
  }

  fun respond(output: OutputStream, code: Int, json: String) {
    val body = json.toByteArray(Charsets.UTF_8)
    val text = when (code) {
      200 -> "OK"; 400 -> "Bad Request"; 403 -> "Forbidden"; 404 -> "Not Found"
      409 -> "Conflict"; 410 -> "Gone"; 413 -> "Too Large"; else -> "Error"
    }
    output.write(
      ("HTTP/1.1 $code $text\r\nContent-Type: application/json; charset=utf-8\r\n" +
        "Content-Length: ${body.size}\r\nConnection: close\r\n\r\n").toByteArray(Charsets.ISO_8859_1),
    )
    output.write(body)
    output.flush()
  }

  fun encode(value: String): String = URLEncoder.encode(value, "UTF-8")
  private fun decode(value: String): String = try { URLDecoder.decode(value, "UTF-8") } catch (_: Exception) { value }

  /**
   * A socket to a phone on the local network. With Wi-Fi that has no internet
   * Android may send everything over mobile data, so the socket is tied to
   * the network whose subnet holds the address.
   */
  fun socketTo(context: Context, ip: String, port: Int, connectTimeoutMs: Int, readTimeoutMs: Int): Socket {
    val socket = Socket()
    networkFor(context, ip)?.let { network ->
      try { network.bindSocket(socket) } catch (_: Exception) {}
    }
    socket.tcpNoDelay = true
    socket.soTimeout = readTimeoutMs
    socket.sendBufferSize = 256 * 1024
    socket.connect(InetSocketAddress(ip, port), connectTimeoutMs)
    return socket
  }

  fun networkFor(context: Context, ip: String): Network? {
    val target = ipv4ToInt(ip) ?: return null
    val cm = context.applicationContext.getSystemService(Context.CONNECTIVITY_SERVICE) as? ConnectivityManager ?: return null
    return try {
      @Suppress("DEPRECATION")
      cm.allNetworks.firstOrNull { network ->
        val links = cm.getLinkProperties(network)?.linkAddresses ?: return@firstOrNull false
        links.any { link ->
          val address = link.address as? Inet4Address ?: return@any false
          val own = ipv4ToInt(address.hostAddress ?: return@any false) ?: return@any false
          val prefix = link.prefixLength.coerceIn(8, 32)
          val mask = if (prefix == 32) -1L and 0xffffffffL else (0xffffffffL shl (32 - prefix)) and 0xffffffffL
          (own and mask) == (target and mask)
        }
      }
    } catch (_: Exception) {
      null
    }
  }

  fun ipv4ToInt(ip: String): Long? {
    val parts = ip.split('.')
    if (parts.size != 4) return null
    var value = 0L
    for (part in parts) {
      val n = part.toIntOrNull() ?: return null
      if (n !in 0..255) return null
      value = (value shl 8) or n.toLong()
    }
    return value
  }

  /** A JSON request/response exchange on a fresh socket. */
  fun call(
    context: Context,
    ip: String,
    port: Int,
    method: String,
    pathAndQuery: String,
    json: String?,
    connectTimeoutMs: Int,
    readTimeoutMs: Int,
    onSocket: ((Socket) -> Unit)? = null,
  ): Response {
    socketTo(context, ip, port, connectTimeoutMs, readTimeoutMs).use { socket ->
      onSocket?.invoke(socket)
      val body = json?.toByteArray(Charsets.UTF_8) ?: ByteArray(0)
      val out = socket.getOutputStream()
      out.write(
        ("$method $PREFIX$pathAndQuery HTTP/1.1\r\nHost: $ip:$port\r\nContent-Type: application/json\r\n" +
          "Content-Length: ${body.size}\r\nConnection: close\r\n\r\n").toByteArray(Charsets.ISO_8859_1),
      )
      out.write(body)
      out.flush()
      return readResponse(socket.getInputStream())
    }
  }

  fun readResponse(input: InputStream): Response {
    val (status, headers) = readHead(input) ?: throw java.io.IOException("No answer")
    val code = status.split(' ').getOrNull(1)?.toIntOrNull() ?: throw java.io.IOException("Bad answer")
    val length = headers["content-length"]?.toLongOrNull() ?: -1L
    val text = if (length >= 0) readBody(input, length, MAX_ANSWER) ?: "" else readToEnd(input)
    return Response(code, text)
  }

  /** An answer without a length: all until the other phone closes, within reason. */
  private fun readToEnd(input: InputStream): String {
    val out = ByteArrayOutputStream()
    val buffer = ByteArray(8 * 1024)
    while (true) {
      val n = input.read(buffer)
      if (n < 0) return out.toString("UTF-8")
      out.write(buffer, 0, n)
      if (out.size() > MAX_ANSWER) throw java.io.IOException("Answer too long")
    }
  }
}
