package com.connect.app.nearby

import android.content.Context
import android.util.Log
import org.json.JSONObject
import java.io.ByteArrayOutputStream
import java.io.Closeable
import java.io.InputStream
import java.net.HttpURLConnection
import java.net.URL

/**
 * Live sharing through the Connect server (server: Routes/shareRoutes.js):
 * the sender PUTs each file in 1 MiB chunks, the receiver GETs them in
 * order. The server keeps only a few chunks in memory, so both sides must be
 * online at the same time.
 */
object LiveRelay {
  private const val TAG = "ConnectShareLive"
  private const val CHUNK = 1024 * 1024
  private const val MAX_RETRIES = 8

  private class Closed : Exception()

  private fun url(base: String, tid: String, file: Int, seq: Int) =
    URL("${base.trimEnd('/')}/api/share/relay/$tid/$file/$seq")

  private fun open(transfer: Transfer, url: URL, method: String, token: String): HttpURLConnection {
    val connection = url.openConnection() as HttpURLConnection
    connection.requestMethod = method
    connection.connectTimeout = 15_000
    connection.readTimeout = 40_000
    connection.useCaches = false
    connection.setRequestProperty("Authorization", token)
    connection.setRequestProperty("Accept", "*/*")
    transfer.current = Closeable { connection.disconnect() }
    return connection
  }

  private fun backoff(attempt: Int) = Thread.sleep(minOf(8000L, 500L * (1L shl minOf(attempt, 4))))

  private fun readFully(input: InputStream, buffer: ByteArray): Int {
    var filled = 0
    while (filled < buffer.size) {
      val n = input.read(buffer, filled, buffer.size - filled)
      if (n < 0) break
      filled += n
    }
    return filled
  }

  fun send(context: Context, transfer: Transfer, base: String, token: String): String {
    transfer.state = "transferring"
    transfer.progress(true)
    try {
      for ((index, file) in transfer.files.withIndex()) {
        transfer.fileIndex = index
        file.done = 0
        if (file.size == 0L) continue
        val source = file.source ?: return end(transfer, "failed", "source")
        FileStore.open(context, source).use { input ->
          val buffer = ByteArray(CHUNK)
          var seq = 0
          while (file.done < file.size) {
            if (transfer.cancelled) return end(transfer, "cancelled")
            val n = readFully(input, buffer)
            if (n <= 0) return end(transfer, "failed", "source")
            put(transfer, url(base, transfer.tid, index, seq), token, buffer, n)
            file.done += n
            seq += 1
            transfer.progress()
          }
        }
      }
    } catch (_: Closed) {
      return end(transfer, if (transfer.cancelled) "cancelled" else "failed", if (transfer.cancelled) null else "closed")
    } catch (error: Exception) {
      Log.w(TAG, "send failed: ${error.message}")
      return end(transfer, if (transfer.cancelled) "cancelled" else "failed", "connection")
    } finally {
      transfer.current = null
    }
    // Everything is on the server; the receiver says "done" over the socket.
    transfer.state = "uploaded"
    transfer.progress(true)
    return end(transfer, "done")
  }

  private fun put(transfer: Transfer, url: URL, token: String, buffer: ByteArray, length: Int) {
    var attempt = 0
    while (true) {
      if (transfer.cancelled) throw Closed()
      val code = try {
        val connection = open(transfer, url, "PUT", token)
        connection.doOutput = true
        connection.setFixedLengthStreamingMode(length)
        connection.setRequestProperty("Content-Type", "application/octet-stream")
        connection.outputStream.use { it.write(buffer, 0, length) }
        val status = connection.responseCode
        try { (if (status >= 400) connection.errorStream else connection.inputStream)?.close() } catch (_: Exception) {}
        connection.disconnect()
        status
      } catch (error: Exception) {
        if (transfer.cancelled) throw Closed()
        -1
      }
      when {
        code == 200 -> return
        code == 429 -> continue // receiver is behind: same chunk again at once
        code == 410 || code == 403 || code == 409 || code == 400 -> throw Closed()
        attempt >= MAX_RETRIES -> throw java.io.IOException("relay $code")
        else -> backoff(attempt++)
      }
    }
  }

  fun receive(context: Context, transfer: Transfer, base: String, token: String): String {
    transfer.state = "transferring"
    transfer.progress(true)
    for ((index, file) in transfer.files.withIndex()) {
      transfer.fileIndex = index
      file.done = 0
      val saved = try {
        FileStore.create(context, file.name, file.mime)
      } catch (_: Exception) {
        return end(transfer, "failed", "storage")
      }
      try {
        var seq = 0
        while (file.done < file.size) {
          if (transfer.cancelled) throw Closed()
          val chunk = get(transfer, url(base, transfer.tid, index, seq), token)
          if (chunk.isEmpty() || file.done + chunk.size > file.size) throw Closed()
          saved.stream.write(chunk)
          file.done += chunk.size
          seq += 1
          transfer.progress()
        }
      } catch (error: Exception) {
        saved.discard(context)
        val status = if (transfer.cancelled || error is Closed) "cancelled" else "failed"
        if (status == "cancelled" && !transfer.cancelled) transfer.cancelledByPeer = true
        return end(transfer, status, if (status == "failed") "connection" else null)
      } finally {
        transfer.current = null
      }
      saved.finish(context)
      file.savedUri = saved.shareUri.toString()
      ShareEvents.emit("file", JSONObject().apply {
        put("tid", transfer.tid)
        put("index", index)
        put("uri", file.savedUri)
        put("name", file.name)
        put("mime", file.mime)
        put("size", file.size)
      })
      transfer.progress(true)
    }
    return end(transfer, "done")
  }

  private fun get(transfer: Transfer, url: URL, token: String): ByteArray {
    var attempt = 0
    while (true) {
      if (transfer.cancelled) throw Closed()
      var code = -1
      var body: ByteArray? = null
      try {
        val connection = open(transfer, url, "GET", token)
        code = connection.responseCode
        if (code == 200) {
          val out = ByteArrayOutputStream(CHUNK)
          connection.inputStream.use { it.copyTo(out, 64 * 1024) }
          body = out.toByteArray()
        } else {
          try { connection.errorStream?.close() } catch (_: Exception) {}
        }
        connection.disconnect()
      } catch (_: Exception) {
        if (transfer.cancelled) throw Closed()
        code = -1
      }
      when {
        code == 200 && body != null -> return body
        code == 204 -> continue // not there yet: ask again (the server waited already)
        code == 410 || code == 403 || code == 409 || code == 400 -> throw Closed()
        attempt >= MAX_RETRIES -> throw java.io.IOException("relay $code")
        else -> backoff(attempt++)
      }
    }
  }

  private fun end(transfer: Transfer, status: String, error: String? = null): String {
    Transfers.end(transfer, status, error)
    return status
  }
}
