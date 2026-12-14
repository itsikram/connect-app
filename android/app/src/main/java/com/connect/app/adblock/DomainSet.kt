package com.connect.app.adblock

import java.io.BufferedReader

/**
 * Domains to block, each covering its subdomains. The full list has about
 * 90,000 names, so only a sorted 64-bit hash of each is kept: under 1 MB, and
 * quick enough to check on every lookup.
 */
internal class DomainSet private constructor(private val hashes: LongArray) {
  val size: Int get() = hashes.size

  /** Whether [name] (lower case) or a domain above it is listed. */
  fun matches(name: String): Boolean {
    if (hashes.isEmpty()) return false
    // Read backwards: at every dot, the hash is that of the domain after it.
    var hash = SEED
    for (i in name.length - 1 downTo 0) {
      val c = name[i]
      if (c == '.' && has(hash)) return true
      hash = step(hash, c)
    }
    return name.isNotEmpty() && has(hash)
  }

  private fun has(hash: Long) = hashes.binarySearch(hash) >= 0

  companion object {
    val EMPTY = DomainSet(LongArray(0))

    private const val SEED = -0x340d631b7bdddcdbL // FNV-1a
    private const val PRIME = 0x100000001b3L

    private fun step(hash: Long, c: Char) = (hash xor c.code.toLong()) * PRIME

    fun of(domains: Iterable<String>): DomainSet = build { add -> domains.forEach(add) }

    /** One domain per line; "#" starts a comment. */
    fun read(reader: BufferedReader): DomainSet = build { add ->
      reader.forEachLine { line -> add(line.substringBefore('#').trim().removePrefix("*.")) }
    }

    private fun build(fill: ((String) -> Unit) -> Unit): DomainSet {
      var found = LongArray(1024)
      var count = 0
      fill { domain ->
        // A name without a dot would block a whole ending such as ".com".
        if (isDomain(domain)) {
          if (count == found.size) found = found.copyOf(count * 2)
          var hash = SEED
          for (i in domain.length - 1 downTo 0) hash = step(hash, domain[i].lowercaseChar())
          found[count++] = hash
        }
      }
      found.sort(0, count)
      var unique = 0
      for (i in 0 until count) {
        if (i == 0 || found[i] != found[i - 1]) found[unique++] = found[i]
      }
      return DomainSet(found.copyOf(unique))
    }

    fun isDomain(text: String): Boolean =
      text.length in 4..253 && text.indexOf('.') in 1 until text.length - 1 &&
        text.all { it.isLetterOrDigit() || it == '.' || it == '-' || it == '_' }
  }
}
