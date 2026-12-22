package com.connect.app.walkie

/**
 * The walkie-talkie's relay audio: 16 kHz mono, one byte per sample (G.711
 * mu-law), the same numbers as the web engine (web/src/walkie/walkieEngine.js)
 * so phones and browsers understand each other.
 */
object WalkieCodec {
  const val SAMPLE_RATE = 16000
  /** Samples per chunk sent to the server: 100 ms. */
  const val CHUNK_SAMPLES = 1600

  fun encode(pcm: Short): Byte {
    var sample = pcm.toInt()
    val sign = (sample shr 8) and 0x80
    if (sign != 0) sample = -sample
    if (sample > 32635) sample = 32635
    sample += 0x84
    var exponent = 7
    var mask = 0x4000
    while ((sample and mask) == 0 && exponent > 0) {
      exponent--
      mask = mask shr 1
    }
    val mantissa = (sample shr (exponent + 3)) and 0x0f
    return (sign or (exponent shl 4) or mantissa).inv().toByte()
  }

  fun decode(byte: Byte): Short {
    val u = byte.toInt().inv() and 0xff
    val sign = u and 0x80
    val exponent = (u shr 4) and 0x07
    val mantissa = u and 0x0f
    val sample = (((mantissa shl 3) + 0x84) shl exponent) - 0x84
    return (if (sign != 0) -sample else sample).toShort()
  }

  fun encode(pcm: ShortArray, length: Int = pcm.size): ByteArray =
    ByteArray(length) { encode(pcm[it]) }

  fun decode(bytes: ByteArray): ShortArray = ShortArray(bytes.size) { decode(bytes[it]) }
}
