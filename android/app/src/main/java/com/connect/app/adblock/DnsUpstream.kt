package com.connect.app.adblock

import java.io.DataInputStream
import java.io.IOException
import java.net.DatagramPacket
import java.net.DatagramSocket
import java.net.InetAddress
import java.net.InetSocketAddress
import java.net.Socket

/** Asks the network's own DNS servers, the ones the phone would use anyway. */
internal class DnsUpstream(private val port: Int = 53) {
  /** The answer to [query], or null when no server gave one. */
  fun resolve(query: ByteArray, servers: List<InetAddress>): ByteArray? {
    for (server in servers.take(MAX_SERVERS)) {
      try {
        val answer = overUdp(query, server)
        val truncated = answer[2].toInt() and 0x02 != 0
        return if (truncated) overTcp(query, server) ?: answer else answer
      } catch (e: IOException) {
        // Next server.
      }
    }
    return null
  }

  private fun overUdp(query: ByteArray, server: InetAddress): ByteArray =
    // A socket per question gives each its own random port, so nobody can
    // slip in a made-up answer.
    DatagramSocket().use { socket ->
      socket.connect(server, port)
      socket.send(DatagramPacket(query, query.size))
      val answer = DatagramPacket(ByteArray(MAX_MESSAGE), MAX_MESSAGE)
      val deadline = System.nanoTime() + TIMEOUT_MS * 1_000_000L
      while (true) {
        val left = ((deadline - System.nanoTime()) / 1_000_000).toInt()
        if (left <= 0) throw IOException("No answer from $server")
        socket.soTimeout = left
        socket.receive(answer)
        if (answer.length >= 12 && answer.data[0] == query[0] && answer.data[1] == query[1]) {
          return answer.data.copyOf(answer.length)
        }
      }
      @Suppress("UNREACHABLE_CODE")
      throw IOException()
    }

  /** Long answers only come whole over TCP. */
  private fun overTcp(query: ByteArray, server: InetAddress): ByteArray? = try {
    Socket().use { socket ->
      socket.soTimeout = TIMEOUT_MS
      socket.connect(InetSocketAddress(server, port), TIMEOUT_MS)
      val framed = ByteArray(query.size + 2)
      framed[0] = (query.size ushr 8).toByte()
      framed[1] = query.size.toByte()
      query.copyInto(framed, 2)
      socket.getOutputStream().write(framed)
      val input = DataInputStream(socket.getInputStream())
      val length = input.readUnsignedShort()
      if (length in 12..MAX_MESSAGE) ByteArray(length).also { input.readFully(it) } else null
    }
  } catch (e: IOException) {
    null
  }

  companion object {
    /** Longest answer passed on; Android's resolver takes up to 8 KB. */
    const val MAX_MESSAGE = 8192
    private const val TIMEOUT_MS = 2500
    private const val MAX_SERVERS = 3
  }
}
