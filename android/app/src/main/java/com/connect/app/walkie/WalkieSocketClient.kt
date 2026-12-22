package com.connect.app.walkie

import android.util.Log
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.Response
import okhttp3.WebSocket
import okhttp3.WebSocketListener
import org.json.JSONArray
import org.json.JSONObject
import java.util.concurrent.TimeUnit

/**
 * A small Socket.IO (v4) client for the walkie-talkie service: one websocket,
 * the Connect sign-in token, JSON events. The app's own socket lives in
 * JavaScript and is gone when the app is closed, so the service has its own.
 * Callbacks arrive on OkHttp's thread.
 */
class WalkieSocketClient(
  private val origin: String,
  private val token: String,
  private val profileId: String,
  private val listener: Listener
) {
  interface Listener {
    fun onConnected(socketId: String)
    fun onEvent(name: String, data: JSONObject)
    /** [refused]: the server turned the sign-in down, so trying again is no use. */
    fun onDisconnected(refused: Boolean)
  }

  private val client = OkHttpClient.Builder()
    .connectTimeout(15, TimeUnit.SECONDS)
    .readTimeout(0, TimeUnit.SECONDS)
    .build()
  @Volatile private var socket: WebSocket? = null
  @Volatile private var closed = false
  @Volatile var connected = false
    private set

  fun connect() {
    closed = false
    val url = socketUrl(origin, profileId)
    socket = client.newWebSocket(Request.Builder().url(url).build(), object : WebSocketListener() {
      override fun onMessage(webSocket: WebSocket, text: String) {
        if (webSocket !== socket) return
        try {
          handle(webSocket, text)
        } catch (error: Exception) {
          Log.w(TAG, "Bad packet", error)
        }
      }

      override fun onClosed(webSocket: WebSocket, code: Int, reason: String) = dropped(webSocket, false)

      override fun onFailure(webSocket: WebSocket, t: Throwable, response: Response?) = dropped(webSocket, false)
    })
  }

  private fun handle(webSocket: WebSocket, text: String) {
    if (text.isEmpty()) return
    when (text[0]) {
      // Engine.IO open: ask for the default namespace, signing in.
      '0' -> webSocket.send("40" + JSONObject().put("token", token).put("profile", profileId).toString())
      '2' -> webSocket.send("3") // ping -> pong
      '1' -> dropped(webSocket, false)
      '4' -> if (text.length > 1) when (text[1]) {
        '0' -> {
          connected = true
          listener.onConnected(JSONObject(text.substring(2).ifEmpty { "{}" }).optString("sid"))
        }
        '4' -> dropped(webSocket, true) // connect error: unauthorized
        '1' -> dropped(webSocket, false)
        '2' -> {
          // 42["event", {...}] (an ack id may sit between "42" and "[")
          val start = text.indexOf('[')
          if (start < 0) return
          val packet = JSONArray(text.substring(start))
          val name = packet.optString(0)
          if (name.isNotEmpty()) listener.onEvent(name, packet.optJSONObject(1) ?: JSONObject())
        }
      }
    }
  }

  private fun dropped(webSocket: WebSocket, refused: Boolean) {
    if (webSocket !== socket) return
    socket = null
    connected = false
    try {
      webSocket.cancel()
    } catch (_: Exception) {
    }
    if (!closed) listener.onDisconnected(refused)
  }

  /** @return false when not connected (the event is dropped). */
  fun emit(name: String, data: JSONObject): Boolean {
    val ws = socket ?: return false
    if (!connected) return false
    return ws.send("42" + JSONArray().put(name).put(data).toString())
  }

  fun close() {
    closed = true
    connected = false
    val ws = socket
    socket = null
    try {
      ws?.send("41")
      ws?.close(1000, null)
    } catch (_: Exception) {
    }
  }

  companion object {
    private const val TAG = "WalkieSocket"

    /** "https://host/api/" -> "wss://host/socket.io/?EIO=4&transport=websocket..." */
    fun socketUrl(apiOrOrigin: String, profileId: String): String {
      var base = apiOrOrigin.trim().trimEnd('/')
      if (base.endsWith("/api")) base = base.removeSuffix("/api")
      base = when {
        base.startsWith("https://") -> "wss://" + base.removePrefix("https://")
        base.startsWith("http://") -> "ws://" + base.removePrefix("http://")
        else -> base
      }
      // presence=away: a phone listening in the background is not "online".
      return "$base/socket.io/?EIO=4&transport=websocket&presence=away&profile=" +
        java.net.URLEncoder.encode(profileId, "UTF-8")
    }
  }
}
