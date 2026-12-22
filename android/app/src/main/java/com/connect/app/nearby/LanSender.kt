package com.connect.app.nearby

import android.content.Context
import android.util.Log
import org.json.JSONArray
import org.json.JSONObject
import java.io.BufferedOutputStream
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicReference

/** Sending to another phone's LanReceiver, and finding out whether it can be reached. */
object LanSender {
  private const val TAG = "ConnectShareLan"

  /**
   * Tries every address at once; gives the first that answers as Connect
   * Share with this key, or null: the phones are not on the same network.
   */
  fun probe(context: Context, ips: List<String>, port: Int, key: String, timeoutMs: Int): JSONObject? {
    if (ips.isEmpty()) return null
    val found = AtomicReference<JSONObject?>(null)
    val latch = CountDownLatch(ips.size)
    for (ip in ips.distinct()) {
      Thread({
        try {
          val response = LanHttp.call(context, ip, port, "GET", "hello?k=${LanHttp.encode(key)}", null, timeoutMs, timeoutMs)
          val body = JSONObject(response.body)
          if (response.code == 200 && body.optString("app") == LanHttp.APP) {
            found.compareAndSet(null, body.put("ip", ip))
            // Found: no need to wait for the others.
            repeat(ips.size) { latch.countDown() }
          }
        } catch (_: Exception) {
        } finally {
          latch.countDown()
        }
      }, "share-probe").apply { isDaemon = true }.start()
    }
    latch.await(timeoutMs + 500L, TimeUnit.MILLISECONDS)
    return found.get()
  }

  /**
   * Offers the files, waits for the other phone to accept, then sends them
   * one after the other. Returns the end status; progress goes out as events.
   */
  fun send(
    context: Context,
    transfer: Transfer,
    ip: String,
    port: Int,
    key: String,
    from: JSONObject,
    nfc: Boolean,
  ): String {
    val offer = JSONObject().apply {
      put("k", key)
      put("tid", transfer.tid)
      put("from", from)
      put("nfc", nfc)
      put("total", transfer.total)
      put("files", JSONArray().apply {
        transfer.files.forEach { put(JSONObject().put("name", it.name).put("size", it.size).put("mime", it.mime)) }
      })
    }
    val answer = try {
      LanHttp.call(context, ip, port, "POST", "offer", offer.toString(), 4000, 90_000) { transfer.current = it }
    } catch (error: Exception) {
      if (transfer.cancelled) return finish(transfer, "cancelled")
      Log.w(TAG, "offer failed: ${error.message}")
      return finish(transfer, "failed", "unreachable")
    } finally {
      transfer.current = null
    }
    val body = try { JSONObject(answer.body) } catch (_: Exception) { JSONObject() }
    if (transfer.cancelled) return finish(transfer, "cancelled")
    if (answer.code != 200 || !body.optBoolean("accept", false)) {
      val reason = body.optString("reason", if (answer.code == 403) "key" else "declined")
      return when (reason) {
        "timeout" -> finish(transfer, "expired")
        "busy" -> finish(transfer, "declined", "busy")
        "key" -> finish(transfer, "failed", "key")
        "cancelled" -> finish(transfer, "cancelled")
        else -> finish(transfer, "declined", reason)
      }
    }
    val token = body.optString("token")
    transfer.token = token
    transfer.state = "transferring"
    ShareEvents.emit("accepted", JSONObject().put("tid", transfer.tid))
    transfer.progress(true)

    for ((index, file) in transfer.files.withIndex()) {
      if (transfer.cancelled) return stop(context, transfer, ip, port)
      transfer.fileIndex = index
      val ok = try {
        upload(context, transfer, index, file, ip, port, token)
      } catch (error: Exception) {
        Log.w(TAG, "upload failed: ${error.message}")
        false
      } finally {
        transfer.current = null
      }
      if (!ok) {
        if (transfer.cancelled) return stop(context, transfer, ip, port)
        // Did the receiver stop it, or did the connection go?
        val state = try {
          JSONObject(LanHttp.call(context, ip, port, "GET", "state?tid=${transfer.tid}&t=$token", null, 2500, 2500).body).optString("state")
        } catch (_: Exception) {
          ""
        }
        if (state == "cancelled" || state == "gone") {
          transfer.cancelledByPeer = true
          return finish(transfer, "cancelled")
        }
        return finish(transfer, "failed", "connection")
      }
      transfer.progress(true)
    }
    return finish(transfer, "done")
  }

  private fun upload(context: Context, transfer: Transfer, index: Int, file: TransferFile, ip: String, port: Int, token: String): Boolean {
    val source = file.source ?: return false
    file.done = 0
    LanHttp.socketTo(context, ip, port, 4000, 60_000).use { socket ->
      transfer.current = socket
      val out = BufferedOutputStream(socket.getOutputStream(), 256 * 1024)
      out.write(
        ("PUT ${LanHttp.PREFIX}file?tid=${transfer.tid}&i=$index&t=$token HTTP/1.1\r\nHost: $ip:$port\r\n" +
          "Content-Type: application/octet-stream\r\nContent-Length: ${file.size}\r\nConnection: close\r\n\r\n")
          .toByteArray(Charsets.ISO_8859_1),
      )
      FileStore.open(context, source).use { input ->
        val buffer = ByteArray(256 * 1024)
        var remaining = file.size
        while (remaining > 0) {
          if (transfer.cancelled) return false
          val n = input.read(buffer, 0, minOf(buffer.size.toLong(), remaining).toInt())
          if (n < 0) throw java.io.IOException("File got shorter")
          out.write(buffer, 0, n)
          remaining -= n
          file.done += n
          transfer.progress()
        }
      }
      out.flush()
      val response = LanHttp.readResponse(socket.getInputStream())
      return response.code == 200
    }
  }

  private fun stop(context: Context, transfer: Transfer, ip: String, port: Int): String {
    val token = transfer.token
    Thread({
      try {
        val query = if (token != null) "t=$token" else "k="
        LanHttp.call(context, ip, port, "POST", "cancel?tid=${transfer.tid}&$query", null, 2000, 2000)
      } catch (_: Exception) {}
    }, "share-cancel").apply { isDaemon = true }.start()
    return finish(transfer, "cancelled")
  }

  /** Before the offer is answered there is no token yet: cancel with the key. */
  fun cancelOffer(context: Context, tid: String, ip: String, port: Int, key: String) {
    Thread({
      try {
        LanHttp.call(context, ip, port, "POST", "cancel?tid=$tid&k=${LanHttp.encode(key)}", null, 2000, 2000)
      } catch (_: Exception) {}
    }, "share-cancel").apply { isDaemon = true }.start()
  }

  private fun finish(transfer: Transfer, status: String, error: String? = null): String {
    Transfers.end(transfer, status, error)
    return status
  }
}
