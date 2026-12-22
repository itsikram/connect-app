package com.connect.app.nearby

import android.content.Context
import android.net.wifi.WifiManager
import android.util.Log
import org.json.JSONObject
import java.net.DatagramPacket
import java.net.DatagramSocket
import java.net.InetAddress
import java.net.InetSocketAddress
import java.net.SocketTimeoutException

/**
 * Finds Connect Share phones on the same Wi-Fi or hotspot without the
 * internet: every 2 s a small UDP broadcast on port 53318 says who is here
 * and where its receiver listens. Works where the server cannot help (a
 * hotspot with no data); some routers block broadcasts, then the server's
 * list or an NFC tap still find the other phone.
 */
class Beacon(private val context: Context) {
  /** What we announce, or null to stay quiet (visibility "connects" or "hidden"). */
  @Volatile var payload: JSONObject? = null
  @Volatile private var listening = false
  @Volatile private var sending = false
  private var listenSocket: DatagramSocket? = null
  private var multicastLock: WifiManager.MulticastLock? = null
  private val instance = Transfers.token(12)

  @Synchronized
  fun startListening() {
    if (listening) return
    listening = true
    try {
      val wifi = context.applicationContext.getSystemService(Context.WIFI_SERVICE) as WifiManager
      multicastLock = wifi.createMulticastLock("Connect:share").apply { setReferenceCounted(false); acquire() }
    } catch (error: Exception) {
      Log.w(TAG, "multicast lock", error)
    }
    Thread({ listenLoop() }, "share-beacon-listen").apply { isDaemon = true }.start()
  }

  @Synchronized
  fun startSending() {
    if (sending) return
    sending = true
    Thread({ sendLoop() }, "share-beacon-send").apply { isDaemon = true }.start()
  }

  @Synchronized
  fun stop() {
    listening = false
    sending = false
    try { listenSocket?.close() } catch (_: Exception) {}
    listenSocket = null
    try { multicastLock?.release() } catch (_: Exception) {}
    multicastLock = null
  }

  private fun listenLoop() {
    val socket = try {
      DatagramSocket(null).apply {
        reuseAddress = true
        broadcast = true
        soTimeout = 1000
        bind(InetSocketAddress(PORT))
      }
    } catch (error: Exception) {
      Log.w(TAG, "cannot listen on $PORT: ${error.message}")
      listening = false
      return
    }
    listenSocket = socket
    val buffer = ByteArray(2048)
    while (listening) {
      try {
        val packet = DatagramPacket(buffer, buffer.size)
        socket.receive(packet)
        val json = JSONObject(String(packet.data, 0, packet.length, Charsets.UTF_8))
        if (json.optString("app") != LanHttp.APP || json.optString("iid") == instance) continue
        val ip = packet.address?.hostAddress ?: continue
        ShareEvents.emit("peer", JSONObject().apply {
          put("ip", ip)
          put("profileId", json.optString("pid").take(64))
          put("name", json.optString("name").take(80))
          put("profilePic", json.optString("pic").take(600))
          put("deviceName", json.optString("device").take(48))
          put("platform", json.optString("platform").take(16))
          put("port", json.optInt("port"))
          put("key", json.optString("k").take(48))
          put("instance", json.optString("iid").take(24))
        })
      } catch (_: SocketTimeoutException) {
      } catch (_: Exception) {
        if (!listening) break
      }
    }
    try { socket.close() } catch (_: Exception) {}
  }

  private fun sendLoop() {
    while (sending) {
      val body = payload
      if (body != null) {
        val bytes = JSONObject(body.toString()).put("app", LanHttp.APP).put("v", 1).put("iid", instance)
          .toString().toByteArray(Charsets.UTF_8)
        for (address in NetworkInfo.addresses()) {
          val targets = listOfNotNull(address.broadcast, "255.255.255.255").distinct()
          try {
            DatagramSocket(null).use { socket ->
              socket.broadcast = true
              LanHttp.networkFor(context, address.ip)?.let { network ->
                try { network.bindSocket(socket) } catch (_: Exception) {}
              }
              socket.bind(InetSocketAddress(InetAddress.getByName(address.ip), 0))
              for (target in targets) {
                try {
                  socket.send(DatagramPacket(bytes, bytes.size, InetAddress.getByName(target), PORT))
                } catch (_: Exception) {}
              }
            }
          } catch (_: Exception) {}
        }
      }
      try { Thread.sleep(2000) } catch (_: InterruptedException) { break }
    }
  }

  companion object {
    private const val TAG = "ConnectShareBeacon"
    const val PORT = 53318
  }
}
