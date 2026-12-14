package com.connect.app.adblock

/**
 * The little of IPv4, UDP, TCP and DNS the ad blocker needs. Only packets sent
 * to its own DNS address reach it, so anything else is ignored.
 *
 * No Android imports: this runs on the JVM in tests.
 */
internal class DnsQuery private constructor(
  private val packet: ByteArray,
  private val ipHeader: Int,
  /** The DNS message inside the packet. */
  val message: ByteArray,
  /** Name asked for, lower case, or null when the question can't be read. */
  val name: String?,
  val type: Int,
  private val questionEnd: Int,
) {
  /** IP packet carrying [answer] back to whoever asked. */
  fun reply(answer: ByteArray): ByteArray {
    val total = IP_HEADER + UDP_HEADER + answer.size
    val out = ByteArray(total)
    writeIpHeader(out, total, PROTOCOL_UDP, packet)
    // Ports swapped. A zero UDP checksum means "none" on IPv4.
    packet.copyInto(out, IP_HEADER, ipHeader + 2, ipHeader + 4)
    packet.copyInto(out, IP_HEADER + 2, ipHeader, ipHeader + 2)
    out.put16(IP_HEADER + 4, UDP_HEADER + answer.size)
    answer.copyInto(out, IP_HEADER + UDP_HEADER)
    return out
  }

  /**
   * "This name is nowhere": 0.0.0.0 or ::, which connections give up on at
   * once, and no records for other types. Saying the name does not exist makes
   * some apps ask again and again.
   */
  fun blockedReply(): ByteArray {
    val addressBytes = when (type) {
      TYPE_A -> 4
      TYPE_AAAA -> 16
      else -> 0
    }
    val answerBytes = if (addressBytes == 0) 0 else 12 + addressBytes
    val answer = message.copyOf(questionEnd + answerBytes)
    answer.writeResponseHeader(rcode = 0, answers = if (addressBytes == 0) 0 else 1)
    if (addressBytes > 0) {
      var at = questionEnd
      answer.put16(at, 0xC00C) // the name in the question
      answer.put16(at + 2, type)
      answer.put16(at + 4, 1)
      at += 6
      answer.put16(at, 0)
      answer.put16(at + 2, BLOCKED_TTL_SECONDS)
      answer.put16(at + 4, addressBytes)
      // The address itself stays zero.
      for (i in at + 6 until answer.size) answer[i] = 0
    }
    return reply(answer)
  }

  /** "The server failed", so the app finds out now and not after a timeout. */
  fun failedReply(): ByteArray {
    val answer = message.copyOf(questionEnd)
    answer.writeResponseHeader(rcode = 2, answers = 0)
    return reply(answer)
  }

  private fun ByteArray.writeResponseHeader(rcode: Int, answers: Int) {
    this[2] = (0x80 or (this[2].toInt() and 0x01)).toByte() // response, "recursion desired" as asked
    this[3] = (0x80 or rcode).toByte()
    put16(4, if (questionEnd > DNS_HEADER) 1 else 0)
    put16(6, answers)
    put16(8, 0)
    put16(10, 0)
  }

  companion object {
    const val TYPE_A = 1
    const val TYPE_AAAA = 28

    /** Short, so allowing a name or turning the blocker off shows quickly. */
    const val BLOCKED_TTL_SECONDS = 30

    /** The DNS query in the first [length] bytes of [buffer], or null. */
    fun parse(buffer: ByteArray, length: Int): DnsQuery? {
      val ipHeader = ipv4HeaderLength(buffer, length, PROTOCOL_UDP) ?: return null
      if (length < ipHeader + UDP_HEADER + DNS_HEADER) return null
      if (buffer.get16(ipHeader + 2) != DNS_PORT) return null
      val end = ipHeader + buffer.get16(ipHeader + 4)
      if (end > length || end < ipHeader + UDP_HEADER + DNS_HEADER) return null
      val message = buffer.copyOfRange(ipHeader + UDP_HEADER, end)
      if (message[2].toInt() and 0x80 != 0) return null // an answer, not a question
      val packet = buffer.copyOf(ipHeader + UDP_HEADER)

      val question = if (message.get16(4) == 1) readQuestion(message) else null
      return DnsQuery(
        packet, ipHeader, message,
        name = question?.first,
        type = question?.let { message.get16(it.second - 4) } ?: 0,
        questionEnd = question?.second ?: DNS_HEADER,
      )
    }

    /** Name and end offset of the first question. */
    private fun readQuestion(message: ByteArray): Pair<String, Int>? {
      val name = StringBuilder()
      var at = DNS_HEADER
      while (true) {
        if (at >= message.size) return null
        val label = message[at].toInt() and 0xFF
        at += 1
        if (label == 0) break
        if (label > 63 || at + label > message.size) return null
        if (name.isNotEmpty()) name.append('.')
        for (i in at until at + label) {
          val c = (message[i].toInt() and 0xFF).toChar()
          name.append(if (c in 'A'..'Z') c + 32 else c)
        }
        at += label
      }
      if (at + 4 > message.size) return null
      return name.toString() to at + 4
    }
  }
}

