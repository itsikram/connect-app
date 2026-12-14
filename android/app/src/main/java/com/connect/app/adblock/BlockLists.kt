package com.connect.app.adblock

import java.io.File
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL

/**
 * Public block lists, kept on the phone so blocking works without internet.
 * HaGeZi DNS Blocklists (GPL-3.0, github.com/hagezi/dns-blocklists): one list
 * per phone maker, and "light", the one meant not to break anything.
 */
internal class BlockLists(private val folder: File) {
  fun load(name: String): DomainSet = try {
    val file = fileOf(name)
    if (file.exists()) file.bufferedReader().use { DomainSet.read(it) } else DomainSet.EMPTY
  } catch (e: IOException) {
    DomainSet.EMPTY
  }

  /** When [name] was last downloaded, or 0. */
  fun updatedAt(name: String): Long = fileOf(name).lastModified()

  /** Replaces the saved copy only with a complete new one. */
  @Throws(IOException::class)
  fun download(name: String) {
    var failure: IOException? = null
    for (source in SOURCES) {
      try {
        download(URL("$source/$name-onlydomains.txt"), name)
        return
      } catch (e: IOException) {
        failure = e
      }
    }
    throw failure ?: IOException("No source for $name")
  }

  private fun download(url: URL, name: String) {
    folder.mkdirs()
    val part = File(folder, "$name.part")
    val connection = url.openConnection() as HttpURLConnection
    try {
      connection.connectTimeout = 15_000
      connection.readTimeout = 30_000
      if (connection.responseCode != 200) throw IOException("HTTP ${connection.responseCode} for $name")
      connection.inputStream.use { input -> part.outputStream().use { input.copyTo(it) } }
      // A sign-in page of a public Wi-Fi also answers 200.
      val size = part.bufferedReader().use { DomainSet.read(it) }.size
      if (size < (if (name == GENERAL) 10_000 else 20)) throw IOException("$name has only $size names")
      val file = fileOf(name)
      if (!part.renameTo(file)) {
        file.delete()
        if (!part.renameTo(file)) throw IOException("Could not save $name")
      }
    } finally {
      part.delete()
      connection.disconnect()
    }
  }

  private fun fileOf(name: String) = File(folder, "$name.txt")

  companion object {
    /** Ads in other apps and on websites. */
    const val GENERAL = "light"

    private val SOURCES = listOf(
      "https://cdn.jsdelivr.net/gh/hagezi/dns-blocklists@latest/wildcard",
      "https://raw.githubusercontent.com/hagezi/dns-blocklists/main/wildcard",
    )
  }
}
