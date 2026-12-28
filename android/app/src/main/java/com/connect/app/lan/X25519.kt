package com.connect.app.lan

/**
 * X25519 (RFC 7748), the key exchange of the private line between two phones
 * (src/lib/lan/crypto.ts). Android has its own only from version 12 on, and in
 * JavaScript it takes a phone too long. Numbers mod 2^255-19 are 16 limbs of 16
 * bits, as in TweetNaCl; no branch or index depends on the secret.
 */
object X25519 {
  /** The shared secret, or null when the other key is no real one (the result is all zeros). */
  fun exchange(secret: ByteArray, open: ByteArray): ByteArray? {
    if (secret.size != 32 || open.size != 32) return null
    val z = secret.copyOf()
    z[31] = ((z[31].toInt() and 127) or 64).toByte()
    z[0] = (z[0].toInt() and 248).toByte()
    val x = unpack(open)
    val a = LongArray(16).also { it[0] = 1 }
    val b = x.copyOf()
    val c = LongArray(16)
    val d = LongArray(16).also { it[0] = 1 }
    val e = LongArray(16)
    val f = LongArray(16)
    for (i in 254 downTo 0) {
      val r = ((z[i ushr 3].toInt() ushr (i and 7)) and 1).toLong()
      swap(a, b, r)
      swap(c, d, r)
      add(e, a, c)
      sub(a, a, c)
      add(c, b, d)
      sub(b, b, d)
      mul(d, e, e)
      mul(f, a, a)
      mul(a, c, a)
      mul(c, b, e)
      add(e, a, c)
      sub(a, a, c)
      mul(b, a, a)
      sub(c, d, f)
      mul(a, c, A24)
      add(a, a, d)
      mul(c, c, a)
      mul(a, d, f)
      mul(d, b, x)
      mul(b, e, e)
      swap(a, b, r)
      swap(c, d, r)
    }
    invert(c)
    mul(a, a, c)
    val out = pack(a)
    return if (out.fold(0) { sum, byte -> sum or byte.toInt() } == 0) null else out
  }

  private val A24 = LongArray(16).also { it[0] = 0xDB41; it[1] = 1 }

  private fun unpack(n: ByteArray): LongArray {
    val o = LongArray(16) { i -> (n[2 * i].toLong() and 0xff) or ((n[2 * i + 1].toLong() and 0xff) shl 8) }
    o[15] = o[15] and 0x7fff
    return o
  }

  private fun carry(o: LongArray) {
    for (i in 0 until 16) {
      o[i] += 1L shl 16
      val c = o[i] shr 16
      if (i < 15) o[i + 1] += c - 1 else o[0] += 38 * (c - 1)
      o[i] -= c shl 16
    }
  }

  private fun swap(p: LongArray, q: LongArray, bit: Long) {
    val mask = -bit
    for (i in 0 until 16) {
      val t = mask and (p[i] xor q[i])
      p[i] = p[i] xor t
      q[i] = q[i] xor t
    }
  }

  private fun pack(n: LongArray): ByteArray {
    val m = LongArray(16)
    val t = n.copyOf()
    carry(t)
    carry(t)
    carry(t)
    repeat(2) {
      m[0] = t[0] - 0xffed
      for (i in 1 until 15) {
        m[i] = t[i] - 0xffff - ((m[i - 1] shr 16) and 1)
        m[i - 1] = m[i - 1] and 0xffff
      }
      m[15] = t[15] - 0x7fff - ((m[14] shr 16) and 1)
      val b = (m[15] shr 16) and 1
      m[14] = m[14] and 0xffff
      swap(t, m, 1 - b)
    }
    return ByteArray(32) { i -> (t[i / 2] shr (8 * (i and 1))).toByte() }
  }

  private fun add(o: LongArray, a: LongArray, b: LongArray) {
    for (i in 0 until 16) o[i] = a[i] + b[i]
  }

  private fun sub(o: LongArray, a: LongArray, b: LongArray) {
    for (i in 0 until 16) o[i] = a[i] - b[i]
  }

  private fun mul(o: LongArray, a: LongArray, b: LongArray) {
    val t = LongArray(31)
    for (i in 0 until 16) for (j in 0 until 16) t[i + j] += a[i] * b[j]
    for (i in 0 until 15) t[i] += 38 * t[i + 16]
    for (i in 0 until 16) o[i] = t[i]
    carry(o)
    carry(o)
  }

  private fun invert(o: LongArray) {
    val c = o.copyOf()
    for (a in 253 downTo 0) {
      mul(c, c, c)
      if (a != 2 && a != 4) mul(c, c, o)
    }
    for (i in 0 until 16) o[i] = c[i]
  }
}