/**
 * Refuses a TCP connection. Phones try DNS over TLS on every DNS server; told
 * "no" at once, they go on with plain DNS instead of waiting.
 */
internal fun tcpRefusal(buffer: ByteArray, length: Int): ByteArray? {
  val ipHeader = ipv4HeaderLength(buffer, length, PROTOCOL_TCP) ?: return null
  if (length < ipHeader + TCP_HEADER) return null
  val flags = buffer[ipHeader + 13].toInt()
  if (flags and TCP_RST != 0) return null
  val total = buffer.get16(2)
  val tcpHeader = ((buffer[ipHeader + 12].toInt() and 0xF0) shr 4) * 4
  val payload = (total - ipHeader - tcpHeader).coerceAtLeast(0)

  val out = ByteArray(IP_HEADER + TCP_HEADER)
  writeIpHeader(out, out.size, PROTOCOL_TCP, buffer)
  buffer.copyInto(out, IP_HEADER, ipHeader + 2, ipHeader + 4)
  buffer.copyInto(out, IP_HEADER + 2, ipHeader, ipHeader + 2)
  if (flags and TCP_ACK != 0) buffer.copyInto(out, IP_HEADER + 4, ipHeader + 8, ipHeader + 12)
  val counted = payload + (if (flags and TCP_SYN != 0) 1 else 0) + (if (flags and TCP_FIN != 0) 1 else 0)
  val acknowledged = buffer.get32(ipHeader + 4) + counted
  out.put16(IP_HEADER + 8, (acknowledged ushr 16).toInt() and 0xFFFF)
  out.put16(IP_HEADER + 10, acknowledged.toInt() and 0xFFFF)
  out[IP_HEADER + 12] = (TCP_HEADER / 4 shl 4).toByte()
  out[IP_HEADER + 13] = (TCP_RST or TCP_ACK).toByte()
  // The TCP checksum also covers the addresses, protocol and length.
  val pseudoHeader = sum16(out, 12, 20) + PROTOCOL_TCP + TCP_HEADER
  out.put16(IP_HEADER + 16, checksum(sum16(out, IP_HEADER, out.size) + pseudoHeader))
  return out
}

private const val IP_HEADER = 20
private const val UDP_HEADER = 8
private const val TCP_HEADER = 20
private const val DNS_HEADER = 12
private const val DNS_PORT = 53
private const val PROTOCOL_TCP = 6
private const val PROTOCOL_UDP = 17
private const val TCP_FIN = 0x01
private const val TCP_SYN = 0x02
private const val TCP_RST = 0x04
private const val TCP_ACK = 0x10

/** Header length of a whole (not fragmented) IPv4 packet of [protocol]. */
private fun ipv4HeaderLength(buffer: ByteArray, length: Int, protocol: Int): Int? {
  if (length < IP_HEADER || (buffer[0].toInt() and 0xF0) != 0x40) return null
  if (buffer[9].toInt() != protocol) return null
  if (buffer.get16(6) and 0x3FFF != 0) return null
  val header = (buffer[0].toInt() and 0x0F) * 4
  return header.takeIf { it >= IP_HEADER && buffer.get16(2) in it..length }
}

/** Header of an answer to [request]: same addresses, the other way round. */
private fun writeIpHeader(out: ByteArray, total: Int, protocol: Int, request: ByteArray) {
  out[0] = 0x45
  out.put16(2, total)
  out[6] = 0x40 // don't fragment
  out[8] = 64
  out[9] = protocol.toByte()
  request.copyInto(out, 12, 16, 20)
  request.copyInto(out, 16, 12, 16)
  out.put16(10, checksum(sum16(out, 0, IP_HEADER)))
}

private fun sum16(bytes: ByteArray, from: Int, to: Int): Int {
  var sum = 0
  for (i in from until to step 2) sum += bytes.get16(i)
  return sum
}

private fun checksum(sum: Int): Int {
  var folded = sum
  while (folded ushr 16 != 0) folded = (folded and 0xFFFF) + (folded ushr 16)
  return folded.inv() and 0xFFFF
}

internal fun ByteArray.get16(at: Int): Int =
  ((this[at].toInt() and 0xFF) shl 8) or (this[at + 1].toInt() and 0xFF)

private fun ByteArray.get32(at: Int): Long =
  (get16(at).toLong() shl 16) or get16(at + 2).toLong()

private fun ByteArray.put16(at: Int, value: Int) {
  this[at] = (value ushr 8).toByte()
  this[at + 1] = value.toByte()
}
